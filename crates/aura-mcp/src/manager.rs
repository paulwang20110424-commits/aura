use crate::plugins::PluginRegistry;
use crate::security::{classify_tool_sensitivity, validate_tool_arguments, validate_tool_schema};
use crate::transport::{HttpMcpClient, StdioMcpClient};
use crate::types::{
    now_unix_ms, McpConnectionState, McpEcosystemSnapshot, McpError, McpServerRuntimeStatus,
    McpToolInfo, PluginManifest, PluginRuntimeEntry, ToolApprovalPrompt, ToolExecutionLogEntry,
};
use aura_core::{McpPluginPreferences, McpServerConfig, McpTransportKind, PluginPermission};
use aura_providers::CredentialStore;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Instant;

pub type McpEventCallback = Arc<dyn Fn(&McpEcosystemSnapshot) + Send + Sync>;

enum ActiveClient {
    Stdio(Arc<StdioMcpClient>),
    Http(Arc<HttpMcpClient>),
}

struct ServerEntry {
    state: McpConnectionState,
    restart_count: u8,
    last_error: Option<String>,
    last_connected_ms: Option<u64>,
    client: Option<ActiveClient>,
    tools: Vec<McpToolInfo>,
}

struct ManagerInner {
    prefs: McpPluginPreferences,
    servers: HashMap<String, ServerEntry>,
    plugins: PluginRegistry,
    pending_approvals: HashMap<String, (ToolApprovalPrompt, Value)>,
    logs: Vec<ToolExecutionLogEntry>,
}

/// Central manager for AURA's MCP client runtime and third-party plugin ecosystem.
pub struct McpEcosystemManager {
    credentials: Arc<dyn CredentialStore>,
    inner: Arc<Mutex<ManagerInner>>,
}

impl McpEcosystemManager {
    pub fn new(
        credentials: Arc<dyn CredentialStore>,
        plugins_dir: &Path,
        prefs: &McpPluginPreferences,
    ) -> Self {
        let mut plugins = PluginRegistry::new();
        let _ = plugins.discover_from_dir(plugins_dir);
        Self {
            credentials,
            inner: Arc::new(Mutex::new(ManagerInner {
                prefs: prefs.clone(),
                servers: HashMap::new(),
                plugins,
                pending_approvals: HashMap::new(),
                logs: Vec::new(),
            })),
        }
    }

    pub fn update_preferences(&self, prefs: McpPluginPreferences, on_update: &McpEventCallback) {
        self.inner.lock().expect("mcp mutex").prefs = prefs;
        on_update(&self.snapshot());
    }

