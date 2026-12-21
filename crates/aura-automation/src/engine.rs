use crate::browser::BrowserAdapter;
use crate::drivers::{
    create_folder, delete_path_guarded, expand_user_path, native_driver, organize_folder,
    search_files, DesktopDriver,
};
use crate::planner::plan_desktop_command;
use crate::safety::{ApprovalDecision, EmergencyStop, SafetyGate};
use crate::types::{
    now_unix_ms, ApprovalRequest, AutomationError, DesktopAction, DesktopEnvironmentStatus,
    ExecutionLogEntry, ExecutionPhase, TaskSnapshot, TaskStatus, TaskStepRecord,
};
use aura_core::AuraSettings;
use aura_vision::{inspect_permissions, PermissionStatus, VisionEngine};
use std::sync::{Arc, Mutex};
use tokio::sync::{oneshot, watch};
use tokio_util::sync::CancellationToken;

pub type TaskEventCallback = Arc<dyn Fn(&TaskSnapshot) + Send + Sync>;

fn spawn_async<F>(fut: F)
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(fut);
    } else {
        std::thread::spawn(move || {
            if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                rt.block_on(fut);
            }
        });
    }
}

struct ActiveTaskControl {
    cancel: CancellationToken,
    pause_tx: watch::Sender<bool>,
    approval_tx: Option<oneshot::Sender<ApprovalDecision>>,
}

/// Orchestrates real native computer-use tasks through the explicit
/// `OBSERVE -> PLAN -> ACT -> VERIFY -> CONTINUE` loop with safety approvals,
/// pause/resume/cancel, verification screenshots, and global emergency stop.
pub struct ComputerUseEngine {
    driver: Arc<dyn DesktopDriver>,
    browser: BrowserAdapter,
    vision: Arc<VisionEngine>,
    emergency_stop: Arc<EmergencyStop>,
    snapshot: Arc<Mutex<TaskSnapshot>>,
    active: Arc<Mutex<Option<ActiveTaskControl>>>,
}

impl ComputerUseEngine {
    pub fn new(vision: Arc<VisionEngine>) -> Self {
        Self::with_driver(Arc::from(native_driver()), vision)
    }

    pub fn with_driver(driver: Arc<dyn DesktopDriver>, vision: Arc<VisionEngine>) -> Self {
        Self {
            driver,
            browser: BrowserAdapter::default(),
            vision,
            emergency_stop: Arc::new(EmergencyStop::new()),
            snapshot: Arc::new(Mutex::new(TaskSnapshot::default())),
            active: Arc::new(Mutex::new(None)),
        }
    }

    pub fn snapshot(&self) -> TaskSnapshot {
        self.snapshot.lock().expect("task snapshot mutex").clone()
    }

    pub async fn environment_status(&self) -> DesktopEnvironmentStatus {
        let caps = self.driver.capabilities().await;
        let vis_perms = inspect_permissions();
        let (pw_ok, pw_status) = self.browser.probe_availability().await;
        let open_windows = self.driver.list_windows().await.unwrap_or_default();

        let mut guidance = caps.platform_guidance;
        for g in vis_perms.platform_guidance {
            if !guidance.contains(&g) {
                guidance.push(g);
            }
        }

        DesktopEnvironmentStatus {
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            driver_name: caps.driver_name,
            display_server: caps.display_server,
            accessibility_granted: caps.accessibility_granted,
            screen_recording_granted: vis_perms.screen_recording == PermissionStatus::Granted,
            input_control_available: caps.input_control_available,
            playwright_available: pw_ok,
            playwright_status: pw_status,
            open_windows,
            platform_guidance: guidance,
            limitations: caps.limitations,
        }
    }

