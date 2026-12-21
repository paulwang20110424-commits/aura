use crate::security::scrub_child_env;
use crate::types::McpError;
use aura_core::{McpAuthKind, McpServerConfig, ProviderKind};
use aura_providers::security::{
    build_safe_http_client, redact_secrets, validate_and_resolve_endpoint,
};
use serde_json::{json, Value};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::Mutex;

/// Isolated local `stdio` JSON-RPC 2.0 MCP client.
pub struct StdioMcpClient {
    child: Mutex<Child>,
    stdin: Mutex<ChildStdin>,
    stdout: Mutex<Lines<BufReader<ChildStdout>>>,
    next_id: Mutex<u64>,
    timeout: Duration,
}

impl StdioMcpClient {
    pub async fn spawn(config: &McpServerConfig) -> Result<Self, McpError> {
        let cmd_path = config
            .command
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| McpError::InvalidConfig("Missing stdio command.".into()))?;

        let mut cmd = Command::new(cmd_path);
        cmd.args(&config.args)
            .env_clear()
            .envs(scrub_child_env(&config.env_allowlist))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if let Some(ref wd) = config.working_dir {
            if !wd.trim().is_empty() {
                cmd.current_dir(wd.trim());
            }
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| McpError::Transport(format!("Failed to spawn '{cmd_path}': {e}")))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| McpError::Transport("Child stdin unavailable.".into()))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| McpError::Transport("Child stdout unavailable.".into()))?;

        let client = Self {
            child: Mutex::new(child),
            stdin: Mutex::new(stdin),
            stdout: Mutex::new(BufReader::new(stdout).lines()),
            next_id: Mutex::new(1),
            timeout: Duration::from_millis(config.timeout_ms.clamp(1_000, 120_000)),
        };

        // MCP initialization handshake
        let _ = client
            .rpc(
                "initialize",
                json!({
                    "protocolVersion": "2024-11-05",
                    "clientInfo": { "name": "AURA-Desktop", "version": env!("CARGO_PKG_VERSION") },
                    "capabilities": {}
                }),
            )
            .await?;
        let _ = client.notify("notifications/initialized", json!({})).await;
        Ok(client)
    }

    async fn notify(&self, method: &str, params: Value) -> Result<(), McpError> {
        let msg = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        let mut line = serde_json::to_string(&msg).map_err(|e| McpError::Transport(e.to_string()))?;
        line.push('\n');
        let mut stdin = self.stdin.lock().await;
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|e| McpError::Transport(e.to_string()))?;
        stdin
            .flush()
            .await
            .map_err(|e| McpError::Transport(e.to_string()))
    }

    async fn rpc(&self, method: &str, params: Value) -> Result<Value, McpError> {
        let id = {
            let mut n = self.next_id.lock().await;
            let cur = *n;
            *n += 1;
            cur
        };
        let req = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        let mut line = serde_json::to_string(&req).map_err(|e| McpError::Transport(e.to_string()))?;
        line.push('\n');

        {
            let mut stdin = self.stdin.lock().await;
            stdin
                .write_all(line.as_bytes())
                .await
                .map_err(|e| McpError::Transport(e.to_string()))?;
            stdin
                .flush()
                .await
                .map_err(|e| McpError::Transport(e.to_string()))?;
        }

        let resp_line = tokio::time::timeout(self.timeout, async {
            let mut lines = self.stdout.lock().await;
            loop {
                match lines.next_line().await {
                    Ok(Some(l)) => {
                        if let Ok(val) = serde_json::from_str::<Value>(&l) {
                            if val.get("id").and_then(Value::as_u64) == Some(id) {
                                return Ok(val);
                            }
                        }
                    }
                    Ok(None) => {
                        return Err(McpError::Transport("MCP server closed stdout unexpectedly.".into()));
                    }
                    Err(e) => return Err(McpError::Transport(e.to_string())),
                }
            }
        })
        .await
        .map_err(|_| McpError::Timeout(self.timeout.as_millis() as u64))??;

        if let Some(err) = resp_line.get("error") {
            let msg = err
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("MCP JSON-RPC error");
            return Err(McpError::Transport(msg.to_string()));
        }
        Ok(resp_line.get("result").cloned().unwrap_or(Value::Null))
    }

    pub async fn list_tools(&self) -> Result<Vec<Value>, McpError> {
        let res = self.rpc("tools/list", json!({})).await?;
        Ok(res
            .get("tools")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default())
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Result<Value, McpError> {
        self.rpc("tools/call", json!({ "name": name, "arguments": args }))
            .await
    }

    pub async fn shutdown(&self) {
        let mut child = self.child.lock().await;
        let _ = child.kill().await;
    }
}