    pub fn snapshot(&self) -> McpEcosystemSnapshot {
        let inner = self.inner.lock().expect("mcp mutex");
        let servers = inner
            .prefs
            .servers
            .iter()
            .map(|cfg| {
                let st = inner.servers.get(&cfg.id);
                let cred_key = format!("mcp:{}", cfg.id);
                McpServerRuntimeStatus {
                    config: cfg.clone(),
                    state: st.map(|s| s.state).unwrap_or(McpConnectionState::Disconnected),
                    has_auth_token: self.credentials.has_api_key(&cred_key),
                    auth_token_hint: self.credentials.api_key_hint(&cred_key),
                    tool_count: st.map(|s| s.tools.len()).unwrap_or(0),
                    restart_count: st.map(|s| s.restart_count).unwrap_or(0),
                    last_error: st.and_then(|s| s.last_error.clone()),
                    last_connected_ms: st.and_then(|s| s.last_connected_ms),
                }
            })
            .collect();

        let mut tools = Vec::new();
        for cfg in &inner.prefs.servers {
            if let Some(st) = inner.servers.get(&cfg.id) {
                for mut t in st.tools.clone() {
                    t.enabled = cfg.enabled && !cfg.disabled_tools.contains(&t.name);
                    tools.push(t);
                }
            }
        }

        let mut plugins = Vec::new();
        for manifest in inner.plugins.list() {
            let enabled = !inner.prefs.disabled_plugin_ids.contains(&manifest.id);
            let granted = inner
                .prefs
                .granted_plugin_permissions
                .get(&manifest.id)
                .cloned()
                .unwrap_or_default();
            for decl in &manifest.tools {
                let (sensitive, reason) =
                    classify_tool_sensitivity(&decl.name, &decl.description, &manifest.permissions);
                tools.push(McpToolInfo {
                    id: format!("plugin:{}:{}", manifest.id, decl.name),
                    source_kind: "plugin".to_string(),
                    source_id: manifest.id.clone(),
                    source_name: manifest.name.clone(),
                    name: decl.name.clone(),
                    description: decl.description.clone(),
                    input_schema: decl.input_schema.clone(),
                    enabled,
                    sensitive: decl.sensitive || sensitive,
                    sensitivity_reason: if decl.sensitive {
                        reason.or_else(|| Some("Declared sensitive by plugin manifest.".into()))
                    } else {
                        reason
                    },
                    required_permissions: manifest.permissions.clone(),
                });
            }
            plugins.push(PluginRuntimeEntry {
                manifest,
                enabled,
                granted_permissions: granted,
                last_error: None,
            });
        }

        McpEcosystemSnapshot {
            servers,
            tools,
            plugins,
            pending_approvals: inner
                .pending_approvals
                .values()
                .map(|(p, _)| p.clone())
                .collect(),
            logs: inner.logs.iter().rev().take(80).cloned().collect(),
            require_approval_for_sensitive: inner.prefs.require_approval_for_sensitive,
        }
    }