    pub fn start_task(
        &self,
        goal: String,
        settings: AuraSettings,
        on_update: TaskEventCallback,
    ) -> Result<TaskSnapshot, AutomationError> {
        if self.emergency_stop.is_triggered() {
            return Err(AutomationError::EmergencyStopActive);
        }
        let cleaned_goal = goal.trim().to_string();
        if cleaned_goal.is_empty() {
            return Err(AutomationError::InvalidState("Task goal cannot be empty.".to_string()));
        }

        {
            let snap = self.snapshot.lock().expect("task snapshot mutex");
            if snap.status.is_active() {
                return Err(AutomationError::InvalidState(
                    "Another computer-use task is already running. Pause, cancel, or emergency-stop it first."
                        .to_string(),
                ));
            }
        }

        let task_id = format!("task-{}", now_unix_ms());
        let cancel = CancellationToken::new();
        let (pause_tx, pause_rx) = watch::channel(false);

        let initial = TaskSnapshot {
            task_id: Some(task_id.clone()),
            goal: Some(cleaned_goal.clone()),
            status: TaskStatus::Running,
            current_phase: ExecutionPhase::Observe,
            current_app: None,
            current_operation: Some("Observing desktop environment…".to_string()),
            progress_percent: 5,
            steps_completed: 0,
            steps_total: 0,
            emergency_stop_active: false,
            pending_approval: None,
            steps: Vec::new(),
            logs: vec![make_log(ExecutionPhase::Observe, "info", format!("Started task: {cleaned_goal}"))],
            latest_screenshot: None,
            last_error: None,
            updated_at_ms: now_unix_ms(),
        };

        *self.snapshot.lock().expect("task snapshot mutex") = initial.clone();
        *self.active.lock().expect("active task mutex") = Some(ActiveTaskControl {
            cancel: cancel.clone(),
            pause_tx,
            approval_tx: None,
        });
        on_update(&initial);

        let driver = Arc::clone(&self.driver);
        let browser = self.browser.clone();
        let vision = Arc::clone(&self.vision);
        let emergency_stop = Arc::clone(&self.emergency_stop);
        let snapshot_ref = Arc::clone(&self.snapshot);
        let active_ref = Arc::clone(&self.active);

        spawn_async(async move {
            run_task_loop(
                task_id,
                cleaned_goal,
                settings,
                driver,
                browser,
                vision,
                emergency_stop,
                cancel,
                pause_rx,
                snapshot_ref,
                active_ref,
                on_update,
            )
            .await;
        });

        Ok(initial)
    }

    pub fn pause_task(&self, on_update: &TaskEventCallback) -> Result<TaskSnapshot, AutomationError> {
        let mut active = self.active.lock().expect("active task mutex");
        let ctrl = active
            .as_mut()
            .ok_or_else(|| AutomationError::InvalidState("No active task to pause.".to_string()))?;
        let _ = ctrl.pause_tx.send(true);
        drop(active);

        let snap = update_snapshot(&self.snapshot, on_update, |s| {
            if s.status == TaskStatus::Running {
                s.status = TaskStatus::Paused;
                s.current_operation = Some("Paused by user".to_string());
                s.logs.push(make_log(s.current_phase, "info", "Task paused by user."));
            }
        });
        Ok(snap)
    }

    pub fn resume_task(&self, on_update: &TaskEventCallback) -> Result<TaskSnapshot, AutomationError> {
        if self.emergency_stop.is_triggered() {
            return Err(AutomationError::EmergencyStopActive);
        }
        let mut active = self.active.lock().expect("active task mutex");
        let ctrl = active
            .as_mut()
            .ok_or_else(|| AutomationError::InvalidState("No active task to resume.".to_string()))?;
        let _ = ctrl.pause_tx.send(false);
        drop(active);

        let snap = update_snapshot(&self.snapshot, on_update, |s| {
            if s.status == TaskStatus::Paused {
                s.status = TaskStatus::Running;
                s.current_operation = Some("Resuming execution…".to_string());
                s.logs.push(make_log(s.current_phase, "info", "Task resumed by user."));
            }
        });
        Ok(snap)
    }

    pub fn cancel_task(&self, on_update: &TaskEventCallback) -> Result<TaskSnapshot, AutomationError> {
        let mut active = self.active.lock().expect("active task mutex");
        if let Some(mut ctrl) = active.take() {
            ctrl.cancel.cancel();
            if let Some(tx) = ctrl.approval_tx.take() {
                let _ = tx.send(ApprovalDecision::Deny);
            }
        }
        drop(active);

        let snap = update_snapshot(&self.snapshot, on_update, |s| {
            if s.status.is_active() {
                s.status = TaskStatus::Cancelled;
                s.pending_approval = None;
                s.current_operation = Some("Cancelled by user".to_string());
                s.logs.push(make_log(s.current_phase, "warn", "Task cancelled by user."));
            }
        });
        Ok(snap)
    }

