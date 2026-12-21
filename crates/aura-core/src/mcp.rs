use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const DEFAULT_MCP_TIMEOUT_MS: u64 = 30_000;
pub const MIN_MCP_TIMEOUT_MS: u64 = 1_000;
pub const MAX_MCP_TIMEOUT_MS: u64 = 120_000;
pub const DEFAULT_MAX_RESTART_ATTEMPTS: u8 = 3;

const FORBIDDEN_CMD_CHARS: &[char] = &[';', '|', '&', '`', '$', '\n', '\r'];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum McpTransportKind {
    #[default]
    Stdio,
    StreamableHttp,
    Sse,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum McpAuthKind {
    #[default]
    None,
    BearerToken,
    ApiKeyHeader,
    OAuth2Token,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PluginCategory {
    #[default]
    Productivity,
    Browser,
    DeveloperTools,
    FileManagement,
    Calendar,
    Communication,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PluginPermission {
    ReadFiles,
    WriteFiles,
    NetworkOutbound,
    RunSubprocess,
    CalendarRead,
    CalendarWrite,
    SendMessages,
    BrowserControl,
    Notifications,
}

impl PluginPermission {
    pub const fn is_sensitive(self) -> bool {
        matches!(
            self,
            Self::WriteFiles
                | Self::RunSubprocess
                | Self::CalendarWrite
                | Self::SendMessages
                | Self::BrowserControl
        )
    }
}

fn default_true() -> bool {
    true
}

fn default_timeout_ms() -> u64 {
    DEFAULT_MCP_TIMEOUT_MS
}

fn default_max_restarts() -> u8 {
    DEFAULT_MAX_RESTART_ATTEMPTS
}

/// Configuration for a single local (`stdio`) or remote (`streamable_http` / `sse`)
/// MCP server. Authentication secrets are NEVER stored here — they live in the
/// native OS Keychain via `CredentialStore`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpServerConfig {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub transport: McpTransportKind,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub command: Option<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub working_dir: Option<String>,
    #[serde(default)]
    pub env_allowlist: Vec<String>,
    #[serde(default)]
    pub auth_kind: McpAuthKind,
    #[serde(default)]
    pub auth_header_name: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
    #[serde(default)]
    pub allow_private_lan: bool,
    #[serde(default)]
    pub disabled_tools: Vec<String>,
}

impl McpServerConfig {
    pub fn validate(&self) -> Result<(), String> {
        if self.id.trim().is_empty() {
            return Err("MCP server ID cannot be empty.".to_string());
        }
        if self.name.trim().is_empty() {
            return Err("MCP server display name cannot be empty.".to_string());
        }
        if !(MIN_MCP_TIMEOUT_MS..=MAX_MCP_TIMEOUT_MS).contains(&self.timeout_ms) {
            return Err(format!(
                "MCP server '{}' timeout_ms must be between {MIN_MCP_TIMEOUT_MS} and {MAX_MCP_TIMEOUT_MS}.",
                self.name
            ));
        }
        match self.transport {
            McpTransportKind::Stdio => {
                let cmd = self.command.as_deref().unwrap_or("").trim();
                if cmd.is_empty() {
                    return Err(format!(
                        "Stdio MCP server '{}' requires a non-empty command executable.",
                        self.name
                    ));
                }
                if cmd.chars().any(|c| FORBIDDEN_CMD_CHARS.contains(&c)) {
                    return Err(format!(
                        "MCP server '{}' command contains disallowed shell metacharacters.",
                        self.name
                    ));
                }
            }
            McpTransportKind::StreamableHttp | McpTransportKind::Sse => {
                let url = self.url.as_deref().unwrap_or("").trim();
                if url.is_empty() {
                    return Err(format!(
                        "Remote MCP server '{}' requires a server URL.",
                        self.name
                    ));
                }
                let lower = url.to_ascii_lowercase();
                if !lower.starts_with("https://") && !lower.starts_with("http://") {
                    return Err(format!(
                        "MCP server '{}' URL must use https:// (or http:// for loopback / opted-in private LAN).",
                        self.name
                    ));
                }
            }
        }
        if self.auth_kind == McpAuthKind::ApiKeyHeader {
            let hdr = self.auth_header_name.as_deref().unwrap_or("").trim();
            if hdr.is_empty() || hdr.contains('\n') || hdr.contains('\r') {
                return Err(format!(
                    "MCP server '{}' requires a valid auth_header_name when using api_key_header auth.",
                    self.name
                ));
            }
        }
        Ok(())
    }
}

/// Persistent preferences for MCP servers and third-party plugins (Phase 9).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct McpPluginPreferences {
    #[serde(default)]
    pub servers: Vec<McpServerConfig>,
    #[serde(default = "default_true")]
    pub require_approval_for_sensitive: bool,
    #[serde(default = "default_timeout_ms")]
    pub max_execution_timeout_ms: u64,
    #[serde(default = "default_true")]
    pub auto_restart_crashed: bool,
    #[serde(default = "default_max_restarts")]
    pub max_restart_attempts: u8,
    #[serde(default)]
    pub disabled_plugin_ids: Vec<String>,
    #[serde(default)]
    pub granted_plugin_permissions: HashMap<String, Vec<PluginPermission>>,
}

impl Default for McpPluginPreferences {
    fn default() -> Self {
        Self {
            servers: Vec::new(),
            require_approval_for_sensitive: true,
            max_execution_timeout_ms: DEFAULT_MCP_TIMEOUT_MS,
            auto_restart_crashed: true,
            max_restart_attempts: DEFAULT_MAX_RESTART_ATTEMPTS,
            disabled_plugin_ids: Vec::new(),
            granted_plugin_permissions: HashMap::new(),
        }
    }
}

impl McpPluginPreferences {
    pub fn validate(&self) -> Result<(), String> {
        if !(MIN_MCP_TIMEOUT_MS..=MAX_MCP_TIMEOUT_MS).contains(&self.max_execution_timeout_ms) {
            return Err(format!(
                "mcp.max_execution_timeout_ms must be between {MIN_MCP_TIMEOUT_MS} and {MAX_MCP_TIMEOUT_MS}."
            ));
        }
        if self.max_restart_attempts > 10 {
            return Err("mcp.max_restart_attempts must be between 0 and 10.".to_string());
        }
        for srv in &self.servers {
            srv.validate()?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_mcp_preferences_are_valid() {
        let prefs = McpPluginPreferences::default();
        assert!(prefs.validate().is_ok());
        assert!(prefs.require_approval_for_sensitive);
        assert!(prefs.servers.is_empty());
    }

    #[test]
    fn rejects_shell_metacharacters_and_missing_fields() {
        let bad_stdio = McpServerConfig {
            id: "s1".into(),
            name: "Bad".into(),
            transport: McpTransportKind::Stdio,
            url: None,
            command: Some("node; rm -rf /".into()),
            args: vec![],
            working_dir: None,
            env_allowlist: vec![],
            auth_kind: McpAuthKind::None,
            auth_header_name: None,
            enabled: true,
            timeout_ms: 10_000,
            allow_private_lan: false,
            disabled_tools: vec![],
        };
        assert!(bad_stdio.validate().is_err());

        let bad_http = McpServerConfig {
            id: "s2".into(),
            name: "Remote".into(),
            transport: McpTransportKind::StreamableHttp,
            url: Some("file:///etc/passwd".into()),
            command: None,
            args: vec![],
            working_dir: None,
            env_allowlist: vec![],
            auth_kind: McpAuthKind::None,
            auth_header_name: None,
            enabled: true,
            timeout_ms: 10_000,
            allow_private_lan: false,
            disabled_tools: vec![],
        };
        assert!(bad_http.validate().is_err());
    }
}
