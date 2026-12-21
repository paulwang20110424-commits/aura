use crate::context::ContextManager;
use crate::execution_manager::ExecutionManager;
use crate::planner::TaskPlanner;
use crate::runtime::{specialist_profiles, AgentRuntime, StepExecutor};
use crate::tools::ToolRegistry;
use crate::types::{
    now_unix_ms, parse_voice_interruption, AgentActivityEntry, AgentControlCenterSnapshot,
    AgentError, AgentKind, AgentTaskRecord, AgentTaskStatus, InterruptionCommand, StepStatus,
};
use crate::verifier::ResultVerifier;
use aura_core::{AgentPreferences, AuraSettings};
use aura_providers::ModelHub;
use aura_vision::VisionEngine;
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

pub type AgentEventCallback = Arc<dyn Fn(&AgentControlCenterSnapshot) + Send + Sync>;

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

struct OrchestratorInner {
    prefs: AgentPreferences,
    tasks: Vec<AgentTaskRecord>,
    activity: Vec<AgentActivityEntry>,
    context: ContextManager,
}

/// Central orchestrator coordinating planning, tool selection, specialist
/// execution, verification, retries, parallel limits, voice interruptions,
/// and checkpoint recovery.
pub struct AgentOrchestrator {
    registry: ToolRegistry,
    executor: Arc<dyn StepExecutor>,
    exec_mgr: Arc<ExecutionManager>,
    inner: Arc<Mutex<OrchestratorInner>>,
    id_seq: AtomicU64,
}

impl AgentOrchestrator {
    pub fn new(
        model_hub: Arc<ModelHub>,
        vision: Arc<VisionEngine>,
        prefs: &AgentPreferences,
    ) -> Self {
        Self::with_executor(Arc::new(AgentRuntime::new(model_hub, vision)), prefs)
    }

    pub fn with_executor(executor: Arc<dyn StepExecutor>, prefs: &AgentPreferences) -> Self {
        Self {
            registry: ToolRegistry::default_registry(),
            executor,
            exec_mgr: Arc::new(ExecutionManager::new(prefs.max_parallel_tasks as usize)),
            inner: Arc::new(Mutex::new(OrchestratorInner {
                prefs: prefs.clone(),
                tasks: Vec::new(),
                activity: Vec::new(),
                context: ContextManager::new(),
            })),
            id_seq: AtomicU64::new(1),
        }
    }

    pub fn update_preferences(&self, prefs: AgentPreferences, on_update: &AgentEventCallback) {
        self.exec_mgr.set_max_parallel(prefs.max_parallel_tasks as usize);
        {
            let mut inner = self.inner.lock().expect("orchestrator mutex");
            inner.prefs = prefs;
        }
        on_update(&self.snapshot());
    }

    pub fn snapshot(&self) -> AgentControlCenterSnapshot {
        let inner = self.inner.lock().expect("orchestrator mutex");
        let mut running_count = 0usize;
        let mut pending_count = 0usize;
        let mut completed_count = 0usize;
        let mut failed_count = 0usize;
        let mut active_by_kind: HashMap<AgentKind, usize> = HashMap::new();

        for t in &inner.tasks {
            match t.status {
                AgentTaskStatus::Planning | AgentTaskStatus::Running | AgentTaskStatus::Paused => {
                    running_count += 1;
                    if let Some(step) = t.plan.steps.get(t.current_step_index) {
                        *active_by_kind.entry(step.agent).or_insert(0) += 1;
                    }
                }
                AgentTaskStatus::Pending => pending_count += 1,
                AgentTaskStatus::Completed => completed_count += 1,
                AgentTaskStatus::Failed | AgentTaskStatus::Cancelled => failed_count += 1,
            }
        }

        AgentControlCenterSnapshot {
            max_parallel_tasks: inner.prefs.max_parallel_tasks,
            running_count,
            pending_count,
            completed_count,
            failed_count,
            tasks: inner.tasks.clone(),
            specialists: specialist_profiles(&inner.prefs, &self.registry, &active_by_kind),
            activity: inner.activity.iter().rev().take(60).cloned().collect(),
        }
    }

