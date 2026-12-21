use super::{DesktopDriver, DriverCapabilities};
use crate::types::{AutomationError, UiElementNode, WindowInfo};
use async_trait::async_trait;
use std::path::Path;
use tokio::process::Command;

/// Native macOS automation adapter using `open`, JXA/AppleScript Accessibility
/// (`System Events`), and CoreGraphics `CGEvent` synthesis via `osascript`.
/// Compatible with both Intel `x86_64` and Apple Silicon `arm64`.
/// Never bypasses macOS TCC Accessibility or Automation permissions.
pub struct MacOsDriver;

fn resolve_macos_app_name(raw: &str) -> String {
    let mut trimmed = raw.trim().to_string();
    for prefix in ["the ", "a ", "an "] {
        if trimmed.len() > prefix.len()
            && trimmed.is_char_boundary(prefix.len())
            && trimmed[..prefix.len()].eq_ignore_ascii_case(prefix)
        {
            trimmed = trimmed[prefix.len()..].trim().to_string();
        }
    }
    if trimmed.len() > 4 && trimmed.to_ascii_lowercase().ends_with(" app") {
        trimmed.truncate(trimmed.len() - 4);
        trimmed = trimmed.trim().to_string();
    }
    let lower = trimmed.to_ascii_lowercase();
    match lower.as_str() {
        "chrome" | "google chrome" => "Google Chrome".to_string(),
        "logic" | "logic pro" => {
            if Path::new("/Applications/Logic Pro X.app").exists() {
                "Logic Pro X".to_string()
            } else {
                "Logic Pro".to_string()
            }
        }
        "vscode" | "vs code" | "code" => "Visual Studio Code".to_string(),
        "finder" | "访达" => "Finder".to_string(),
        "safari" | "浏览器" => "Safari".to_string(),
        "edge" | "microsoft edge" => "Microsoft Edge".to_string(),
        "arc" => "Arc".to_string(),
        "wechat" | "微信" => "WeChat".to_string(),
        "music" => "Music".to_string(),
        "messages" => "Messages".to_string(),
        "terminal" | "终端" => "Terminal".to_string(),
        "notes" | "备忘录" => "Notes".to_string(),
        _ => trimmed,
    }
}

