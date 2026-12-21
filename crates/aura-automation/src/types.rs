use aura_vision::CapturedFrame;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum AutomationError {
    #[error("Automation driver error: {0}")]
    Driver(String),
    #[error("Filesystem error: {0}")]
    Filesystem(String),
    #[error("Browser automation error: {0}")]
    Browser(String),
    #[error("Safety policy blocked action: {0}")]
    SafetyBlocked(String),
    #[error("Invalid task state: {0}")]
    InvalidState(String),
    #[error("Emergency stop is active. Reset emergency stop before starting a new task.")]
    EmergencyStopActive,
    #[error("Task cancelled by user.")]
    Cancelled,
    #[error("Approval denied by user.")]
    ApprovalDenied,
    #[error("Permission required: {0}")]
    PermissionRequired(String),
    #[error("Unsupported on this platform: {0}")]
    Unsupported(String),
}

/// Explicit phases of the computer-use execution loop.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExecutionPhase {
    Observe,
    Plan,
    Act,
    Verify,
    Continue,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    #[default]
    Idle,
    Running,
    Paused,
    AwaitingApproval,
    Completed,
    Cancelled,
    EmergencyStopped,
    Failed,
}

impl TaskStatus {
    pub const fn is_active(self) -> bool {
        matches!(self, Self::Running | Self::Paused | Self::AwaitingApproval)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionRiskLevel {
    Low,
    Medium,
    High,
}

/// The six high-risk categories that ALWAYS require explicit user approval,
/// even when the user enables session-scoped approvals.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HighRiskCategory {
    DeleteFiles,
    SendMessage,
    MakePurchase,
    SubmitForm,
    PrivilegedCommand,
    ModifySystemSettings,
}

impl HighRiskCategory {
    pub const fn label(self) -> &'static str {
        match self {
            Self::DeleteFiles => "Deleting files",
            Self::SendMessage => "Sending messages",
            Self::MakePurchase => "Making purchases",
            Self::SubmitForm => "Submitting forms",
            Self::PrivilegedCommand => "Running privileged commands",
            Self::ModifySystemSettings => "Modifying system settings",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum DesktopAction {
    // OS & application control
    LaunchApp { app_name: String },
    FocusApp { app_name: String },
    ListWindows,
    InspectUiTree { app_name: String },
    TakeScreenshot,
    // Input events
    ClickPoint { x: i32, y: i32, button: String },
    Scroll { delta_x: i32, delta_y: i32 },
    TypeText { text: String },
    PressKey { key: String, modifiers: Vec<String> },
    // Filesystem operations
    OpenPath { path: String },
    CreateFolder { path: String },
    SearchFiles { root: String, query: String, max_results: usize },
    OrganizeFolder { path: String, dry_run: bool },
    DeletePath { path: String },
    // Browser automation (Playwright)
    BrowserOpen { url: String },
    BrowserSearch { query: String, engine: Option<String> },
    BrowserNavigate { url: String },
    BrowserClick { selector: String, label: Option<String> },
    BrowserType { selector: String, text: String },
    BrowserScroll { delta_y: i32 },
    BrowserExtract { selector: Option<String> },
    BrowserFillForm { url: Option<String>, fields: Vec<(String, String)>, submit_selector: Option<String> },
    // Explicitly guarded high-risk actions
    SendMessage { app_name: String, recipient: String, body: String },
    MakePurchase { description: String, url: Option<String>, amount_hint: Option<String> },
    RunPrivilegedCommand { command: String, args: Vec<String> },
    ModifySystemSetting { setting: String, value: String },
}

impl DesktopAction {
    pub fn summary(&self) -> String {
        match self {
            Self::LaunchApp { app_name } => format!("Launch application \"{app_name}\""),
            Self::FocusApp { app_name } => format!("Focus application \"{app_name}\""),
            Self::ListWindows => "Detect open desktop windows".to_string(),
            Self::InspectUiTree { app_name } => format!("Inspect Accessibility tree for \"{app_name}\""),
            Self::TakeScreenshot => "Capture desktop screenshot".to_string(),
            Self::ClickPoint { x, y, button } => format!("{button}-click at ({x}, {y})"),
            Self::Scroll { delta_x, delta_y } => format!("Scroll by ({delta_x}, {delta_y})"),
            Self::TypeText { text } => {
                let preview: String = text.chars().take(48).collect();
                format!("Type text \"{preview}\"")
            }
            Self::PressKey { key, modifiers } => {
                if modifiers.is_empty() {
                    format!("Press key {key}")
                } else {
                    format!("Press {}+{key}", modifiers.join("+"))
                }
            }
            Self::OpenPath { path } => format!("Open path \"{path}\""),
            Self::CreateFolder { path } => format!("Create folder \"{path}\""),
            Self::SearchFiles { root, query, .. } => format!("Search \"{query}\" in \"{root}\""),
            Self::OrganizeFolder { path, dry_run } => {
                if *dry_run {
                    format!("Preview organizing folder \"{path}\"")
                } else {
                    format!("Organize files in \"{path}\"")
                }
            }
            Self::DeletePath { path } => format!("Delete \"{path}\""),
            Self::BrowserOpen { url } => format!("Open browser to {url}"),
            Self::BrowserSearch { query, .. } => format!("Search web for \"{query}\""),
            Self::BrowserNavigate { url } => format!("Navigate browser to {url}"),
            Self::BrowserClick { selector, label } => match label {
                Some(l) if !l.trim().is_empty() => format!("Click \"{l}\" ({selector})"),
                _ => format!("Click browser element \"{selector}\""),
            },
            Self::BrowserType { selector, text } => {
                let preview: String = text.chars().take(40).collect();
                format!("Type \"{preview}\" into {selector}")
            }
            Self::BrowserScroll { delta_y } => format!("Scroll browser by {delta_y}px"),
            Self::BrowserExtract { selector } => match selector {
                Some(s) => format!("Extract content matching \"{s}\""),
                None => "Extract visible page text".to_string(),
            },
            Self::BrowserFillForm { submit_selector, fields, .. } => {
                if submit_selector.is_some() {
                    format!("Fill {} form field(s) and submit", fields.len())
                } else {
                    format!("Fill {} form field(s)", fields.len())
                }
            }
            Self::SendMessage { app_name, recipient, .. } => {
                format!("Send message via {app_name} to {recipient}")
            }
            Self::MakePurchase { description, amount_hint, .. } => match amount_hint {
                Some(amt) => format!("Make purchase: {description} ({amt})"),
                None => format!("Make purchase: {description}"),
            },
            Self::RunPrivilegedCommand { command, args } => {
                format!("Run privileged command: {command} {}", args.join(" "))
            }
            Self::ModifySystemSetting { setting, value } => {
                format!("Modify system setting \"{setting}\" -> \"{value}\"")
            }
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WindowInfo {
    pub app_name: String,
    pub window_title: String,
    pub pid: Option<u32>,
    pub is_focused: bool,
    pub bounds: Option<(i32, i32, i32, i32)>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UiElementNode {
    pub role: String,
    pub title: String,
    pub value: Option<String>,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FileEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopEnvironmentStatus {
    pub os: String,
    pub arch: String,
    pub driver_name: String,
    pub display_server: Option<String>,
    pub accessibility_granted: bool,
    pub screen_recording_granted: bool,
    pub input_control_available: bool,
    pub playwright_available: bool,
    pub playwright_status: String,
    pub open_windows: Vec<WindowInfo>,
    pub platform_guidance: Vec<String>,
    pub limitations: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ApprovalRequest {
    pub id: String,
    pub task_id: String,
    pub step_index: usize,
    pub action_summary: String,
    pub risk_level: ActionRiskLevel,
    pub category: Option<HighRiskCategory>,
    pub reason: String,
    pub requested_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutionLogEntry {
    pub id: String,
    pub timestamp_ms: u64,
    pub phase: ExecutionPhase,
    pub level: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskStepRecord {
    pub index: usize,
    pub phase: ExecutionPhase,
    pub description: String,
    pub action_summary: String,
    pub risk_level: ActionRiskLevel,
    pub status: String,
    pub verification_result: Option<String>,
    pub verified: bool,
    pub screenshot_label: Option<String>,
    pub started_at_ms: u64,
    pub finished_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskSnapshot {
    pub task_id: Option<String>,
    pub goal: Option<String>,
    pub status: TaskStatus,
    pub current_phase: ExecutionPhase,
    pub current_app: Option<String>,
    pub current_operation: Option<String>,
    pub progress_percent: u8,
    pub steps_completed: usize,
    pub steps_total: usize,
    pub emergency_stop_active: bool,
    pub pending_approval: Option<ApprovalRequest>,
    pub steps: Vec<TaskStepRecord>,
    pub logs: Vec<ExecutionLogEntry>,
    pub latest_screenshot: Option<CapturedFrame>,
    pub last_error: Option<String>,
    pub updated_at_ms: u64,
}

impl Default for TaskSnapshot {
    fn default() -> Self {
        Self {
            task_id: None,
            goal: None,
            status: TaskStatus::Idle,
            current_phase: ExecutionPhase::Observe,
            current_app: None,
            current_operation: None,
            progress_percent: 0,
            steps_completed: 0,
            steps_total: 0,
            emergency_stop_active: false,
            pending_approval: None,
            steps: Vec::new(),
            logs: Vec::new(),
            latest_screenshot: None,
            last_error: None,
            updated_at_ms: now_unix_ms(),
        }
    }
}
