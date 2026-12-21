use super::{DesktopDriver, DriverCapabilities};
use crate::types::{AutomationError, UiElementNode, WindowInfo};
use async_trait::async_trait;
use std::process::Stdio;
use tokio::process::Command;

/// Native Linux desktop automation adapter supporting X11 (`xdotool`/`wmctrl`)
/// and best-effort Wayland (`ydotool`/`wtype`) with explicit limitations reporting.
pub struct LinuxDriver;

async fn has_bin(name: &str) -> bool {
    Command::new("which")
        .arg(name)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .await
        .map(|s| s.success())
        .unwrap_or(false)
}

fn detect_display_server() -> String {
    if let Ok(t) = std::env::var("XDG_SESSION_TYPE") {
        if !t.trim().is_empty() {
            return t;
        }
    }
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        "wayland".to_string()
    } else if std::env::var_os("DISPLAY").is_some() {
        "x11".to_string()
    } else {
        "headless".to_string()
    }
}

#[async_trait]
impl DesktopDriver for LinuxDriver {
    async fn capabilities(&self) -> DriverCapabilities {
        let session = detect_display_server();
        let has_xdotool = has_bin("xdotool").await;
        let has_wmctrl = has_bin("wmctrl").await;
        let has_ydotool = has_bin("ydotool").await;
        let has_wtype = has_bin("wtype").await;

        let is_wayland = session.eq_ignore_ascii_case("wayland");
        let input_control_available = if is_wayland {
            has_ydotool || has_wtype
        } else {
            has_xdotool
        };

        let mut guidance = Vec::new();
        let mut limitations = vec![
            "See docs/LINUX_AUTOMATION.md for full X11 vs Wayland capability matrix.".to_string(),
        ];

        if is_wayland {
            limitations.push(
                "Wayland compositors isolate windows and block global synthetic X11 events (xdotool/wmctrl) by security design."
                    .to_string(),
            );
            if !has_ydotool && !has_wtype {
                guidance.push(
                    "Install `ydotool` or `wtype` (wlroots compositors) or use Playwright + filesystem tasks."
                        .to_string(),
                );
            }
        } else if !has_xdotool || !has_wmctrl {
            guidance.push("Install `xdotool` and `wmctrl` for full X11 window & input control.".to_string());
        }

        DriverCapabilities {
            driver_name: format!("Linux ({session})"),
            display_server: Some(session),
            accessibility_granted: input_control_available,
            input_control_available,
            platform_guidance: guidance,
            limitations,
        }
    }

    async fn launch_app(&self, app_name: &str) -> Result<String, AutomationError> {
        if has_bin("gtk-launch").await {
            let status = Command::new("gtk-launch")
                .arg(app_name)
                .status()
                .await
                .map_err(|e| AutomationError::Driver(format!("gtk-launch failed: {e}")))?;
            if status.success() {
                return Ok(app_name.to_string());
            }
        }
        let status = Command::new("xdg-open")
            .arg(app_name)
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdg-open failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver(format!(
                "Could not launch \"{app_name}\" via gtk-launch or xdg-open."
            )));
        }
        Ok(app_name.to_string())
    }

    async fn focus_app(&self, app_name: &str) -> Result<(), AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") {
            return Err(AutomationError::Unsupported(
                "Window focus switching is restricted on Wayland compositors.".to_string(),
            ));
        }
        let out = Command::new("wmctrl")
            .arg("-a")
            .arg(app_name)
            .output()
            .await
            .map_err(|e| AutomationError::Driver(format!("wmctrl failed: {e}")))?;
        if !out.status.success() {
            return Err(AutomationError::Driver(format!(
                "wmctrl could not focus \"{app_name}\"."
            )));
        }
        Ok(())
    }

    async fn open_path(&self, resolved_path: &str) -> Result<(), AutomationError> {
        let status = Command::new("xdg-open")
            .arg(resolved_path)
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdg-open failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver(format!(
                "xdg-open failed for \"{resolved_path}\"."
            )));
        }
        Ok(())
    }

    async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") || !has_bin("wmctrl").await {
            return Ok(Vec::new());
        }
        let out = Command::new("wmctrl")
            .arg("-lp")
            .output()
            .await
            .map_err(|e| AutomationError::Driver(format!("wmctrl -lp failed: {e}")))?;
        let text = String::from_utf8_lossy(&out.stdout);
        let mut windows = Vec::new();
        for line in text.lines() {
            let parts: Vec<&str> = line.splitn(5, char::is_whitespace).filter(|p| !p.is_empty()).collect();
            if parts.len() >= 4 {
                let pid = parts.get(2).and_then(|s| s.parse::<u32>().ok());
                let title = parts.last().copied().unwrap_or("").to_string();
                windows.push(WindowInfo {
                    app_name: title.clone(),
                    window_title: title,
                    pid,
                    is_focused: false,
                    bounds: None,
                });
            }
        }
        Ok(windows)
    }

    async fn inspect_ui_tree(&self, _app_name: &str) -> Result<Vec<UiElementNode>, AutomationError> {
        Err(AutomationError::Unsupported(
            "AT-SPI2 UI tree traversal requires system DBus accessibility bridge; see docs/LINUX_AUTOMATION.md."
                .to_string(),
        ))
    }

    async fn click_point(&self, x: i32, y: i32, button: &str) -> Result<(), AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") {
            return Err(AutomationError::Unsupported(
                "Global coordinate clicking is restricted on Wayland without portal consent or ydotool daemon."
                    .to_string(),
            ));
        }
        let btn = if button.eq_ignore_ascii_case("right") { "3" } else { "1" };
        let status = Command::new("xdotool")
            .args(["mousemove", &x.to_string(), &y.to_string(), "click", btn])
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdotool click failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver("xdotool click returned non-zero status.".into()));
        }
        Ok(())
    }

    async fn scroll(&self, _delta_x: i32, delta_y: i32) -> Result<(), AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") {
            return Err(AutomationError::Unsupported("Scroll synthesis unavailable on Wayland.".into()));
        }
        let btn = if delta_y < 0 { "4" } else { "5" };
        let status = Command::new("xdotool")
            .args(["click", btn])
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdotool scroll failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver("xdotool scroll failed.".into()));
        }
        Ok(())
    }

    async fn type_text(&self, text: &str) -> Result<(), AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") {
            if has_bin("wtype").await {
                let status = Command::new("wtype")
                    .arg(text)
                    .status()
                    .await
                    .map_err(|e| AutomationError::Driver(format!("wtype failed: {e}")))?;
                if status.success() {
                    return Ok(());
                }
            }
            return Err(AutomationError::Unsupported(
                "Keyboard typing unavailable on this Wayland session (install wtype or ydotool).".into(),
            ));
        }
        let status = Command::new("xdotool")
            .args(["type", "--", text])
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdotool type failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver("xdotool type failed.".into()));
        }
        Ok(())
    }

    async fn press_key(&self, key: &str, _modifiers: &[String]) -> Result<(), AutomationError> {
        if detect_display_server().eq_ignore_ascii_case("wayland") {
            return Err(AutomationError::Unsupported("Key press synthesis unavailable on Wayland.".into()));
        }
        let status = Command::new("xdotool")
            .args(["key", key])
            .status()
            .await
            .map_err(|e| AutomationError::Driver(format!("xdotool key failed: {e}")))?;
        if !status.success() {
            return Err(AutomationError::Driver("xdotool key failed.".into()));
        }
        Ok(())
    }
}
