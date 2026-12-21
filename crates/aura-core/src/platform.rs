use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub session_type: String,
    pub supports_dock_policy: bool,
    pub supports_tray_template: bool,
    pub supports_global_shortcuts: bool,
    pub supports_always_on_top_orb: bool,
    pub notes: Vec<String>,
}

/// Detects host OS, CPU architecture, display server session type, and
/// native desktop API capability flags for graceful cross-platform behavior.
pub fn collect_platform_info() -> PlatformInfo {
    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();
    let mut notes = Vec::new();

    match os.as_str() {
        "macos" => {
            if arch == "x86_64" {
                notes.push(
                    "Intel x86_64 target detected: Apple Silicon-only frameworks (MLX/ANE) are disabled."
                        .to_string(),
                );
            } else if arch == "aarch64" {
                notes.push("Apple Silicon arm64 native target detected.".to_string());
            }
            notes.push(
                "Menu bar template icon, Dock activation policy, and overlay titlebar are enabled."
                    .to_string(),
            );
            PlatformInfo {
                os,
                arch,
                session_type: "aqua".to_string(),
                supports_dock_policy: true,
                supports_tray_template: true,
                supports_global_shortcuts: true,
                supports_always_on_top_orb: true,
                notes,
            }
        }
        "windows" => {
            notes.push("Windows taskbar, system tray, and WebView2 runtime integration enabled.".to_string());
            PlatformInfo {
                os,
                arch,
                session_type: "win32".to_string(),
                supports_dock_policy: false,
                supports_tray_template: false,
                supports_global_shortcuts: true,
                supports_always_on_top_orb: true,
                notes,
            }
        }
        "linux" => {
            let session = std::env::var("XDG_SESSION_TYPE")
                .unwrap_or_else(|_| "unknown".to_string())
                .to_ascii_lowercase();
            let is_wayland = session == "wayland";
            if is_wayland {
                notes.push(
                    "Wayland session detected: global shortcuts and always-on-top orb positioning depend on compositor/portal support."
                        .to_string(),
                );
            } else {
                notes.push("X11 session detected: global shortcuts and floating orb positioning are available.".to_string());
            }
            PlatformInfo {
                os,
                arch,
                session_type: session,
                supports_dock_policy: false,
                supports_tray_template: false,
                supports_global_shortcuts: !is_wayland,
                supports_always_on_top_orb: !is_wayland,
                notes,
            }
        }
        _ => {
            notes.push("Unrecognized desktop platform; using conservative capability defaults.".to_string());
            PlatformInfo {
                os,
                arch,
                session_type: "unknown".to_string(),
                supports_dock_policy: false,
                supports_tray_template: false,
                supports_global_shortcuts: false,
                supports_always_on_top_orb: false,
                notes,
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn platform_info_matches_compile_target() {
        let info = collect_platform_info();
        assert_eq!(info.os, std::env::consts::OS);
        assert_eq!(info.arch, std::env::consts::ARCH);
        assert!(!info.notes.is_empty());
    }
}