    pub fn submit_task(
        &self,
        goal: String,
        settings: AuraSettings,
        on_update: AgentEventCallback,
    ) -> Result<AgentTaskRecord, AgentError> {
        let cleaned = goal.trim().to_string();
        if cleaned.is_empty() {
            return Err(AgentError::InvalidGoal("Task goal cannot be empty.".to_string()));
        }

        let seq = self.id_seq.fetch_add(1, Ordering::SeqCst);
        let task_id = format!("agt-{}-{seq}", now_unix_ms());
        let now = now_unix_ms();

        let record = {
            let mut inner = self.inner.lock().expect("orchestrator mutex");
            let plan = TaskPlanner::plan(&cleaned, &inner.prefs, &self.registry);
            let rec = AgentTaskRecord {
                id: task_id.clone(),
                goal: cleaned.clone(),
                active_target: None,
                status: AgentTaskStatus::Pending,
                complexity: plan.complexity,
                plan,
                current_step_index: 0,
                progress_percent: 0,
                result_summary: None,
                last_error: None,
                checkpoint: None,
                created_at_ms: now,
                updated_at_ms: now,
                finished_at_ms: None,
            };
            inner.tasks.insert(0, rec.clone());
            push_activity(
                &mut inner,
                Some(task_id.clone()),
                AgentKind::Direct,
                "info",
                format!("Queued task: {cleaned} ({})", rec.plan.summary),
            );
            rec
        };

        on_update(&self.snapshot());
        self.spawn_worker(task_id, 0, settings, on_update);
        Ok(record)
    }

