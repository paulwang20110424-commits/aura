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
pub enum MemoryError {
    #[error("SQLite storage error: {0}")]
    Database(String),
    #[error("Memory is currently disabled in settings.")]
    Disabled,
    #[error("Blocked by privacy guard ({category}): {reason}")]
    PrivacyBlocked { category: String, reason: String },
    #[error("Memory not found: {0}")]
    NotFound(String),
    #[error("Invalid memory input: {0}")]
    InvalidInput(String),
    #[error("Serialization error: {0}")]
    Serialization(String),
}

/// All 6 supported persistent personal memory categories.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MemoryKind {
    UserPreference,
    PersonalInstruction,
    ProjectInfo,
    TaskHistory,
    ConversationSummary,
    FrequentWorkflow,
}

impl MemoryKind {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::UserPreference => "user_preference",
            Self::PersonalInstruction => "personal_instruction",
            Self::ProjectInfo => "project_info",
            Self::TaskHistory => "task_history",
            Self::ConversationSummary => "conversation_summary",
            Self::FrequentWorkflow => "frequent_workflow",
        }
    }

    pub fn from_db(raw: &str) -> Self {
        match raw {
            "user_preference" => Self::UserPreference,
            "personal_instruction" => Self::PersonalInstruction,
            "project_info" => Self::ProjectInfo,
            "task_history" => Self::TaskHistory,
            "conversation_summary" => Self::ConversationSummary,
            "frequent_workflow" => Self::FrequentWorkflow,
            _ => Self::ProjectInfo,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryRecord {
    pub id: String,
    pub kind: MemoryKind,
    pub title: String,
    pub content: String,
    pub summary: String,
    pub tags: Vec<String>,
    pub source: String,
    pub pinned: bool,
    pub content_hash: String,
    pub access_count: u64,
    pub created_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RetrievedMemory {
    pub record: MemoryRecord,
    pub score: f32,
    pub keyword_score: f32,
    pub semantic_score: f32,
    pub match_reason: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryContextSelection {
    pub query: String,
    pub items: Vec<RetrievedMemory>,
    pub total_memories: usize,
    pub used_chars: usize,
    pub budget_chars: usize,
    pub memory_enabled: bool,
    pub formatted_prompt_block: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemorySaveInput {
    pub kind: MemoryKind,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default = "default_source")]
    pub source: String,
    #[serde(default)]
    pub pinned: bool,
}

fn default_source() -> String {
    "manual".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryUpdateInput {
    pub id: String,
    pub kind: MemoryKind,
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub summary: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub pinned: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemorySaveOutcome {
    pub record: MemoryRecord,
    pub merged_duplicate: bool,
    pub duplicate_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryExportBundle {
    pub schema_version: u32,
    pub exported_at_ms: u64,
    pub memories: Vec<MemoryRecord>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryImportReport {
    pub imported_count: usize,
    pub merged_duplicates: usize,
    pub blocked_sensitive: usize,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemorySnapshot {
    pub db_path: String,
    pub schema_version: u32,
    pub total_count: usize,
    pub counts_by_kind: HashMap<String, usize>,
    pub memories: Vec<MemoryRecord>,
    pub local_only: bool,
    pub enabled: bool,
}
