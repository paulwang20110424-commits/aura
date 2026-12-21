//! `aura-mcp` — Extensible MCP Client & Third-Party Plugin Ecosystem (Phase 9).
//!
//! Architecture:
//! - `types`: Connection states, discovered tool descriptors, plugin manifests,
//!   approval prompts, execution logs, and ecosystem snapshot.
//! - `security`: Strict JSON schema & argument validation, sensitive tool
//!   classification, and minimal subprocess environment scrubbing.
//! - `transport`: Isolated `stdio` JSON-RPC 2.0 client (`env_clear` + timeout +
//!   clean shutdown) and SSRF-hardened `StreamableHttp` / `SSE` client with OS
//!   Keychain auth headers.
//! - `plugins`: `PluginRegistry` discovering & validating external
//!   `aura-plugin.json` manifests without modifying AURA core.
//! - `manager`: `McpEcosystemManager` coordinating servers, tools, plugins,
//!   permission grants, sensitive approvals, and audit logging.

pub mod manager;
pub mod plugins;
pub mod security;
pub mod transport;
pub mod types;

pub use manager::{McpEventCallback, McpEcosystemManager};
pub use plugins::PluginRegistry;
pub use security::{
    classify_tool_sensitivity, scrub_child_env, validate_tool_arguments, validate_tool_schema,
};
pub use transport::{HttpMcpClient, StdioMcpClient};
pub use types::{
    now_unix_ms, McpConnectionState, McpEcosystemSnapshot, McpError, McpServerRuntimeStatus,
    McpToolInfo, PluginManifest, PluginRuntimeEntry, PluginToolDecl, ToolApprovalPrompt,
    ToolExecutionLogEntry,
};
