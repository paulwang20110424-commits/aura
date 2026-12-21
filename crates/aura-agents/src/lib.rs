//! `aura-agents` — Autonomous Agent Engine for Project AURA (Phase 7).
//!
//! Architecture:
//! - `types`: Specialized agent kinds, execution plans, checkpoints, activity
//!   entries, control-center snapshots, and real-time voice interruption parser.
//! - `tools`: Policy-aware `ToolRegistry` mapping concrete tools to agents.
//! - `context`: `ContextManager` holding bounded step outputs, artifacts,
//!   target overrides, and recovery checkpoints.
//! - `planner`: `TaskPlanner` keeping simple prompts direct (0 specialists) and
//!   decomposing complex goals into verified multi-step plans.
//! - `verifier`: `ResultVerifier` checking step outputs and final deliverables.
//! - `runtime`: `AgentRuntime` executing steps via `ModelHub`, `BrowserAdapter`,
//!   `VisionEngine`, `ComputerUseEngine`, and guarded filesystem tools.
//! - `execution_manager`: Concurrency semaphore + per-task cancel/pause/skip controls.
//! - `orchestrator`: Central `AgentOrchestrator` coordinating the full lifecycle.

pub mod context;
pub mod execution_manager;
pub mod orchestrator;
pub mod planner;
pub mod runtime;
pub mod tools;
pub mod types;
pub mod verifier;

pub use context::ContextManager;
pub use execution_manager::ExecutionManager;
pub use orchestrator::{AgentEventCallback, AgentOrchestrator};
pub use planner::TaskPlanner;
pub use runtime::{specialist_profiles, AgentRuntime, StepExecutor};
pub use tools::ToolRegistry;
pub use types::{
    now_unix_ms, parse_voice_interruption, AgentActivityEntry, AgentControlCenterSnapshot,
    AgentError, AgentKind, AgentSpecialistInfo, AgentTaskRecord, AgentTaskStatus, ExecutionPlan,
    InterruptionCommand, PlannedStep, StepStatus, TaskCheckpoint, TaskComplexity, ToolSpec,
};
pub use verifier::{ResultVerifier, VerificationOutcome};
