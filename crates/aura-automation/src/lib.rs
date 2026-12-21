//! `aura-automation` — Native Computer Use Engine for Project AURA (Phase 5).
//!
//! Architecture:
//! - `types`: Execution loop phases, task states, action taxonomy, approval
//!   requests, step records, execution logs, and OS environment descriptors.
//! - `safety`: Mandatory high-risk approval gates (all 6 categories always
//!   prompt the user), policy enforcement, and global `EmergencyStop` trigger.
//! - `drivers`: Cross-platform `DesktopDriver` trait with macOS, Windows, and
//!   Linux adapters plus guarded cross-platform filesystem operations.
//! - `browser`: Playwright browser automation adapter spawning
//!   `scripts/browser-worker.mjs` with SSRF URL validation and cancellation.
//! - `planner`: Deterministic command parser/planner for desktop commands and
//!   compound `"Open <app> and <task>"` instructions.
//! - `engine`: `ComputerUseEngine` running `OBSERVE -> PLAN -> ACT -> VERIFY -> CONTINUE`
//!   with pause/resume/cancel, explicit approval oneshots, verification
//!   screenshots via `VisionEngine`, and emergency stop support.

pub mod browser;
pub mod drivers;
pub mod engine;
pub mod planner;
pub mod safety;
pub mod types;

pub use browser::{validate_browser_url, BrowserAdapter, BrowserWorkerResult};
pub use drivers::{
    create_folder, delete_path_guarded, expand_user_path, native_driver, organize_folder,
    search_files, DesktopDriver, OrganizeResult,
};
pub use engine::{ComputerUseEngine, TaskEventCallback};
pub use planner::plan_desktop_command;
pub use safety::{ApprovalDecision, EmergencyStop, RiskClassification, SafetyGate};
pub use types::{
    ActionRiskLevel, ApprovalRequest, AutomationError, DesktopAction, DesktopEnvironmentStatus,
    ExecutionLogEntry, ExecutionPhase, FileEntryInfo, HighRiskCategory, TaskSnapshot,
    TaskStatus, TaskStepRecord, UiElementNode, WindowInfo,
};