    pub fn interrupt_task(
        &self,
        task_id: &str,
        command: InterruptionCommand,
        settings: AuraSettings,
        on_update: &AgentEventCallback,
    ) -> Result<AgentControlCenterSnapshot, AgentError> {
        match command {
            InterruptionCommand::Stop => {
                self.exec_mgr.cancel(task_id);
                let mut inner = self.inner.lock().expect("orchestrator mutex");
                let Some(idx) = inner.tasks.iter().position(|t| t.id == task_id) else {
                    return Err(AgentError::TaskNotFound(task_id.to_string()));
                };
                let step_idx = inner.tasks[idx].current_step_index;
                let cp = inner.context.create_checkpoint(task_id, step_idx);
                let t = &mut inner.tasks[idx];
                t.status = AgentTaskStatus::Cancelled;
                t.checkpoint = Some(cp);
                t.updated_at_ms = now_unix_ms();
                t.finished_at_ms = Some(now_unix_ms());
                if let Some(step) = t.plan.steps.get_mut(step_idx) {
                    if matches!(step.status, StepStatus::Running | StepStatus::Pending | StepStatus::Retrying) {
                        step.status = StepStatus::Cancelled;
                    }
                }
                push_activity(&mut inner, Some(task_id.into()), AgentKind::Direct, "warn", "Task stopped by user.");
            }
            InterruptionCommand::Wait => {
                self.exec_mgr.set_paused(task_id, true);
                let mut inner = self.inner.lock().expect("orchestrator mutex");
                let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) else {
                    return Err(AgentError::TaskNotFound(task_id.to_string()));
                };
                if t.status == AgentTaskStatus::Running || t.status == AgentTaskStatus::Pending {
                    t.status = AgentTaskStatus::Paused;
                    t.updated_at_ms = now_unix_ms();
                    push_activity(&mut inner, Some(task_id.into()), AgentKind::Direct, "info", "Task paused (Wait).");
                }
            }
            InterruptionCommand::Continue => {
                self.exec_mgr.set_paused(task_id, false);
                let mut inner = self.inner.lock().expect("orchestrator mutex");
                let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) else {
                    return Err(AgentError::TaskNotFound(task_id.to_string()));
                };
                if t.status == AgentTaskStatus::Paused {
                    t.status = AgentTaskStatus::Running;
                    t.updated_at_ms = now_unix_ms();
                    push_activity(&mut inner, Some(task_id.into()), AgentKind::Direct, "info", "Task resumed (Continue).");
                }
            }
            InterruptionCommand::SkipStep => {
                self.exec_mgr.request_skip_step(task_id);
                let mut inner = self.inner.lock().expect("orchestrator mutex");
                let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) else {
                    return Err(AgentError::TaskNotFound(task_id.to_string()));
                };
                let step_idx = t.current_step_index;
                if let Some(step) = t.plan.steps.get_mut(step_idx) {
                    step.status = StepStatus::Skipped;
                    step.verification_note = Some("Skipped by user interruption.".to_string());
                    step.finished_at_ms = Some(now_unix_ms());
                }
                t.current_step_index = (step_idx + 1).min(t.plan.steps.len());
                t.updated_at_ms = now_unix_ms();
                push_activity(
                    &mut inner,
                    Some(task_id.into()),
                    AgentKind::Direct,
                    "warn",
                    format!("Skipped step {}.", step_idx + 1),
                );
            }
            InterruptionCommand::ChangeTarget { new_target } => {
                let mut inner = self.inner.lock().expect("orchestrator mutex");
                let Some(idx) = inner.tasks.iter().position(|t| t.id == task_id) else {
                    return Err(AgentError::TaskNotFound(task_id.to_string()));
                };
                inner.context.set_target_override(task_id, new_target.clone());
                let t = &mut inner.tasks[idx];
                t.active_target = Some(new_target.clone());
                TaskPlanner::retarget_remaining_steps(&mut t.plan, &new_target);
                t.updated_at_ms = now_unix_ms();
                push_activity(
                    &mut inner,
                    Some(task_id.into()),
                    AgentKind::Direct,
                    "info",
                    format!("Target changed to \"{new_target}\"; verified steps preserved."),
                );
            }
            InterruptionCommand::DoSomethingElse { new_goal } => {
                let _ = self.interrupt_task(task_id, InterruptionCommand::Stop, settings.clone(), on_update);
                let _ = self.submit_task(new_goal, settings, Arc::clone(on_update))?;
                return Ok(self.snapshot());
            }
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn handle_voice_interruption(
        &self,
        task_id: Option<&str>,
        utterance: &str,
        settings: AuraSettings,
        on_update: &AgentEventCallback,
    ) -> Result<(InterruptionCommand, AgentControlCenterSnapshot), AgentError> {
        {
            let inner = self.inner.lock().expect("orchestrator mutex");
            if !inner.prefs.allow_voice_interruption {
                return Err(AgentError::VoiceInterruptionDisabled);
            }
        }
        let cmd = parse_voice_interruption(utterance).ok_or_else(|| {
            AgentError::InvalidGoal(format!("Unrecognized voice interruption: \"{utterance}\""))
        })?;
        let target_id = match task_id {
            Some(id) => id.to_string(),
            None => {
                let inner = self.inner.lock().expect("orchestrator mutex");
                inner
                    .tasks
                    .iter()
                    .find(|t| t.status.is_active() || t.status == AgentTaskStatus::Pending)
                    .map(|t| t.id.clone())
                    .ok_or_else(|| AgentError::TaskNotFound("No active task to interrupt.".to_string()))?
            }
        };
        let snap = self.interrupt_task(&target_id, cmd.clone(), settings, on_update)?;
        Ok((cmd, snap))
    }

    pub fn recover_task(
        &self,
        task_id: &str,
        settings: AuraSettings,
        on_update: AgentEventCallback,
    ) -> Result<AgentControlCenterSnapshot, AgentError> {
        let resume_idx = {
            let mut inner = self.inner.lock().expect("orchestrator mutex");
            let Some(idx) = inner.tasks.iter().position(|t| t.id == task_id) else {
                return Err(AgentError::TaskNotFound(task_id.to_string()));
            };
            let (status, fallback_idx) = {
                let t = &inner.tasks[idx];
                (t.status, t.current_step_index)
            };
            if !matches!(
                status,
                AgentTaskStatus::Failed | AgentTaskStatus::Cancelled | AgentTaskStatus::Paused
            ) {
                return Err(AgentError::InvalidState(
                    "Only failed, cancelled, or paused tasks can be recovered from checkpoint."
                        .to_string(),
                ));
            }
            let cp = inner
                .context
                .latest_checkpoint(task_id)
                .map(|c| c.next_step_index)
                .unwrap_or(fallback_idx);
            let next_idx = {
                let t = &mut inner.tasks[idx];
                t.status = AgentTaskStatus::Pending;
                t.last_error = None;
                t.finished_at_ms = None;
                t.current_step_index = cp.min(t.plan.steps.len().saturating_sub(1));
                for s in t.plan.steps.iter_mut().skip(t.current_step_index) {
                    if !matches!(s.status, StepStatus::Verified | StepStatus::Skipped) {
                        s.status = StepStatus::Pending;
                        s.error = None;
                    }
                }
                t.updated_at_ms = now_unix_ms();
                t.current_step_index
            };
            push_activity(
                &mut inner,
                Some(task_id.into()),
                AgentKind::Direct,
                "info",
                format!("Recovering task from checkpoint at step {}.", next_idx + 1),
            );
            next_idx
        };

        let snap = self.snapshot();
        on_update(&snap);
        self.spawn_worker(task_id.to_string(), resume_idx, settings, on_update);
        Ok(snap)
    }

    pub fn stop_all(&self, reason: &str, on_update: &AgentEventCallback) -> AgentControlCenterSnapshot {
        self.exec_mgr.cancel_all();
        {
            let mut inner = self.inner.lock().expect("orchestrator mutex");
            let active_ids: Vec<(String, usize)> = inner
                .tasks
                .iter()
                .filter(|t| t.status.is_active() || t.status == AgentTaskStatus::Pending)
                .map(|t| (t.id.clone(), t.current_step_index))
                .collect();
            for (tid, sidx) in active_ids {
                let cp = inner.context.create_checkpoint(&tid, sidx);
                if let Some(t) = inner.tasks.iter_mut().find(|t| t.id == tid) {
                    t.status = AgentTaskStatus::Cancelled;
                    t.checkpoint = Some(cp);
                    t.last_error = Some(reason.to_string());
                    t.finished_at_ms = Some(now_unix_ms());
                    t.updated_at_ms = now_unix_ms();
                }
            }
            push_activity(&mut inner, None, AgentKind::Direct, "error", format!("Stopped all tasks: {reason}"));
        }
        let snap = self.snapshot();
        on_update(&snap);
        snap
    }

    fn spawn_worker(
        &self,
        task_id: String,
        start_index: usize,
        settings: AuraSettings,
        on_update: AgentEventCallback,
    ) {
        let (cancel, mut pause_rx, skip_flag) = self.exec_mgr.register(&task_id);
        let sem = self.exec_mgr.semaphore();
        let inner_ref = Arc::clone(&self.inner);
        let exec_ref = Arc::clone(&self.executor);
        let mgr_ref = Arc::clone(&self.exec_mgr);
        let reg_ref = self.registry.clone();

        let worker = async move {
            let _permit = tokio::select! {
                _ = cancel.cancelled() => {
                    mgr_ref.remove(&task_id);
                    return;
                }
                res = sem.acquire_owned() => match res {
                    Ok(p) => p,
                    Err(_) => {
                        mgr_ref.remove(&task_id);
                        return;
                    }
                }
            };

            let (total_steps, max_retries, goal) = {
                let mut inner = inner_ref.lock().expect("orchestrator mutex");
                let max_retries = inner.prefs.max_retries_per_step;
                let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) else {
                    mgr_ref.remove(&task_id);
                    return;
                };
                t.status = AgentTaskStatus::Running;
                t.updated_at_ms = now_unix_ms();
                (t.plan.steps.len(), max_retries, t.goal.clone())
            };
            on_update(&snapshot_from_inner(&inner_ref, &reg_ref));

            for idx in start_index..total_steps {
                if wait_if_paused(&mut pause_rx, &cancel).await.is_err() {
                    mgr_ref.remove(&task_id);
                    return;
                }
                if skip_flag.swap(false, Ordering::SeqCst) {
                    continue;
                }

                let (step_snapshot, ctx_summary) = {
                    let mut inner = inner_ref.lock().expect("orchestrator mutex");
                    let ctx = inner.context.build_context_summary(&task_id);
                    let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) else {
                        mgr_ref.remove(&task_id);
                        return;
                    };
                    t.current_step_index = idx;
                    let step = &mut t.plan.steps[idx];
                    if matches!(step.status, StepStatus::Verified | StepStatus::Skipped) {
                        continue;
                    }
                    if !reg_ref.is_allowed_under_policy(&step.tool_name, settings.safety_policy) {
                        let msg = format!(
                            "Tool '{}' blocked by Read-Only safety policy.",
                            step.tool_name
                        );
                        step.status = StepStatus::Failed;
                        step.error = Some(msg.clone());
                        t.status = AgentTaskStatus::Failed;
                        t.last_error = Some(msg.clone());
                        t.finished_at_ms = Some(now_unix_ms());
                        let cp = inner.context.create_checkpoint(&task_id, idx);
                        if let Some(task) = inner.tasks.iter_mut().find(|t| t.id == task_id) {
                            task.checkpoint = Some(cp);
                        }
                        push_activity(&mut inner, Some(task_id.clone()), AgentKind::Direct, "error", msg);
                        drop(inner);
                        on_update(&snapshot_from_inner(&inner_ref, &reg_ref));
                        mgr_ref.remove(&task_id);
                        return;
                    }
                    step.status = StepStatus::Running;
                    step.started_at_ms = Some(now_unix_ms());
                    t.updated_at_ms = now_unix_ms();
                    (step.clone(), ctx)
                };
                on_update(&snapshot_from_inner(&inner_ref, &reg_ref));

                let mut attempt = 0u8;
                let mut succeeded = false;
                let mut last_reason = String::new();

                while attempt <= max_retries {
                    if cancel.is_cancelled() {
                        mgr_ref.remove(&task_id);
                        return;
                    }
                    attempt += 1;
                    let res = exec_ref
                        .execute_step(&step_snapshot, &ctx_summary, &settings, cancel.clone())
                        .await;
                    if skip_flag.swap(false, Ordering::SeqCst) {
                        succeeded = true;
                        break;
                    }
                    let outcome = ResultVerifier::verify_step(&step_snapshot, &res);
                    if outcome.passed {
                        let out_text = res.unwrap_or_default();
                        let mut inner = inner_ref.lock().expect("orchestrator mutex");
                        inner.context.record_step_output(&task_id, idx, out_text.clone());
                        let cp = inner.context.create_checkpoint(&task_id, idx + 1);
                        if let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) {
                            if let Some(s) = t.plan.steps.get_mut(idx) {
                                s.status = StepStatus::Verified;
                                s.attempts = attempt;
                                s.output = Some(out_text);
                                s.verified = true;
                                s.verification_note = Some(outcome.reason.clone());
                                s.finished_at_ms = Some(now_unix_ms());
                            }
                            t.checkpoint = Some(cp);
                            t.progress_percent = (((idx + 1) * 100) / total_steps.max(1)) as u8;
                            t.updated_at_ms = now_unix_ms();
                        }
                        push_activity(
                            &mut inner,
                            Some(task_id.clone()),
                            step_snapshot.agent,
                            "info",
                            outcome.reason,
                        );
                        succeeded = true;
                        break;
                    }
                    last_reason = outcome.reason.clone();
                    if !outcome.recoverable || attempt > max_retries {
                        break;
                    }
                    let mut inner = inner_ref.lock().expect("orchestrator mutex");
                    if let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) {
                        if let Some(s) = t.plan.steps.get_mut(idx) {
                            s.status = StepStatus::Retrying;
                            s.attempts = attempt;
                            s.error = Some(outcome.reason.clone());
                        }
                    }
                    push_activity(
                        &mut inner,
                        Some(task_id.clone()),
                        step_snapshot.agent,
                        "warn",
                        format!("Retrying '{}' (attempt {attempt}): {}", step_snapshot.title, outcome.reason),
                    );
                }

                if !succeeded {
                    let mut inner = inner_ref.lock().expect("orchestrator mutex");
                    let cp = inner.context.create_checkpoint(&task_id, idx);
                    if let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) {
                        if let Some(s) = t.plan.steps.get_mut(idx) {
                            s.status = StepStatus::Failed;
                            s.attempts = attempt;
                            s.error = Some(last_reason.clone());
                            s.finished_at_ms = Some(now_unix_ms());
                        }
                        t.status = AgentTaskStatus::Failed;
                        t.checkpoint = Some(cp);
                        t.last_error = Some(last_reason.clone());
                        t.finished_at_ms = Some(now_unix_ms());
                        t.updated_at_ms = now_unix_ms();
                    }
                    push_activity(
                        &mut inner,
                        Some(task_id.clone()),
                        step_snapshot.agent,
                        "error",
                        format!("Step failed: {last_reason}"),
                    );
                    drop(inner);
                    on_update(&snapshot_from_inner(&inner_ref, &reg_ref));
                    mgr_ref.remove(&task_id);
                    return;
                }

                on_update(&snapshot_from_inner(&inner_ref, &reg_ref));
            }

            {
                let mut inner = inner_ref.lock().expect("orchestrator mutex");
                let outputs = inner.context.all_outputs(&task_id);
                let final_check = ResultVerifier::verify_final_result(&goal, &outputs);
                if let Some(t) = inner.tasks.iter_mut().find(|t| t.id == task_id) {
                    t.status = if final_check.passed {
                        AgentTaskStatus::Completed
                    } else {
                        AgentTaskStatus::Failed
                    };
                    t.progress_percent = if final_check.passed { 100 } else { t.progress_percent };
                    t.result_summary = outputs.last().cloned().or(Some(final_check.reason.clone()));
                    t.finished_at_ms = Some(now_unix_ms());
                    t.updated_at_ms = now_unix_ms();
                }
                push_activity(
                    &mut inner,
                    Some(task_id.clone()),
                    AgentKind::Direct,
                    if final_check.passed { "info" } else { "error" },
                    final_check.reason,
                );
            }
            on_update(&snapshot_from_inner(&inner_ref, &reg_ref));
            mgr_ref.remove(&task_id);
        };
        spawn_async(worker);
    }
}

