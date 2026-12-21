use crate::types::{AutomationError, DesktopAction};
use aura_providers::security::validate_ip_address;
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::path::PathBuf;
use std::process::Stdio;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio_util::sync::CancellationToken;
use url::{Host, Url};

const BLOCKED_HOSTS: &[&str] = &[
    "metadata.google.internal",
    "metadata.goog",
    "metadata.azure.com",
    "metadata.internal",
    "instance-data",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserWorkerResult {
    pub ok: bool,
    pub action: String,
    pub url: Option<String>,
    pub title: Option<String>,
    pub extracted_text: Option<String>,
    pub screenshot_base64: Option<String>,
    pub error: Option<String>,
    pub install_hint: Option<String>,
}

/// Validates browser automation URLs against SSRF rules: only http/https,
/// no embedded credentials, no cloud metadata or private/loopback hosts.
pub fn validate_browser_url(raw: &str) -> Result<Url, AutomationError> {
    let url = Url::parse(raw.trim())
        .map_err(|e| AutomationError::SafetyBlocked(format!("Invalid URL '{raw}': {e}")))?;
    let scheme = url.scheme().to_ascii_lowercase();
    if scheme != "https" && scheme != "http" {
        return Err(AutomationError::SafetyBlocked(format!(
            "Disallowed browser URL scheme '{scheme}'. Only http/https are allowed."
        )));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err(AutomationError::SafetyBlocked(
            "Browser URLs must not include embedded credentials.".to_string(),
        ));
    }
    if let Some(host) = url.host() {
        match host {
            Host::Domain(domain) => {
                let d = domain.to_ascii_lowercase();
                if BLOCKED_HOSTS.contains(&d.as_str())
                    || d == "localhost"
                    || d.ends_with(".localhost")
                {
                    return Err(AutomationError::SafetyBlocked(format!(
                        "Blocked restricted host '{domain}' for browser automation."
                    )));
                }
            }
            Host::Ipv4(ip) => {
                validate_ip_address(IpAddr::V4(ip), false, false)
                    .map_err(|e| AutomationError::SafetyBlocked(e.to_string()))?;
            }
            Host::Ipv6(ip) => {
                validate_ip_address(IpAddr::V6(ip), false, false)
                    .map_err(|e| AutomationError::SafetyBlocked(e.to_string()))?;
            }
        }
    }
    Ok(url)
}

#[derive(Debug, Clone)]
pub struct BrowserAdapter {
    worker_script: PathBuf,
}

impl Default for BrowserAdapter {
    fn default() -> Self {
        Self::new(PathBuf::from("scripts/browser-worker.mjs"))
    }
}

impl BrowserAdapter {
    pub fn new(worker_script: PathBuf) -> Self {
        Self { worker_script }
    }

    pub async fn probe_availability(&self) -> (bool, String) {
        let node_ok = Command::new("node")
            .arg("--version")
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await
            .map(|s| s.success())
            .unwrap_or(false);
        if !node_ok {
            return (
                false,
                "Node.js runtime not found on PATH. Install Node.js 20+ for Playwright browser automation."
                    .to_string(),
            );
        }
        if !self.worker_script.exists() {
            return (
                false,
                format!(
                    "Browser worker script missing at '{}'.",
                    self.worker_script.display()
                ),
            );
        }
        let pw_check = Command::new("node")
            .args([
                "-e",
                "import('playwright').then(()=>process.exit(0)).catch(()=>import('playwright-core').then(()=>process.exit(0)).catch(()=>process.exit(2)))",
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .await
            .map(|s| s.success())
            .unwrap_or(false);

        if pw_check {
            (true, "Playwright adapter ready.".to_string())
        } else {
            (
                false,
                "Playwright package not installed. Run `npm install playwright` (or `playwright-core`) to enable browser automation."
                    .to_string(),
            )
        }
    }

    pub async fn execute(
        &self,
        action: &DesktopAction,
        headless: bool,
        executable_path: Option<&str>,
        cancel: CancellationToken,
    ) -> Result<BrowserWorkerResult, AutomationError> {
        let payload = match action {
            DesktopAction::BrowserOpen { url } | DesktopAction::BrowserNavigate { url } => {
                let checked = validate_browser_url(url)?;
                serde_json::json!({
                    "action": "navigate",
                    "url": checked.as_str(),
                    "headless": headless,
                    "executablePath": executable_path,
                })
            }
            DesktopAction::BrowserSearch { query, engine } => {
                let base = match engine.as_deref().unwrap_or("duckduckgo") {
                    "google" => "https://www.google.com/search?q=",
                    _ => "https://duckduckgo.com/?q=",
                };
                let encoded: String = url::form_urlencoded::byte_serialize(query.as_bytes()).collect();
                let url = format!("{base}{encoded}");
                serde_json::json!({
                    "action": "search",
                    "url": url,
                    "query": query,
                    "headless": headless,
                    "executablePath": executable_path,
                })
            }
            DesktopAction::BrowserClick { selector, .. } => serde_json::json!({
                "action": "click",
                "selector": selector,
                "headless": headless,
                "executablePath": executable_path,
            }),
            DesktopAction::BrowserType { selector, text } => serde_json::json!({
                "action": "type",
                "selector": selector,
                "text": text,
                "headless": headless,
                "executablePath": executable_path,
            }),
            DesktopAction::BrowserScroll { delta_y } => serde_json::json!({
                "action": "scroll",
                "deltaY": delta_y,
                "headless": headless,
                "executablePath": executable_path,
            }),
            DesktopAction::BrowserExtract { selector } => serde_json::json!({
                "action": "extract",
                "selector": selector,
                "headless": headless,
                "executablePath": executable_path,
            }),
            DesktopAction::BrowserFillForm {
                url,
                fields,
                submit_selector,
            } => {
                if let Some(u) = url {
                    validate_browser_url(u)?;
                }
                serde_json::json!({
                    "action": "fill_form",
                    "url": url,
                    "fields": fields,
                    "submitSelector": submit_selector,
                    "headless": headless,
                    "executablePath": executable_path,
                })
            }
            _ => {
                return Err(AutomationError::Browser(
                    "Action is not a browser automation operation.".to_string(),
                ));
            }
        };

        let mut child = Command::new("node")
            .arg(&self.worker_script)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| AutomationError::Browser(format!("Failed to start browser worker: {e}")))?;

        if let Some(mut stdin) = child.stdin.take() {
            let bytes = serde_json::to_vec(&payload)
                .map_err(|e| AutomationError::Browser(e.to_string()))?;
            let _ = stdin.write_all(&bytes).await;
            let _ = stdin.shutdown().await;
        }

        let output = tokio::select! {
            _ = cancel.cancelled() => {
                // `wait_with_output()` owns `child`; dropping it triggers `kill_on_drop(true)`.
                return Err(AutomationError::Cancelled);
            }
            res = child.wait_with_output() => {
                res.map_err(|e| AutomationError::Browser(format!("Browser worker error: {e}")))?
            }
        };

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if let Ok(parsed) = serde_json::from_str::<BrowserWorkerResult>(&stdout) {
            if parsed.ok {
                return Ok(parsed);
            }
            let detail = parsed.error.unwrap_or_else(|| "Browser worker failed.".to_string());
            let hint = parsed
                .install_hint
                .map(|h| format!(" {h}"))
                .unwrap_or_default();
            return Err(AutomationError::Browser(format!("{detail}{hint}")));
        }

        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        Err(AutomationError::Browser(if stderr.is_empty() {
            format!("Browser worker returned unexpected output: {stdout}")
        } else {
            stderr
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_ssrf_urls_for_browser_automation() {
        assert!(validate_browser_url("https://example.com").is_ok());
        assert!(validate_browser_url("file:///etc/passwd").is_err());
        assert!(validate_browser_url("http://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_browser_url("http://localhost:8080").is_err());
        assert!(validate_browser_url("http://127.0.0.1:11434").is_err());
        assert!(validate_browser_url("https://user:pass@example.com").is_err());
    }
}