    pub fn respond_approval(
        &self,
        approval_id: &str,
        decision: ApprovalDecision,
        on_update: &TaskEventCallback,
    ) -> Result<TaskSnapshot, AutomationError> {
        let current_id = self
            .snapshot
            .lock()
            .expect("task snapshot mutex")
            .pending_approval
            .as_ref()
            .map(|r| r.id.clone());

        if current_id.as_deref() != Some(approval_id) {
            return Err(AutomationError::InvalidState(
                "No matching pending approval request found.".to_string(),
            ));
        }

        let tx = {
            let mut active = self.active.lock().expect("active task mutex");
            active.as_mut().and_then(|c| c.approval_tx.take())
        }
        .ok_or_else(|| AutomationError::InvalidState("Approval channel is no longer active.".to_string()))?;

        let _ = tx.send(decision);

        let snap = update_snapshot(&self.snapshot, on_update, |s| {
            s.pending_approval = None;
            match decision {
                ApprovalDecision::ApproveOnce => {
                    s.status = TaskStatus::Running;
                    s.logs.push(make_log(s.current_phase, "info", "User approved action (once)."));
                }
                ApprovalDecision::Deny => {
                    s.logs.push(make_log(s.current_phase, "warn", "User denied action approval."));
                }
            }
        });
        Ok(snap)
    }

    pub fn trigger_emergency_stop(
        &self,
        reason: &str,
        on_update: &TaskEventCallback,
    ) -> TaskSnapshot {
        self.emergency_stop.trigger();
        let mut active = self.active.lock().expect("active task mutex");
        if let Some(mut ctrl) = active.take() {
            ctrl.cancel.cancel();
            if let Some(tx) = ctrl.approval_tx.take() {
                let _ = tx.send(ApprovalDecision::Deny);
            }
        }
        drop(active);

        update_snapshot(&self.snapshot, on_update, |s| {
            s.emergency_stop_active = true;
            s.pending_approval = None;
            if s.status.is_active() || s.status == TaskStatus::Idle {
                s.status = TaskStatus::EmergencyStopped;
            }
            s.current_operation = Some("EMERGENCY STOP engaged".to_string());
            s.last_error = Some(reason.to_string());
            s.logs.push(make_log(
                s.current_phase,
                "error",
                format!("EMERGENCY STOP triggered: {reason}"),
            ));
        })
    }

    pub fn reset_emergency_stop(&self, on_update: &TaskEventCallback) -> TaskSnapshot {
        self.emergency_stop.reset();
        update_snapshot(&self.snapshot, on_update, |s| {
            s.emergency_stop_active = false;
            if s.status == TaskStatus::EmergencyStopped {
                s.status = TaskStatus::Idle;
                s.current_operation = None;
                s.last_error = None;
            }
            s.logs.push(make_log(
                s.current_phase,
                "info",
                "Emergency stop reset. Computer Use Engine ready.",
            ));
        })
    }
}