async fn run_osascript(lang: &str, script: &str, args: &[&str]) -> Result<String, AutomationError> {
    let mut cmd = Command::new("/usr/bin/osascript");
    cmd.arg("-l").arg(lang).arg("-e").arg(script);
    for a in args {
        cmd.arg(a);
    }
    let output = cmd
        .output()
        .await
        .map_err(|e| AutomationError::Driver(format!("Failed to run osascript: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if stderr.contains("not allowed assistive access")
            || stderr.contains("-25211")
            || stderr.contains("-1719")
        {
            return Err(AutomationError::PermissionRequired(
                "Grant Accessibility access to AURA in System Settings -> Privacy & Security -> Accessibility."
                    .to_string(),
            ));
        }
        if stderr.contains("Not authorized to send Apple events") || stderr.contains("-1743") {
            return Err(AutomationError::PermissionRequired(
                "Grant Automation access for System Events in System Settings -> Privacy & Security -> Automation."
                    .to_string(),
            ));
        }
        return Err(AutomationError::Driver(if stderr.is_empty() {
            "osascript exited with a non-zero status.".to_string()
        } else {
            stderr
        }));
    }

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

async fn check_accessibility_trusted() -> bool {
    let script = r#"
ObjC.import('ApplicationServices');
Boolean($.AXIsProcessTrusted()).toString();
"#;
    match run_osascript("JavaScript", script, &[]).await {
        Ok(out) => out.trim().eq_ignore_ascii_case("true"),
        Err(_) => false,
    }
}

#[async_trait]
impl DesktopDriver for MacOsDriver {
    async fn capabilities(&self) -> DriverCapabilities {
        let accessibility_granted = check_accessibility_trusted().await;
        let mut guidance = Vec::new();
        if !accessibility_granted {
            guidance.push(
                "Open System Settings -> Privacy & Security -> Accessibility and enable AURA for window detection, UI inspection, and input events."
                    .to_string(),
            );
        }
        guidance.push(
            "Screen recording permission is required only for verification screenshots and Screen Vision."
                .to_string(),
        );

        DriverCapabilities {
            driver_name: "macOS Accessibility + CoreGraphics".to_string(),
            display_server: Some("Quartz / CoreGraphics".to_string()),
            accessibility_granted,
            input_control_available: accessibility_granted,
            platform_guidance: guidance,
            limitations: vec![
                "Applications protected by hardened sandbox or secure input fields (e.g. password prompts) block synthetic keyboard events by design."
                    .to_string(),
                "Apple Events automation prompts appear per target app on first interaction.".to_string(),
            ],
        }
    }

    async fn launch_app(&self, app_name: &str) -> Result<String, AutomationError> {
        let resolved = resolve_macos_app_name(app_name);
        let output = Command::new("/usr/bin/open")
            .arg("-a")
            .arg(&resolved)
            .output()
            .await
            .map_err(|e| AutomationError::Driver(format!("Failed to launch '{resolved}': {e}")))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(AutomationError::Driver(format!(
                "Could not launch \"{resolved}\": {stderr}"
            )));
        }
        Ok(resolved)
    }

    async fn focus_app(&self, app_name: &str) -> Result<(), AutomationError> {
        let resolved = resolve_macos_app_name(app_name);
        let script = r#"
function run(argv) {
  var app = Application(argv[0]);
  app.activate();
  return "ok";
}
"#;
        run_osascript("JavaScript", script, &[&resolved]).await?;
        Ok(())
    }

    async fn open_path(&self, resolved_path: &str) -> Result<(), AutomationError> {
        let output = Command::new("/usr/bin/open")
            .arg(resolved_path)
            .output()
            .await
            .map_err(|e| AutomationError::Driver(format!("Failed to open '{resolved_path}': {e}")))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(AutomationError::Driver(format!(
                "Could not open \"{resolved_path}\": {stderr}"
            )));
        }
        Ok(())
    }

    async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError> {
        let script = r#"
function run() {
  var se = Application('System Events');
  var procs = se.applicationProcesses.whose({ backgroundOnly: false })();
  var out = [];
  for (var i = 0; i < procs.length; i++) {
    var p = procs[i];
    var appName = "";
    var focused = false;
    var pid = null;
    try { appName = p.name(); } catch (e) {}
    try { focused = !!p.frontmost(); } catch (e) {}
    try { pid = p.unixId(); } catch (e) {}
    var wins = [];
    try { wins = p.windows(); } catch (e) {}
    if (wins.length === 0) {
      out.push({ app_name: appName, window_title: "", pid: pid, is_focused: focused, bounds: null });
    } else {
      for (var j = 0; j < Math.min(wins.length, 6); j++) {
        var w = wins[j];
        var title = "";
        var bounds = null;
        try { title = w.name() || ""; } catch (e) {}
        try {
          var pos = w.position();
          var sz = w.size();
          bounds = [pos[0], pos[1], sz[0], sz[1]];
        } catch (e) {}
        out.push({ app_name: appName, window_title: title, pid: pid, is_focused: focused && j === 0, bounds: bounds });
      }
    }
  }
  return JSON.stringify(out);
}
"#;
        let json = run_osascript("JavaScript", script, &[]).await?;
        let parsed: Vec<WindowInfo> = serde_json::from_str(&json)
            .map_err(|e| AutomationError::Driver(format!("Failed to parse window list JSON: {e}")))?;
        Ok(parsed)
    }

    async fn inspect_ui_tree(&self, app_name: &str) -> Result<Vec<UiElementNode>, AutomationError> {
        let resolved = resolve_macos_app_name(app_name);
        let script = r#"
function run(argv) {
  var se = Application('System Events');
  var proc = se.applicationProcesses.byName(argv[0]);
  var out = [];
  var wins = proc.windows();
  if (wins.length === 0) return JSON.stringify(out);
  var elements = [];
  try { elements = wins[0].uiElements(); } catch (e) {}
  for (var i = 0; i < Math.min(elements.length, 60); i++) {
    var el = elements[i];
    var role = "unknown";
    var title = "";
    var val = null;
    var enabled = true;
    try { role = String(el.role() || "unknown"); } catch (e) {}
    try { title = String(el.title() || el.description() || el.name() || ""); } catch (e) {}
    try {
      var raw = el.value();
      if (raw !== null && raw !== undefined) val = String(raw).slice(0, 120);
    } catch (e) {}
    try { enabled = Boolean(el.enabled()); } catch (e) {}
    out.push({ role: role, title: title, value: val, enabled: enabled });
  }
  return JSON.stringify(out);
}
"#;
        let json = run_osascript("JavaScript", script, &[&resolved]).await?;
        let parsed: Vec<UiElementNode> = serde_json::from_str(&json)
            .map_err(|e| AutomationError::Driver(format!("Failed to parse UI tree JSON: {e}")))?;
        Ok(parsed)
    }

    async fn click_point(&self, x: i32, y: i32, button: &str) -> Result<(), AutomationError> {
        let btn = if button.eq_ignore_ascii_case("right") {
            "right"
        } else {
            "left"
        };
        let script = r#"
ObjC.import('CoreGraphics');
function run(argv) {
  var x = parseFloat(argv[0]);
  var y = parseFloat(argv[1]);
  var isRight = argv[2] === 'right';
  var pt = $.CGPointMake(x, y);
  var downType = isRight ? $.kCGEventRightMouseDown : $.kCGEventLeftMouseDown;
  var upType = isRight ? $.kCGEventRightMouseUp : $.kCGEventLeftMouseUp;
  var btn = isRight ? $.kCGMouseButtonRight : $.kCGMouseButtonLeft;
  var move = $.CGEventCreateMouseEvent(null, $.kCGEventMouseMoved, pt, btn);
  $.CGEventPost($.kCGHIDEventTap, move);
  var down = $.CGEventCreateMouseEvent(null, downType, pt, btn);
  $.CGEventPost($.kCGHIDEventTap, down);
  var up = $.CGEventCreateMouseEvent(null, upType, pt, btn);
  $.CGEventPost($.kCGHIDEventTap, up);
  return "ok";
}
"#;
        run_osascript("JavaScript", script, &[&x.to_string(), &y.to_string(), btn]).await?;
        Ok(())
    }

    async fn scroll(&self, delta_x: i32, delta_y: i32) -> Result<(), AutomationError> {
        let script = r#"
ObjC.import('CoreGraphics');
function run(argv) {
  var dx = parseInt(argv[0], 10);
  var dy = parseInt(argv[1], 10);
  var ev = $.CGEventCreateScrollWheelEvent(null, $.kCGScrollEventUnitPixel, 2, dy, dx);
  $.CGEventPost($.kCGHIDEventTap, ev);
  return "ok";
}
"#;
        run_osascript("JavaScript", script, &[&delta_x.to_string(), &delta_y.to_string()]).await?;
        Ok(())
    }

    async fn type_text(&self, text: &str) -> Result<(), AutomationError> {
        let script = r#"
function run(argv) {
  var se = Application('System Events');
  se.keystroke(argv[0]);
  return "ok";
}
"#;
        run_osascript("JavaScript", script, &[text]).await?;
        Ok(())
    }

    async fn press_key(&self, key: &str, modifiers: &[String]) -> Result<(), AutomationError> {
        let mods_json = serde_json::to_string(modifiers).unwrap_or_else(|_| "[]".to_string());
        let script = r#"
function run(argv) {
  var se = Application('System Events');
  var key = argv[0].toLowerCase();
  var mods = JSON.parse(argv[1]).map(function(m) {
    var l = String(m).toLowerCase();
    if (l === 'cmd' || l === 'command' || l === 'super' || l === 'commandorcontrol') return 'command down';
    if (l === 'shift') return 'shift down';
    if (l === 'alt' || l === 'option') return 'option down';
    if (l === 'ctrl' || l === 'control') return 'control down';
    return null;
  }).filter(Boolean);
  var codeMap = { enter: 36, return: 36, tab: 48, space: 49, escape: 53, esc: 53, backspace: 51, left: 123, right: 124, down: 125, up: 126 };
  if (Object.prototype.hasOwnProperty.call(codeMap, key)) {
    se.keyCode(codeMap[key], { using: mods });
  } else {
    se.keystroke(argv[0], { using: mods });
  }
  return "ok";
}
"#;
        run_osascript("JavaScript", script, &[key, &mods_json]).await?;
        Ok(())
    }
}