async fn wait_if_paused(
    pause_rx: &mut watch::Receiver<bool>,
    cancel: &CancellationToken,
) -> Result<(), ()> {
    while *pause_rx.borrow() {
        tokio::select! {
            _ = cancel.cancelled() => return Err(()),
            res = pause_rx.changed() => {
                if res.is_err() {
                    return Err(());
                }
            }
        }
    }
    if cancel.is_cancelled() {
        return Err(());
    }
    Ok(())
}

fn push_activity(
    inner: &mut OrchestratorInner,
    task_id: Option<String>,
    agent: AgentKind,
    level: &str,
    message: impl Into<String>,
) {
    let idx = inner.activity.len();
    inner.activity.push(AgentActivityEntry {
        id: format!("act-{}-{idx}", now_unix_ms()),
        task_id,
        agent,
        level: level.to_string(),
        message: message.into(),
        timestamp_ms: now_unix_ms(),
    });
    if inner.activity.len() > 200 {
        inner.activity.remove(0);
    }
}

fn snapshot_from_inner(
    inner_ref: &Arc<Mutex<OrchestratorInner>>,
    registry: &ToolRegistry,
) -> AgentControlCenterSnapshot {
    let inner = inner_ref.lock().expect("orchestrator mutex");
    let mut running_count = 0usize;
    let mut pending_count = 0usize;
    let mut completed_count = 0usize;
    let mut failed_count = 0usize;
    let mut active_by_kind: HashMap<AgentKind, usize> = HashMap::new();

    for t in &inner.tasks {
        match t.status {
            AgentTaskStatus::Planning | AgentTaskStatus::Running | AgentTaskStatus::Paused => {
                running_count += 1;
                if let Some(step) = t.plan.steps.get(t.current_step_index) {
                    *active_by_kind.entry(step.agent).or_insert(0) += 1;
                }
            }
            AgentTaskStatus::Pending => pending_count += 1,
            AgentTaskStatus::Completed => completed_count += 1,
            AgentTaskStatus::Failed | AgentTaskStatus::Cancelled => failed_count += 1,
        }
    }

    AgentControlCenterSnapshot {
        max_parallel_tasks: inner.prefs.max_parallel_tasks,
        running_count,
        pending_count,
        completed_count,
        failed_count,
        tasks: inner.tasks.clone(),
        specialists: specialist_profiles(&inner.prefs, registry, &active_by_kind),
        activity: inner.activity.iter().rev().take(60).cloned().collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::PlannedStep;
    use async_trait::async_trait;

    struct FlakyOnceExecutor {
        calls: AtomicU64,
    }

    #[async_trait]
    impl StepExecutor for FlakyOnceExecutor {
        async fn execute_step(
            &self,
            step: &PlannedStep,
            _ctx: &str,
            _settings: &AuraSettings,
            _cancel: CancellationToken,
        ) -> Result<String, String> {
            let n = self.calls.fetch_add(1, Ordering::SeqCst);
            if n == 0 {
                Err("Transient network timeout".to_string())
            } else {
                Ok(format!("Verified output for {}", step.title))
            }
        }
    }

    #[tokio::test]
    async fn retries_transient_failure_and_completes_direct_task() {
        let prefs = AgentPreferences::default();
        let orch = AgentOrchestrator::with_executor(
            Arc::new(FlakyOnceExecutor {
                calls: AtomicU64::new(0),
            }),
            &prefs,
        );
        let cb: AgentEventCallback = Arc::new(|_| {});
        let rec = orch
            .submit_task("What is water's boiling point?".into(), AuraSettings::default(), cb)
            .unwrap();
        assert_eq!(rec.plan.specialists_used.len(), 0);
        tokio::time::sleep(std::time::Duration::from_millis(80)).await;
        let snap = orch.snapshot();
        assert_eq!(snap.completed_count, 1);
    }

    #[tokio::test]
    async fn retarget_preserves_checkpoint_and_recovers_after_stop() {
        let prefs = AgentPreferences::default();
        let orch = AgentOrchestrator::with_executor(
            Arc::new(FlakyOnceExecutor {
                calls: AtomicU64::new(1),
            }),
            &prefs,
        );
        let cb: AgentEventCallback = Arc::new(|_| {});
        let rec = orch
            .submit_task(
                "Find information about five aerospace engineering programs, compare them, and create a report.".into(),
                AuraSettings::default(),
                cb.clone(),
            )
            .unwrap();

        let _ = orch.interrupt_task(
            &rec.id,
            InterruptionCommand::ChangeTarget {
                new_target: "robotics programs".into(),
            },
            AuraSettings::default(),
            &cb,
        );
        let _ = orch.interrupt_task(&rec.id, InterruptionCommand::Stop, AuraSettings::default(), &cb);
        assert!(orch.snapshot().tasks.iter().any(|t| t.status == AgentTaskStatus::Cancelled));

        let _ = orch.recover_task(&rec.id, AuraSettings::default(), cb).unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(120)).await;
        assert_eq!(orch.snapshot().completed_count, 1);
    }
}