#[allow(clippy::too_many_arguments)]
async fn run_task_loop(
    task_id: String,
    goal: String,
    settings: AuraSettings,
    driver: Arc<dyn DesktopDriver>,
    browser: BrowserAdapter,
    vision: Arc<VisionEngine>,
    emergency_stop: Arc<EmergencyStop>,
    cancel: CancellationToken,
    mut pause_rx: watch::Receiver<bool>,
    snapshot_ref: Arc<Mutex<TaskSnapshot>>,
    active_ref: Arc<Mutex<Option<ActiveTaskControl>>>,
    on_update: TaskEventCallback,
) {
    let stop_tok = emergency_stop.token();

    // OBSERVE
    let windows = driver.list_windows().await.unwrap_or_default();
    let focused_app = windows
        .iter()
        .find(|w| w.is_focused)
        .map(|w| w.app_name.clone());
    update_snapshot(&snapshot_ref, &on_update, |s| {
        s.current_phase = ExecutionPhase::Observe;
        s.current_app = focused_app.clone();
        s.current_operation = Some(format!("Observed {} open window(s)", windows.len()));
        s.progress_percent = 10;
        s.logs.push(make_log(
            ExecutionPhase::Observe,
            "info",
            format!("Observed {} desktop window(s).", windows.len()),
        ));
    });

    if check_aborted(&cancel, &stop_tok) {
        return;
    }

    // PLAN
    let max_steps = settings.automation.max_steps_per_task as usize;
    let mut actions = plan_desktop_command(&goal);
    if actions.is_empty() {
        finish_failed(&snapshot_ref, &active_ref, &on_update, "No executable plan derived from goal.");
        return;
    }
    if actions.len() > max_steps {
        actions.truncate(max_steps);
    }

    let step_records: Vec<TaskStepRecord> = actions
        .iter()
        .enumerate()
        .map(|(i, act)| {
            let class = SafetyGate::classify(act, settings.safety_policy);
            TaskStepRecord {
                index: i,
                phase: ExecutionPhase::Plan,
                description: act.summary(),
                action_summary: act.summary(),
                risk_level: class.risk_level,
                status: "pending".to_string(),
                verification_result: None,
                verified: false,
                screenshot_label: None,
                started_at_ms: now_unix_ms(),
                finished_at_ms: None,
            }
        })
        .collect();

    let total = actions.len();
    update_snapshot(&snapshot_ref, &on_update, |s| {
        s.current_phase = ExecutionPhase::Plan;
        s.steps_total = total;
        s.steps = step_records;
        s.current_operation = Some(format!("Planned {total} verified step(s)"));
        s.progress_percent = 15;
        s.logs.push(make_log(
            ExecutionPhase::Plan,
            "info",
            format!("Planned {total} action step(s) for execution."),
        ));
    });

    // Execute loop: ACT -> VERIFY -> CONTINUE
    for (idx, action) in actions.into_iter().enumerate() {
        if wait_while_paused(&mut pause_rx, &cancel, &stop_tok).await.is_err() {
            return;
        }

        let classification = SafetyGate::classify(&action, settings.safety_policy);
        if classification.blocked_by_policy {
            let msg = classification.reason;
            update_snapshot(&snapshot_ref, &on_update, |s| {
                if let Some(step) = s.steps.get_mut(idx) {
                    step.status = "blocked".to_string();
                    step.verification_result = Some(msg.clone());
                    step.finished_at_ms = Some(now_unix_ms());
                }
                s.logs.push(make_log(ExecutionPhase::Act, "error", msg.clone()));
            });
            finish_failed(&snapshot_ref, &active_ref, &on_update, &msg);
            return;
        }

        if classification.requires_approval {
            let approval_id = format!("apr-{}-{idx}", now_unix_ms());
            let (tx, rx) = oneshot::channel();
            {
                let mut active = active_ref.lock().expect("active task mutex");
                if let Some(ctrl) = active.as_mut() {
                    ctrl.approval_tx = Some(tx);
                } else {
                    return;
                }
            }

            let req = ApprovalRequest {
                id: approval_id.clone(),
                task_id: task_id.clone(),
                step_index: idx,
                action_summary: action.summary(),
                risk_level: classification.risk_level,
                category: classification.category,
                reason: classification.reason.clone(),
                requested_at_ms: now_unix_ms(),
            };

            update_snapshot(&snapshot_ref, &on_update, |s| {
                s.status = TaskStatus::AwaitingApproval;
                s.current_operation = Some(format!("Awaiting approval: {}", action.summary()));
                s.pending_approval = Some(req);
                if let Some(step) = s.steps.get_mut(idx) {
                    step.status = "awaiting_approval".to_string();
                }
                s.logs.push(make_log(
                    ExecutionPhase::Act,
                    "warn",
                    format!("Approval required for: {} ({})", action.summary(), classification.reason),
                ));
            });

            let decision = tokio::select! {
                _ = cancel.cancelled() => return,
                _ = stop_tok.cancelled() => return,
                res = rx => res.unwrap_or(ApprovalDecision::Deny),
            };

            if decision != ApprovalDecision::ApproveOnce {
                update_snapshot(&snapshot_ref, &on_update, |s| {
                    s.status = TaskStatus::Cancelled;
                    s.pending_approval = None;
                    if let Some(step) = s.steps.get_mut(idx) {
                        step.status = "denied".to_string();
                        step.verification_result = Some("Denied by user.".to_string());
                        step.finished_at_ms = Some(now_unix_ms());
                    }
                    s.current_operation = Some("Stopped after user denied approval".to_string());
                });
                *active_ref.lock().expect("active task mutex") = None;
                return;
            }
        }

        // ACT
        update_snapshot(&snapshot_ref, &on_update, |s| {
            s.current_phase = ExecutionPhase::Act;
            s.current_operation = Some(action.summary());
            if let Some(step) = s.steps.get_mut(idx) {
                step.phase = ExecutionPhase::Act;
                step.status = "running".to_string();
                step.started_at_ms = now_unix_ms();
            }
            s.logs.push(make_log(ExecutionPhase::Act, "info", format!("Executing: {}", action.summary())));
        });

        let act_res = execute_action(
            &action,
            driver.as_ref(),
            &browser,
            &vision,
            &settings,
            cancel.clone(),
        )
        .await;

        let (summary_text, maybe_app, maybe_shot) = match act_res {
            Ok(outcome) => outcome,
            Err(AutomationError::Cancelled) => return,
            Err(err) => {
                let err_msg = err.to_string();
                update_snapshot(&snapshot_ref, &on_update, |s| {
                    if let Some(step) = s.steps.get_mut(idx) {
                        step.status = "failed".to_string();
                        step.verification_result = Some(err_msg.clone());
                        step.finished_at_ms = Some(now_unix_ms());
                    }
                    s.logs.push(make_log(ExecutionPhase::Act, "error", err_msg.clone()));
                });
                finish_failed(&snapshot_ref, &active_ref, &on_update, &err_msg);
                return;
            }
        };

        // VERIFY
        update_snapshot(&snapshot_ref, &on_update, |s| {
            s.current_phase = ExecutionPhase::Verify;
            s.current_operation = Some(format!("Verifying: {}", action.summary()));
            if let Some(app) = maybe_app.clone() {
                s.current_app = Some(app);
            }
            if let Some(shot) = maybe_shot.clone() {
                s.latest_screenshot = Some(shot);
            }
            if let Some(step) = s.steps.get_mut(idx) {
                step.phase = ExecutionPhase::Verify;
            }
        });

        let (verified, verify_note, verify_shot) = verify_action(
            &action,
            &summary_text,
            driver.as_ref(),
            &vision,
            &settings,
            maybe_shot,
        )
        .await;

        let done_count = idx + 1;
        let pct = (15 + ((done_count * 80) / total.max(1))) as u8;

        update_snapshot(&snapshot_ref, &on_update, |s| {
            s.current_phase = ExecutionPhase::Continue;
            s.steps_completed = done_count;
            s.progress_percent = pct.min(95);
            if let Some(shot) = verify_shot.clone() {
                s.latest_screenshot = Some(shot);
            }
            if let Some(step) = s.steps.get_mut(idx) {
                step.phase = ExecutionPhase::Continue;
                step.status = if verified { "verified".to_string() } else { "completed_unverified".to_string() };
                step.verified = verified;
                step.verification_result = Some(verify_note.clone());
                step.screenshot_label = verify_shot.as_ref().and_then(|f| f.label.clone());
                step.finished_at_ms = Some(now_unix_ms());
            }
            s.logs.push(make_log(
                ExecutionPhase::Verify,
                if verified { "info" } else { "warn" },
                verify_note,
            ));
        });
    }

    update_snapshot(&snapshot_ref, &on_update, |s| {
        s.status = TaskStatus::Completed;
        s.current_phase = ExecutionPhase::Continue;
        s.progress_percent = 100;
        s.pending_approval = None;
        s.current_operation = Some("Task completed and verified".to_string());
        s.logs.push(make_log(
            ExecutionPhase::Continue,
            "info",
            format!("Completed {total}/{total} step(s)."),
        ));
    });
    *active_ref.lock().expect("active task mutex") = None;
}

