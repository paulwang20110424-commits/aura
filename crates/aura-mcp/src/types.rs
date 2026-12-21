use aura_core::{McpServerConfig, PluginCategory, PluginPermission};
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
pub enum McpError {
    #[error("Invalid MCP server configuration: {0}")]
    InvalidConfig(String),
    #[error("MCP server not found: {0}")]
    ServerNotFound(String),
    #[error("MCP transport error: {0}")]
    Transport(String),
    #[error("MCP server timeout after {0} ms.")]
    Timeout(u64),
    #[error("Tool schema validation failed: {0}")]
    InvalidSchema(String),
    #[error("Tool argument validation failed: {0}")]
    InvalidArguments(String),
    #[error("Tool not found or disabled: {0}")]
    ToolUnavailable(String),
    #[error("Plugin permission denied: {0}")]
    PermissionDenied(String),
    #[error("Sensitive tool requires explicit user approval: {0}")]
    ApprovalRequired(String),
    #[error("Plugin manifest error: {0}")]
    InvalidManifest(String),
    #[error("Plugin not found: {0}")]
    PluginNotFound(String),
    #[error("Security policy blocked operation: {0}")]
    SecurityBlocked(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum McpConnectionState {
    #[default]
    Disconnected,
    Connecting,
    Connected,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct McpToolInfo {
    /// Namespaced ID (`server:<id>:<tool>` or `plugin:<id>:<tool>`).
    pub id: String,
    pub source_kind: String,
    pub source_id: String,
    pub source_name: String,
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
    pub enabled: bool,
    pub sensitive: bool,
    pub sensitivity_reason: Option<String>,
    pub required_permissions: Vec<PluginPermission>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerRuntimeStatus {
    pub config: McpServerConfig,
    pub state: McpConnectionState,
    pub has_auth_token: bool,
    pub auth_token_hint: Option<String>,
    pub tool_count: usize,
    pub restart_count: u8,
    pub last_error: Option<String>,
    pub last_connected_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginToolDecl {
    pub name: String,
    pub description: String,
    pub input_schema: serde_json::Value,
    #[serde(default)]
    pub sensitive: bool,
}

/// Declarative external plugin manifest (`aura-plugin.json`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub author: String,
    #[serde(default)]
    pub category: PluginCategory,
    #[serde(default)]
    pub permissions: Vec<PluginPermission>,
    pub entry_command: String,
    #[serde(default)]
    pub entry_args: Vec<String>,
    #[serde(default)]
    pub tools: Vec<PluginToolDecl>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PluginRuntimeEntry {
    pub manifest: PluginManifest,
    pub enabled: bool,
    pub granted_permissions: Vec<PluginPermission>,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolExecutionLogEntry {
    pub id: String,
    pub tool_id: String,
    pub tool_name: String,
    pub source_id: String,
    pub status: String,
    pub duration_ms: u64,
    pub summary: String,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolApprovalPrompt {
    pub id: String,
    pub tool_id: String,
    pub tool_name: String,
    pub source_name: String,
    pub reason: String,
    pub arguments_preview: String,
    pub requested_at_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpEcosystemSnapshot {
    pub servers: Vec<McpServerRuntimeStatus>,
    pub tools: Vec<McpToolInfo>,
    pub plugins: Vec<PluginRuntimeEntry>,
    pub pending_approvals: Vec<ToolApprovalPrompt>,
    pub logs: Vec<ToolExecutionLogEntry>,
    pub require_approval_for_sensitive: bool,
}