/// SSRF-hardened Streamable HTTP / SSE JSON-RPC 2.0 MCP client.
pub struct HttpMcpClient {
    url: String,
    http: reqwest::Client,
    auth_kind: McpAuthKind,
    auth_header_name: Option<String>,
    token: Option<String>,
}

impl HttpMcpClient {
    pub async fn connect(
        config: &McpServerConfig,
        token: Option<String>,
    ) -> Result<Self, McpError> {
        let raw_url = config
            .url
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| McpError::InvalidConfig("Missing remote MCP server URL.".into()))?;

        validate_and_resolve_endpoint(
            raw_url,
            ProviderKind::CustomHttp,
            config.allow_private_lan,
        )
        .await
        .map_err(|e| McpError::SecurityBlocked(e.to_string()))?;

        let http = build_safe_http_client(config.timeout_ms)
            .map_err(|e| McpError::Transport(e.to_string()))?;

        let client = Self {
            url: raw_url.to_string(),
            http,
            auth_kind: config.auth_kind,
            auth_header_name: config.auth_header_name.clone(),
            token,
        };

        let _ = client
            .rpc(
                "initialize",
                json!({
                    "protocolVersion": "2024-11-05",
                    "clientInfo": { "name": "AURA-Desktop", "version": env!("CARGO_PKG_VERSION") },
                    "capabilities": {}
                }),
            )
            .await?;

        Ok(client)
    }

    async fn rpc(&self, method: &str, params: Value) -> Result<Value, McpError> {
        let mut req = self.http.post(&self.url).json(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": method,
            "params": params,
        }));

        if let Some(ref secret) = self.token {
            match self.auth_kind {
                McpAuthKind::BearerToken | McpAuthKind::OAuth2Token => {
                    req = req.bearer_auth(secret);
                }
                McpAuthKind::ApiKeyHeader => {
                    if let Some(ref hdr) = self.auth_header_name {
                        req = req.header(hdr.as_str(), secret.as_str());
                    }
                }
                McpAuthKind::None => {}
            }
        }

        let secrets_slice: Vec<&str> = self
            .token
            .as_deref()
            .map(|s| vec![s])
            .unwrap_or_default();

        let resp = req
            .send()
            .await
            .map_err(|e| McpError::Transport(redact_secrets(&e.to_string(), &secrets_slice)))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(McpError::Transport(format!(
                "MCP HTTP error {status}: {}",
                redact_secrets(&body, &secrets_slice)
            )));
        }

        let parsed: Value = resp
            .json()
            .await
            .map_err(|e| McpError::Transport(redact_secrets(&e.to_string(), &secrets_slice)))?;

        if let Some(err) = parsed.get("error") {
            let msg = err
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("Remote MCP error");
            return Err(McpError::Transport(redact_secrets(msg, &secrets_slice)));
        }
        Ok(parsed.get("result").cloned().unwrap_or(Value::Null))
    }

    pub async fn list_tools(&self) -> Result<Vec<Value>, McpError> {
        let res = self.rpc("tools/list", json!({})).await?;
        Ok(res
            .get("tools")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default())
    }

    pub async fn call_tool(&self, name: &str, args: Value) -> Result<Value, McpError> {
        self.rpc("tools/call", json!({ "name": name, "arguments": args }))
            .await
    }
}