    pub fn upsert_server(
        &self,
        config: McpServerConfig,
        auth_token: Option<String>,
        on_update: &McpEventCallback,
    ) -> Result<McpEcosystemSnapshot, McpError> {
        config.validate().map_err(McpError::InvalidConfig)?;
        if let Some(tok) = auth_token.filter(|s| !s.trim().is_empty()) {
            self.credentials
                .set_api_key(&format!("mcp:{}", config.id), tok.trim())
                .map_err(|e| McpError::InvalidConfig(e.to_string()))?;
        }
        {
            let mut inner = self.inner.lock().expect("mcp mutex");
            if let Some(pos) = inner.prefs.servers.iter().position(|s| s.id == config.id) {
                inner.prefs.servers[pos] = config;
            } else {
                inner.prefs.servers.push(config);
            }
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub async fn delete_server(
        &self,
        server_id: &str,
        on_update: &McpEventCallback,
    ) -> Result<McpEcosystemSnapshot, McpError> {
        self.disconnect_server(server_id, on_update).await;
        let _ = self.credentials.delete_api_key(&format!("mcp:{server_id}"));
        {
            let mut inner = self.inner.lock().expect("mcp mutex");
            inner.prefs.servers.retain(|s| s.id != server_id);
            inner.servers.remove(server_id);
        }
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub async fn connect_server(
        &self,
        server_id: &str,
        on_update: &McpEventCallback,
    ) -> Result<McpEcosystemSnapshot, McpError> {
        let cfg = {
            let mut inner = self.inner.lock().expect("mcp mutex");
            let c = inner
                .prefs
                .servers
                .iter()
                .find(|s| s.id == server_id)
                .cloned()
                .ok_or_else(|| McpError::ServerNotFound(server_id.to_string()))?;
            inner.servers.insert(
                server_id.to_string(),
                ServerEntry {
                    state: McpConnectionState::Connecting,
                    restart_count: 0,
                    last_error: None,
                    last_connected_ms: None,
                    client: None,
                    tools: Vec::new(),
                },
            );
            c
        };
        on_update(&self.snapshot());

        let token = self
            .credentials
            .get_api_key(&format!("mcp:{server_id}"))
            .ok()
            .flatten();

        let connect_res: Result<(ActiveClient, Vec<Value>), McpError> = match cfg.transport {
            McpTransportKind::Stdio => match StdioMcpClient::spawn(&cfg).await {
                Ok(c) => {
                    let tools = c.list_tools().await?;
                    Ok((ActiveClient::Stdio(Arc::new(c)), tools))
                }
                Err(e) => Err(e),
            },
            McpTransportKind::StreamableHttp | McpTransportKind::Sse => {
                match HttpMcpClient::connect(&cfg, token).await {
                    Ok(c) => {
                        let tools = c.list_tools().await?;
                        Ok((ActiveClient::Http(Arc::new(c)), tools))
                    }
                    Err(e) => Err(e),
                }
            }
        };

        match connect_res {
            Ok((client, raw_tools)) => {
                let mut validated_tools = Vec::new();
                for raw in raw_tools {
                    let Some(name) = raw.get("name").and_then(Value::as_str) else {
                        continue;
                    };
                    let description = raw
                        .get("description")
                        .and_then(Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let schema = raw
                        .get("inputSchema")
                        .cloned()
                        .unwrap_or_else(|| json!({ "type": "object", "properties": {} }));
                    if validate_tool_schema(&schema).is_err() {
                        continue;
                    }
                    let (sensitive, reason) = classify_tool_sensitivity(name, &description, &[]);
                    validated_tools.push(McpToolInfo {
                        id: format!("server:{server_id}:{name}"),
                        source_kind: "mcp_server".to_string(),
                        source_id: server_id.to_string(),
                        source_name: cfg.name.clone(),
                        name: name.to_string(),
                        description,
                        input_schema: schema,
                        enabled: !cfg.disabled_tools.contains(&name.to_string()),
                        sensitive,
                        sensitivity_reason: reason,
                        required_permissions: Vec::new(),
                    });
                }

                let mut inner = self.inner.lock().expect("mcp mutex");
                let count = validated_tools.len();
                inner.servers.insert(
                    server_id.to_string(),
                    ServerEntry {
                        state: McpConnectionState::Connected,
                        restart_count: 0,
                        last_error: None,
                        last_connected_ms: Some(now_unix_ms()),
                        client: Some(client),
                        tools: validated_tools,
                    },
                );
                push_log(
                    &mut inner,
                    server_id,
                    "connect",
                    server_id,
                    "ok",
                    0,
                    format!("Connected and discovered {count} validated tool(s)."),
                );
                drop(inner);
                let snap = self.snapshot();
                on_update(&snap);
                Ok(snap)
            }
            Err(err) => {
                let msg = err.to_string();
                let mut inner = self.inner.lock().expect("mcp mutex");
                if let Some(st) = inner.servers.get_mut(server_id) {
                    st.state = McpConnectionState::Error;
                    st.last_error = Some(msg.clone());
                }
                push_log(&mut inner, server_id, "connect", server_id, "error", 0, msg);
                drop(inner);
                on_update(&self.snapshot());
                Err(err)
            }
        }
    }

    pub async fn disconnect_server(&self, server_id: &str, on_update: &McpEventCallback) {
        let active = {
            let mut inner = self.inner.lock().expect("mcp mutex");
            if let Some(st) = inner.servers.get_mut(server_id) {
                st.state = McpConnectionState::Disconnected;
                st.tools.clear();
                st.client.take()
            } else {
                None
            }
        };
        if let Some(ActiveClient::Stdio(c)) = active {
            c.shutdown().await;
        }
        on_update(&self.snapshot());
    }

    pub fn set_tool_enabled(
        &self,
        server_id: &str,
        tool_name: &str,
        enabled: bool,
        on_update: &McpEventCallback,
    ) -> Result<McpEcosystemSnapshot, McpError> {
        let mut inner = self.inner.lock().expect("mcp mutex");
        let cfg = inner
            .prefs
            .servers
            .iter_mut()
            .find(|s| s.id == server_id)
            .ok_or_else(|| McpError::ServerNotFound(server_id.to_string()))?;
        if enabled {
            cfg.disabled_tools.retain(|t| t != tool_name);
        } else if !cfg.disabled_tools.iter().any(|t| t == tool_name) {
            cfg.disabled_tools.push(tool_name.to_string());
        }
        drop(inner);
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn install_plugin_manifest(
        &self,
        manifest: PluginManifest,
        on_update: &McpEventCallback,
    ) -> Result<McpEcosystemSnapshot, McpError> {
        let mut inner = self.inner.lock().expect("mcp mutex");
        let installed = inner.plugins.install_manifest(manifest)?;
        push_log(
            &mut inner,
            &installed.id,
            "install_plugin",
            &installed.id,
            "ok",
            0,
            format!("Registered plugin '{}' v{}.", installed.name, installed.version),
        );
        drop(inner);
        let snap = self.snapshot();
        on_update(&snap);
        Ok(snap)
    }

    pub fn set_plugin_enabled(
        &self,
        plugin_id: &str,
        enabled: bool,
        on_update: &McpEventCallback,
    ) -> McpEcosystemSnapshot {
        let mut inner = self.inner.lock().expect("mcp mutex");
        if enabled {
            inner.prefs.disabled_plugin_ids.retain(|id| id != plugin_id);
        } else if !inner.prefs.disabled_plugin_ids.iter().any(|id| id == plugin_id) {
            inner.prefs.disabled_plugin_ids.push(plugin_id.to_string());
        }
        drop(inner);
        let snap = self.snapshot();
        on_update(&snap);
        snap
    }

    pub fn update_plugin_permissions(
        &self,
        plugin_id: &str,
        permissions: Vec<PluginPermission>,
        on_update: &McpEventCallback,
    ) -> McpEcosystemSnapshot {
        let mut inner = self.inner.lock().expect("mcp mutex");
        inner
            .prefs
            .granted_plugin_permissions
            .insert(plugin_id.to_string(), permissions);
        drop(inner);
        let snap = self.snapshot();
        on_update(&snap);
        snap
    }

    pub async fn invoke_tool(
        &self,
        tool_id: &str,
        args: Value,
        approved_once: bool,
        on_update: &McpEventCallback,
    ) -> Result<Value, McpError> {
        let start = Instant::now();
        let snap = self.snapshot();
        let tool = snap
            .tools
            .iter()
            .find(|t| t.id == tool_id)
            .cloned()
            .ok_or_else(|| McpError::ToolUnavailable(tool_id.to_string()))?;

        if !tool.enabled {
            return Err(McpError::ToolUnavailable(format!("Tool '{}' is disabled.", tool.name)));
        }

        validate_tool_arguments(&tool.input_schema, &args)?;

        // Check plugin permissions
        if tool.source_kind == "plugin" {
            let inner = self.inner.lock().expect("mcp mutex");
            let granted = inner
                .prefs
                .granted_plugin_permissions
                .get(&tool.source_id)
                .cloned()
                .unwrap_or_default();
            for req in &tool.required_permissions {
                if !granted.contains(req) {
                    return Err(McpError::PermissionDenied(format!(
                        "Plugin '{}' lacks granted permission '{req:?}'.",
                        tool.source_name
                    )));
                }
            }
        }

        // Require explicit approval for sensitive tools
        if tool.sensitive && snap.require_approval_for_sensitive && !approved_once {
            let prompt_id = format!("tapr-{}", now_unix_ms());
            let preview: String = args.to_string().chars().take(240).collect();
            let prompt = ToolApprovalPrompt {
                id: prompt_id.clone(),
                tool_id: tool.id.clone(),
                tool_name: tool.name.clone(),
                source_name: tool.source_name.clone(),
                reason: tool
                    .sensitivity_reason
                    .clone()
                    .unwrap_or_else(|| "Sensitive operation requires approval.".into()),
                arguments_preview: preview,
                requested_at_ms: now_unix_ms(),
            };
            {
                let mut inner = self.inner.lock().expect("mcp mutex");
                inner.pending_approvals.insert(prompt_id, (prompt, args));
                push_log(
                    &mut inner,
                    &tool.id,
                    &tool.name,
                    &tool.source_id,
                    "blocked",
                    start.elapsed().as_millis() as u64,
                    "Awaiting explicit user approval for sensitive tool.",
                );
            }
            on_update(&self.snapshot());
            return Err(McpError::ApprovalRequired(tool.name));
        }

        // Dispatch to connected MCP server client
        let client_opt = {
            let inner = self.inner.lock().expect("mcp mutex");
            inner
                .servers
                .get(&tool.source_id)
                .and_then(|s| s.client.as_ref())
                .map(|c| match c {
                    ActiveClient::Stdio(s) => ActiveClient::Stdio(Arc::clone(s)),
                    ActiveClient::Http(h) => ActiveClient::Http(Arc::clone(h)),
                })
        };

        let Some(client) = client_opt else {
            return Err(McpError::Transport(format!(
                "No active transport connected for '{}'.",
                tool.source_name
            )));
        };

        let result = match client {
            ActiveClient::Stdio(s) => s.call_tool(&tool.name, args).await,
            ActiveClient::Http(h) => h.call_tool(&tool.name, args).await,
        };

        let elapsed = start.elapsed().as_millis() as u64;
        {
            let mut inner = self.inner.lock().expect("mcp mutex");
            match &result {
                Ok(_) => push_log(&mut inner, &tool.id, &tool.name, &tool.source_id, "ok", elapsed, "Executed successfully."),
                Err(e) => push_log(&mut inner, &tool.id, &tool.name, &tool.source_id, "error", elapsed, e.to_string()),
            }
        }
        on_update(&self.snapshot());
        result
    }

    pub async fn respond_approval(
        &self,
        approval_id: &str,
        approve: bool,
        on_update: &McpEventCallback,
    ) -> Result<Option<Value>, McpError> {
        let entry = self
            .inner
            .lock()
            .expect("mcp mutex")
            .pending_approvals
            .remove(approval_id)
            .ok_or_else(|| McpError::InvalidConfig("Approval prompt not found.".into()))?;

        if !approve {
            {
                let mut inner = self.inner.lock().expect("mcp mutex");
                push_log(
                    &mut inner,
                    &entry.0.tool_id,
                    &entry.0.tool_name,
                    &entry.0.source_name,
                    "denied",
                    0,
                    "User denied sensitive tool call.",
                );
            }
            on_update(&self.snapshot());
            return Ok(None);
        }

        let res = self.invoke_tool(&entry.0.tool_id, entry.1, true, on_update).await?;
        Ok(Some(res))
    }

    pub fn shutdown_all_blocking(&self) {
        let clients: Vec<Arc<StdioMcpClient>> = {
            let mut inner = self.inner.lock().expect("mcp mutex");
            let mut out = Vec::new();
            for st in inner.servers.values_mut() {
                st.state = McpConnectionState::Disconnected;
                if let Some(ActiveClient::Stdio(c)) = st.client.take() {
                    out.push(c);
                }
            }
            out
        };
        if !clients.is_empty() {
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                for c in clients {
                    handle.spawn(async move { c.shutdown().await });
                }
            }
        }
    }
}

fn push_log(
    inner: &mut ManagerInner,
    tool_id: &str,
    tool_name: &str,
    source_id: &str,
    status: &str,
    duration_ms: u64,
    summary: impl Into<String>,
) {
    let idx = inner.logs.len();
    inner.logs.push(ToolExecutionLogEntry {
        id: format!("tlog-{}-{idx}", now_unix_ms()),
        tool_id: tool_id.to_string(),
        tool_name: tool_name.to_string(),
        source_id: source_id.to_string(),
        status: status.to_string(),
        duration_ms,
        summary: summary.into(),
        timestamp_ms: now_unix_ms(),
    });
    if inner.logs.len() > 200 {
        inner.logs.remove(0);
    }
}