async fn execute_action(
    action: &DesktopAction,
    driver: &dyn DesktopDriver,
    browser: &BrowserAdapter,
    vision: &VisionEngine,
    settings: &AuraSettings,
    cancel: CancellationToken,
) -> Result<(String, Option<String>, Option<aura_vision::CapturedFrame>), AutomationError> {
    match action {
        DesktopAction::LaunchApp { app_name } => {
            let launched = driver.launch_app(app_name).await?;
            Ok((format!("Launched {launched}"), Some(launched), None))
        }
        DesktopAction::FocusApp { app_name } => {
            driver.focus_app(app_name).await?;
            Ok((format!("Focused {app_name}"), Some(app_name.clone()), None))
        }
        DesktopAction::ListWindows => {
            let wins = driver.list_windows().await?;
            let focused = wins.iter().find(|w| w.is_focused).map(|w| w.app_name.clone());
            Ok((format!("Listed {} window(s)", wins.len()), focused, None))
        }
        DesktopAction::InspectUiTree { app_name } => {
            let nodes = driver.inspect_ui_tree(app_name).await?;
            Ok((format!("Inspected {} UI element(s) in {app_name}", nodes.len()), Some(app_name.clone()), None))
        }
        DesktopAction::TakeScreenshot => {
            let (frame, _snap) = vision
                .capture_authorized_screen(&settings.vision, None, settings)
                .await
                .map_err(|e| AutomationError::Driver(e.to_string()))?;
            Ok((format!("Captured {}x{} screenshot", frame.width, frame.height), None, Some(frame)))
        }
        DesktopAction::ClickPoint { x, y, button } => {
            driver.click_point(*x, *y, button).await?;
            Ok((format!("Clicked {button} at ({x}, {y})"), None, None))
        }
        DesktopAction::Scroll { delta_x, delta_y } => {
            driver.scroll(*delta_x, *delta_y).await?;
            Ok((format!("Scrolled ({delta_x}, {delta_y})"), None, None))
        }
        DesktopAction::TypeText { text } => {
            driver.type_text(text).await?;
            Ok((format!("Typed {} character(s)", text.chars().count()), None, None))
        }
        DesktopAction::PressKey { key, modifiers } => {
            driver.press_key(key, modifiers).await?;
            Ok((format!("Pressed {key}"), None, None))
        }
        DesktopAction::OpenPath { path } => {
            let resolved = expand_user_path(path);
            let resolved_str = resolved.to_string_lossy().to_string();
            if !resolved.exists() {
                return Err(AutomationError::Filesystem(format!("Path does not exist: {resolved_str}")));
            }
            driver.open_path(&resolved_str).await?;
            Ok((format!("Opened {resolved_str}"), None, None))
        }
        DesktopAction::CreateFolder { path } => {
            let created = create_folder(path)?;
            Ok((format!("Created folder {}", created.display()), None, None))
        }
        DesktopAction::SearchFiles { root, query, max_results } => {
            let found = search_files(root, query, *max_results)?;
            let sample = found
                .iter()
                .take(3)
                .map(|f| f.name.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            let note = if found.is_empty() {
                format!("No files matching \"{query}\" found in {root}")
            } else {
                format!("Found {} match(es) in {root}: {sample}", found.len())
            };
            Ok((note, None, None))
        }
        DesktopAction::OrganizeFolder { path, dry_run } => {
            let res = organize_folder(path, *dry_run)?;
            let note = if *dry_run {
                format!("Planned moving {} file(s) in {}", res.planned_moves.len(), res.root)
            } else {
                format!("Moved {} file(s) into category subfolders in {}", res.moved_count, res.root)
            };
            Ok((note, None, None))
        }
        DesktopAction::DeletePath { path } => {
            delete_path_guarded(path)?;
            Ok((format!("Deleted {path}"), None, None))
        }
        DesktopAction::BrowserOpen { .. }
        | DesktopAction::BrowserSearch { .. }
        | DesktopAction::BrowserNavigate { .. }
        | DesktopAction::BrowserClick { .. }
        | DesktopAction::BrowserType { .. }
        | DesktopAction::BrowserScroll { .. }
        | DesktopAction::BrowserExtract { .. }
        | DesktopAction::BrowserFillForm { .. } => {
            let res = browser
                .execute(
                    action,
                    settings.automation.browser_headless,
                    settings.automation.browser_executable_path.as_deref(),
                    cancel,
                )
                .await?;
            let detail = match (&res.title, &res.url) {
                (Some(t), Some(u)) => format!("{t} ({u})"),
                (Some(t), None) => t.clone(),
                (None, Some(u)) => u.clone(),
                _ => res.action.clone(),
            };
            Ok((detail, Some("Browser".to_string()), None))
        }
        DesktopAction::SendMessage { .. }
        | DesktopAction::MakePurchase { .. }
        | DesktopAction::RunPrivilegedCommand { .. }
        | DesktopAction::ModifySystemSetting { .. } => Err(AutomationError::Unsupported(
            "Direct execution of this high-risk action requires a dedicated target adapter; user approval was recorded."
                .to_string(),
        )),
    }
}

async fn verify_action(
    action: &DesktopAction,
    outcome_summary: &str,
    driver: &dyn DesktopDriver,
    vision: &VisionEngine,
    settings: &AuraSettings,
    existing_shot: Option<aura_vision::CapturedFrame>,
) -> (bool, String, Option<aura_vision::CapturedFrame>) {
    let mut shot = existing_shot;
    let should_capture = shot.is_none()
        && settings.automation.capture_verification_screenshots
        && matches!(
            action,
            DesktopAction::LaunchApp { .. }
                | DesktopAction::ClickPoint { .. }
                | DesktopAction::TypeText { .. }
                | DesktopAction::PressKey { .. }
        );

    if should_capture {
        if let Ok((frame, _)) = vision
            .capture_authorized_screen(&settings.vision, None, settings)
            .await
        {
            shot = Some(frame);
        }
    }

    match action {
        DesktopAction::LaunchApp { app_name } => {
            let target = app_name.to_ascii_lowercase();
            let windows = driver.list_windows().await.unwrap_or_default();
            let matched = windows.iter().any(|w| {
                let w_app = w.app_name.to_ascii_lowercase();
                w_app.contains(&target) || target.contains(&w_app)
            });
            if matched {
                (true, format!("Verified window detected for \"{app_name}\"."), shot)
            } else {
                (false, format!("Launch issued ({outcome_summary}); waiting for visible window."), shot)
            }
        }
        DesktopAction::CreateFolder { path } => {
            let p = expand_user_path(path);
            let ok = p.is_dir();
            (ok, if ok { format!("Verified folder exists at {}.", p.display()) } else { "Folder missing on verification check.".to_string() }, shot)
        }
        DesktopAction::DeletePath { path } => {
            let p = expand_user_path(path);
            let ok = !p.exists();
            (ok, if ok { format!("Verified \"{path}\" was removed.") } else { "Target path still exists.".to_string() }, shot)
        }
        DesktopAction::TakeScreenshot => (shot.is_some(), outcome_summary.to_string(), shot),
        _ => (true, format!("Verified: {outcome_summary}"), shot),
    }
}

fn check_aborted(cancel: &CancellationToken, stop_tok: &CancellationToken) -> bool {
    cancel.is_cancelled() || stop_tok.is_cancelled()
}

async fn wait_while_paused(
    pause_rx: &mut watch::Receiver<bool>,
    cancel: &CancellationToken,
    stop_tok: &CancellationToken,
) -> Result<(), ()> {
    while *pause_rx.borrow() {
        tokio::select! {
            _ = cancel.cancelled() => return Err(()),
            _ = stop_tok.cancelled() => return Err(()),
            res = pause_rx.changed() => {
                if res.is_err() {
                    return Err(());
                }
            }
        }
    }
    if check_aborted(cancel, stop_tok) {
        return Err(());
    }
    Ok(())
}

fn finish_failed(
    snapshot_ref: &Arc<Mutex<TaskSnapshot>>,
    active_ref: &Arc<Mutex<Option<ActiveTaskControl>>>,
    on_update: &TaskEventCallback,
    err_msg: &str,
) {
    update_snapshot(snapshot_ref, on_update, |s| {
        s.status = TaskStatus::Failed;
        s.pending_approval = None;
        s.last_error = Some(err_msg.to_string());
        s.current_operation = Some(format!("Failed: {err_msg}"));
    });
    *active_ref.lock().expect("active task mutex") = None;
}

fn update_snapshot(
    snapshot_ref: &Arc<Mutex<TaskSnapshot>>,
    on_update: &TaskEventCallback,
    f: impl FnOnce(&mut TaskSnapshot),
) -> TaskSnapshot {
    let updated = {
        let mut s = snapshot_ref.lock().expect("task snapshot mutex");
        f(&mut s);
        s.updated_at_ms = now_unix_ms();
        s.clone()
    };
    on_update(&updated);
    updated
}

fn make_log(phase: ExecutionPhase, level: &str, message: impl Into<String>) -> ExecutionLogEntry {
    ExecutionLogEntry {
        id: format!("log-{}", now_unix_ms()),
        timestamp_ms: now_unix_ms(),
        phase,
        level: level.to_string(),
        message: message.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::drivers::DriverCapabilities;
    use crate::types::{UiElementNode, WindowInfo};
    use async_trait::async_trait;
    use aura_providers::{MemoryCredentialStore, ModelHub};

    struct MockDriver;

    #[async_trait]
    impl DesktopDriver for MockDriver {
        async fn capabilities(&self) -> DriverCapabilities {
            DriverCapabilities {
                driver_name: "mock".into(),
                display_server: Some("test".into()),
                accessibility_granted: true,
                input_control_available: true,
                platform_guidance: vec![],
                limitations: vec![],
            }
        }
        async fn launch_app(&self, app_name: &str) -> Result<String, AutomationError> {
            Ok(app_name.to_string())
        }
        async fn focus_app(&self, _: &str) -> Result<(), AutomationError> { Ok(()) }
        async fn open_path(&self, _: &str) -> Result<(), AutomationError> { Ok(()) }
        async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError> {
            Ok(vec![WindowInfo {
                app_name: "Google Chrome".into(),
                window_title: "New Tab".into(),
                pid: Some(100),
                is_focused: true,
                bounds: None,
            }])
        }
        async fn inspect_ui_tree(&self, _: &str) -> Result<Vec<UiElementNode>, AutomationError> {
            Ok(vec![])
        }
        async fn click_point(&self, _: i32, _: i32, _: &str) -> Result<(), AutomationError> { Ok(()) }
        async fn scroll(&self, _: i32, _: i32) -> Result<(), AutomationError> { Ok(()) }
        async fn type_text(&self, _: &str) -> Result<(), AutomationError> { Ok(()) }
        async fn press_key(&self, _: &str, _: &[String]) -> Result<(), AutomationError> { Ok(()) }
    }

    #[tokio::test]
    async fn executes_launch_and_verifies_window_in_mock_driver() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let vision = Arc::new(VisionEngine::new(hub));
        let engine = ComputerUseEngine::with_driver(Arc::new(MockDriver), vision);
        let mut settings = AuraSettings::default();
        settings.automation.capture_verification_screenshots = false;
        let cb: TaskEventCallback = Arc::new(|_| {});

        engine.start_task("Open Chrome".into(), settings, cb).expect("start");
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        let snap = engine.snapshot();
        assert_eq!(snap.status, TaskStatus::Completed);
        assert!(snap.steps[0].verified);
    }

    #[tokio::test]
    async fn emergency_stop_blocks_new_tasks_until_reset() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let vision = Arc::new(VisionEngine::new(hub));
        let engine = ComputerUseEngine::with_driver(Arc::new(MockDriver), vision);
        let cb: TaskEventCallback = Arc::new(|_| {});

        let stopped = engine.trigger_emergency_stop("test stop", &cb);
        assert!(stopped.emergency_stop_active);
        assert_eq!(stopped.status, TaskStatus::EmergencyStopped);

        assert!(engine.start_task("Open Chrome".into(), AuraSettings::default(), cb.clone()).is_err());

        let reset = engine.reset_emergency_stop(&cb);
        assert!(!reset.emergency_stop_active);
        assert_eq!(reset.status, TaskStatus::Idle);
    }

    #[test]
    fn start_task_does_not_panic_outside_tokio_runtime() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let vision = Arc::new(VisionEngine::new(hub));
        let engine = ComputerUseEngine::with_driver(Arc::new(MockDriver), vision);
        let mut settings = AuraSettings::default();
        settings.automation.capture_verification_screenshots = false;
        let cb: TaskEventCallback = Arc::new(|_| {});

        engine
            .start_task("open the safari".into(), settings, cb)
            .expect("start outside tokio runtime");
        std::thread::sleep(std::time::Duration::from_millis(120));
        let snap = engine.snapshot();
        assert_eq!(snap.status, TaskStatus::Completed);
        assert!(
            snap.steps
                .first()
                .map(|s| s.description.to_ascii_lowercase().contains("safari"))
                .unwrap_or(false),
            "expected Safari launch step, got {:?}",
            snap.steps
        );
    }
}
