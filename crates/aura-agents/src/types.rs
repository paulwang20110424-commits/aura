use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum AgentError {
    #[error("Invalid task goal: {0}")]
    InvalidGoal(String),
    #[error("Task not found: {0}")]
    TaskNotFound(String),
    #[error("Invalid task transition: {0}")]
    InvalidState(String),
    #[error("Tool blocked by safety policy: {0}")]
    PolicyBlocked(String),
    #[error("Execution error: {0}")]
    Execution(String),
    #[error("Verification failed: {0}")]
    VerificationFailed(String),
    #[error("Voice interruption disabled in settings.")]
    VoiceInterruptionDisabled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentKind {
    /// Direct single-agent execution for simple questions (spawns no specialists).
    Direct,
    Research,
    Browser,
    ComputerUse,
    Vision,
    Coding,
    FileManagement,
}

impl AgentKind {
    pub const fn id(self) -> &'static str {
        match self {
            Self::Direct => "direct",
            Self::Research => "research",
            Self::Browser => "browser",
            Self::ComputerUse => "computer_use",
            Self::Vision => "vision",
            Self::Coding => "coding",
            Self::FileManagement => "file_management",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::Direct => "Direct Assistant",
            Self::Research => "Research Agent",
            Self::Browser => "Browser Agent",
            Self::ComputerUse => "Computer Use Agent",
            Self::Vision => "Vision Agent",
            Self::Coding => "Coding Agent",
            Self::FileManagement => "File Management Agent",
        }
    }

    pub const fn is_specialist(self) -> bool {
        !matches!(self, Self::Direct)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskComplexity {
    Simple,
    MultiStep,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AgentTaskStatus {
    Pending,
    Planning,
    Running,
    Paused,
    Completed,
    Cancelled,
    Failed,
}

impl AgentTaskStatus {
    pub const fn is_active(self) -> bool {
        matches!(self, Self::Planning | Self::Running | Self::Paused)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StepStatus {
    Pending,
    Running,
    Retrying,
    Verified,
    Skipped,
    Failed,
    Cancelled,
}

/// Real-time voice interruption commands supported by AURA's orchestrator.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum InterruptionCommand {
    Stop,
    Wait,
    Continue,
    SkipStep,
    ChangeTarget { new_target: String },
    DoSomethingElse { new_goal: String },
}

/// Parses spoken or typed real-time interruption phrases into structured commands.
pub fn parse_voice_interruption(utterance: &str) -> Option<InterruptionCommand> {
    let cleaned = utterance
        .trim()
        .trim_end_matches(|c: char| matches!(c, '.' | '!' | '?'))
        .trim();
    if cleaned.is_empty() {
        return None;
    }
    let lower = cleaned.to_ascii_lowercase();

    if matches!(
        lower.as_str(),
        "stop" | "stop it" | "stop now" | "cancel" | "abort" | "halt"
    ) {
        return Some(InterruptionCommand::Stop);
    }
    if matches!(
        lower.as_str(),
        "wait" | "wait a second" | "hold on" | "pause" | "freeze"
    ) {
        return Some(InterruptionCommand::Wait);
    }
    if matches!(
        lower.as_str(),
        "continue" | "resume" | "go on" | "keep going" | "proceed"
    ) {
        return Some(InterruptionCommand::Continue);
    }
    if matches!(
        lower.as_str(),
        "skip" | "skip this step" | "skip step" | "next step"
    ) {
        return Some(InterruptionCommand::SkipStep);
    }

    for prefix in [
        "change the target to ",
        "change target to ",
        "retarget to ",
        "switch target to ",
    ] {
        if let Some(rest) = strip_prefix_ci(cleaned, prefix) {
            let new_target = rest.trim().to_string();
            if !new_target.is_empty() {
                return Some(InterruptionCommand::ChangeTarget { new_target });
            }
        }
    }

    for prefix in [
        "do something else: ",
        "do something else, ",
        "do something else ",
        "instead do ",
        "instead, ",
        "instead ",
    ] {
        if let Some(rest) = strip_prefix_ci(cleaned, prefix) {
            let new_goal = rest.trim().to_string();
            if !new_goal.is_empty() {
                return Some(InterruptionCommand::DoSomethingElse { new_goal });
            }
        }
    }

    None
}

fn strip_prefix_ci<'a>(input: &'a str, prefix: &str) -> Option<&'a str> {
    if input.len() >= prefix.len()
        && input.is_char_boundary(prefix.len())
        && input[..prefix.len()].eq_ignore_ascii_case(prefix)
    {
        Some(&input[prefix.len()..])
    } else {
        None
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolSpec {
    pub name: String,
    pub description: String,
    pub allowed_agents: Vec<AgentKind>,
    pub requires_write_permission: bool,
    pub category: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlannedStep {
    pub index: usize,
    pub title: String,
    pub instruction: String,
    pub agent: AgentKind,
    pub tool_name: String,
    pub status: StepStatus,
    pub attempts: u8,
    pub output: Option<String>,
    pub error: Option<String>,
    pub verified: bool,
    pub verification_note: Option<String>,
    pub started_at_ms: Option<u64>,
    pub finished_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExecutionPlan {
    pub complexity: TaskComplexity,
    pub summary: String,
    pub specialists_used: Vec<AgentKind>,
    pub steps: Vec<PlannedStep>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskCheckpoint {
    pub task_id: String,
    pub next_step_index: usize,
    pub target_override: Option<String>,
    pub artifacts: HashMap<String, String>,
    pub saved_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSpecialistInfo {
    pub id: String,
    pub kind: AgentKind,
    pub name: String,
    pub description: String,
    pub model_category: String,
    pub tools: Vec<String>,
    pub enabled: bool,
    pub active_tasks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentActivityEntry {
    pub id: String,
    pub task_id: Option<String>,
    pub agent: AgentKind,
    pub level: String,
    pub message: String,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentTaskRecord {
    pub id: String,
    pub goal: String,
    pub active_target: Option<String>,
    pub status: AgentTaskStatus,
    pub complexity: TaskComplexity,
    pub plan: ExecutionPlan,
    pub current_step_index: usize,
    pub progress_percent: u8,
    pub result_summary: Option<String>,
    pub last_error: Option<String>,
    pub checkpoint: Option<TaskCheckpoint>,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
    pub finished_at_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentControlCenterSnapshot {
    pub max_parallel_tasks: u8,
    pub running_count: usize,
    pub pending_count: usize,
    pub completed_count: usize,
    pub failed_count: usize,
    pub tasks: Vec<AgentTaskRecord>,
    pub specialists: Vec<AgentSpecialistInfo>,
    pub activity: Vec<AgentActivityEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_all_six_voice_interruption_commands() {
        assert_eq!(
            parse_voice_interruption("Stop."),
            Some(InterruptionCommand::Stop)
        );
        assert_eq!(
            parse_voice_interruption("Wait"),
            Some(InterruptionCommand::Wait)
        );
        assert_eq!(
            parse_voice_interruption("Continue"),
            Some(InterruptionCommand::Continue)
        );
        assert_eq!(
            parse_voice_interruption("Skip this step!"),
            Some(InterruptionCommand::SkipStep)
        );
        assert_eq!(
            parse_voice_interruption("Change the target to robotics programs"),
            Some(InterruptionCommand::ChangeTarget {
                new_target: "robotics programs".into()
            })
        );
        assert_eq!(
            parse_voice_interruption("Do something else: summarize my notes"),
            Some(InterruptionCommand::DoSomethingElse {
                new_goal: "summarize my notes".into()
            })
        );
        assert_eq!(parse_voice_interruption("Tell me a joke"), None);
    }
}
