use super::{DesktopDriver, DriverCapabilities};
use crate::types::{AutomationError, UiElementNode, WindowInfo};
use async_trait::async_trait;
use tokio::process::Command;

/// Native Windows desktop automation adapter using Windows UI Automation,
/// `Start-Process`, `explorer.exe`, and Win32 `SendInput`/`SetCursorPos`
/// invoked through argv-parameterized PowerShell (no shell interpolation).
pub struct WindowsDriver;

async fn run_powershell(script: &str, args: &[&str]) -> Result<String, AutomationError> {
    let mut cmd = Command::new("powershell");
    cmd.arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-Command")
        .arg(script);
    for a in args {
        cmd.arg(a);
    }
    let output = cmd
        .output()
        .await
        .map_err(|e| AutomationError::Driver(format!("Failed to invoke PowerShell: {e}")))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AutomationError::Driver(stderr));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[async_trait]
impl DesktopDriver for WindowsDriver {
    async fn capabilities(&self) -> DriverCapabilities {
        DriverCapabilities {
            driver_name: "Windows UI Automation + Win32 Input".to_string(),
            display_server: Some("Win32 / DWM".to_string()),
            accessibility_granted: true,
            input_control_available: true,
            platform_guidance: vec![
                "Elevated (Administrator) windows block synthetic input from non-elevated processes due to Windows UIPI."
                    .to_string(),
            ],
            limitations: vec![
                "AURA never bypasses UAC or Windows UIPI integrity levels.".to_string(),
            ],
        }
    }

    async fn launch_app(&self, app_name: &str) -> Result<String, AutomationError> {
        run_powershell(
            "param($target) Start-Process -FilePath $target",
            &[app_name],
        )
        .await?;
        Ok(app_name.to_string())
    }

    async fn focus_app(&self, app_name: &str) -> Result<(), AutomationError> {
        let script = r#"
param($name)
$wshell = New-Object -ComObject WScript.Shell
$wshell.AppActivate($name) | Out-Null
"#;
        run_powershell(script, &[app_name]).await?;
        Ok(())
    }

    async fn open_path(&self, resolved_path: &str) -> Result<(), AutomationError> {
        Command::new("explorer.exe")
            .arg(resolved_path)
            .spawn()
            .map_err(|e| AutomationError::Driver(format!("Failed to run explorer.exe: {e}")))?;
        Ok(())
    }

    async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError> {
        let script = r#"
Get-Process | Where-Object { $_.MainWindowTitle -ne "" } | ForEach-Object {
  [PSCustomObject]@{
    app_name = $_.ProcessName
    window_title = $_.MainWindowTitle
    pid = $_.Id
    is_focused = $false
    bounds = $null
  }
} | ConvertTo-Json -Compress
"#;
        let json = run_powershell(script, &[]).await?;
        if json.is_empty() {
            return Ok(Vec::new());
        }
        if json.starts_with('[') {
            serde_json::from_str(&json)
                .map_err(|e| AutomationError::Driver(format!("Failed to parse window JSON: {e}")))
        } else {
            let one: WindowInfo = serde_json::from_str(&json)
                .map_err(|e| AutomationError::Driver(format!("Failed to parse window JSON: {e}")))?;
            Ok(vec![one])
        }
    }

    async fn inspect_ui_tree(&self, app_name: &str) -> Result<Vec<UiElementNode>, AutomationError> {
        let script = r#"
param($name)
Add-Type -AssemblyName UIAutomationClient
$root = [System.Windows.Automation.AutomationElement]::RootElement
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Window)
$wins = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $cond)
$out = @()
foreach ($w in $wins) {
  if ($w.Current.Name -like "*$name*") {
    $children = $w.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($c in $children | Select-Object -First 40) {
      $out += [PSCustomObject]@{
        role = $c.Current.ControlType.ProgrammaticName
        title = $c.Current.Name
        value = $null
        enabled = $c.Current.IsEnabled
      }
    }
    break
  }
}
$out | ConvertTo-Json -Compress
"#;
        let json = run_powershell(script, &[app_name]).await?;
        if json.is_empty() || json == "null" {
            return Ok(Vec::new());
        }
        if json.starts_with('[') {
            serde_json::from_str(&json)
                .map_err(|e| AutomationError::Driver(format!("Failed to parse UI tree JSON: {e}")))
        } else {
            let one: UiElementNode = serde_json::from_str(&json)
                .map_err(|e| AutomationError::Driver(format!("Failed to parse UI tree JSON: {e}")))?;
            Ok(vec![one])
        }
    }

    async fn click_point(&self, x: i32, y: i32, button: &str) -> Result<(), AutomationError> {
        let flags = if button.eq_ignore_ascii_case("right") {
            "0x0008, 0x0010"
        } else {
            "0x0002, 0x0004"
        };
        let script = format!(
            r#"
param($x, $y)
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y); [DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int e);' -Name Win32 -Namespace Aura
[Aura.Win32]::SetCursorPos([int]$x, [int]$y) | Out-Null
$fs = @({flags})
[Aura.Win32]::mouse_event($fs[0], 0, 0, 0, 0)
[Aura.Win32]::mouse_event($fs[1], 0, 0, 0, 0)
"#
        );
        run_powershell(&script, &[&x.to_string(), &y.to_string()]).await?;
        Ok(())
    }

    async fn scroll(&self, _delta_x: i32, delta_y: i32) -> Result<(), AutomationError> {
        let script = r#"
param($dy)
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(int f, int dx, int dy, int d, int e);' -Name Win32S -Namespace Aura
[Aura.Win32S]::mouse_event(0x0800, 0, 0, [int]$dy, 0)
"#;
        run_os_scroll(script, delta_y).await
    }

    async fn type_text(&self, text: &str) -> Result<(), AutomationError> {
        let script = r#"
param($txt)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait($txt)
"#;
        run_powershell(script, &[text]).await?;
        Ok(())
    }

    async fn press_key(&self, key: &str, _modifiers: &[String]) -> Result<(), AutomationError> {
        let script = r#"
param($k)
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.SendKeys]::SendWait($k)
"#;
        run_powershell(script, &[key]).await?;
        Ok(())
    }
}

async fn run_os_scroll(script: &str, delta_y: i32) -> Result<(), AutomationError> {
    run_powershell(script, &[&delta_y.to_string()]).await?;
    Ok(())
}
