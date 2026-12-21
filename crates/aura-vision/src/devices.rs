use crate::types::{CameraDeviceInfo, PermissionStatus, ScreenRegion, VisionError, VisionPermissions};
use serde_json::Value;

/// Parses real macOS `system_profiler SPCameraDataType -json` output into
/// `CameraDeviceInfo` entries.
pub fn parse_macos_camera_profiler_json(json_str: &str) -> Vec<CameraDeviceInfo> {
    let Ok(val) = serde_json::from_str::<Value>(json_str) else {
        return Vec::new();
    };
    let Some(arr) = val.get("SPCameraDataType").and_then(Value::as_array) else {
        return Vec::new();
    };

    arr.iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            let name = item.get("_name").and_then(Value::as_str)?.to_string();
            let id = item
                .get("spcamera_unique-id")
                .and_then(Value::as_str)
                .map(String::from)
                .unwrap_or_else(|| format!("cam-{idx}"));
            let model_id = item
                .get("spcamera_model-id")
                .and_then(Value::as_str)
                .map(String::from);
            Some(CameraDeviceInfo {
                id,
                name,
                model_id,
                is_default: idx == 0,
                connected: true,
            })
        })
        .collect()
}

/// Enumerates physical and continuity cameras connected to the host OS.
pub fn enumerate_cameras() -> Vec<CameraDeviceInfo> {
    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("/usr/sbin/system_profiler")
            .args(["SPCameraDataType", "-json"])
            .output();
        if let Ok(out) = output {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                return parse_macos_camera_profiler_json(&text);
            }
        }
        Vec::new()
    }

    #[cfg(target_os = "windows")]
    {
        let output = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "Get-PnpDevice -Class Camera -Status OK | Select-Object InstanceId,FriendlyName | ConvertTo-Json -Compress",
            ])
            .output();
        if let Ok(out) = output {
            if out.status.success() {
                let text = String::from_utf8_lossy(&out.stdout);
                if let Ok(val) = serde_json::from_str::<Value>(&text) {
                    let items = if let Some(arr) = val.as_array() {
                        arr.clone()
                    } else {
                        vec![val]
                    };
                    return items
                        .into_iter()
                        .enumerate()
                        .filter_map(|(idx, item)| {
                            let name = item.get("FriendlyName").and_then(Value::as_str)?.to_string();
                            let id = item
                                .get("InstanceId")
                                .and_then(Value::as_str)
                                .map(String::from)
                                .unwrap_or_else(|| format!("win-cam-{idx}"));
                            Some(CameraDeviceInfo {
                                id,
                                name,
                                model_id: None,
                                is_default: idx == 0,
                                connected: true,
                            })
                        })
                        .collect();
                }
            }
        }
        Vec::new()
    }

    #[cfg(target_os = "linux")]
    {
        let mut devices = Vec::new();
        if let Ok(entries) = std::fs::read_dir("/sys/class/video4linux") {
            let mut sorted: Vec<_> = entries.flatten().collect();
            sorted.sort_by_key(|e| e.file_name());
            for (idx, entry) in sorted.into_iter().enumerate() {
                let dev_name = entry.file_name().to_string_lossy().to_string();
                let label = std::fs::read_to_string(entry.path().join("name"))
                    .map(|s| s.trim().to_string())
                    .unwrap_or_else(|_| dev_name.clone());
                devices.push(CameraDeviceInfo {
                    id: format!("/dev/{dev_name}"),
                    name: label,
                    model_id: None,
                    is_default: idx == 0,
                    connected: true,
                });
            }
        }
        devices
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        Vec::new()
    }
}

pub fn inspect_permissions() -> VisionPermissions {
    #[cfg(target_os = "macos")]
    {
        VisionPermissions {
            camera: PermissionStatus::Unknown,
            screen_recording: PermissionStatus::Unknown,
            platform_guidance: vec![
                "macOS Camera access is requested explicitly when you click Start Camera (System Settings → Privacy & Security → Camera)."
                    .to_string(),
                "macOS Screen Recording access is required for desktop/region captures (System Settings → Privacy & Security → Screen & System Audio Recording)."
                    .to_string(),
            ],
        }
    }

    #[cfg(target_os = "windows")]
    {
        VisionPermissions {
            camera: PermissionStatus::Unknown,
            screen_recording: PermissionStatus::Granted,
            platform_guidance: vec![
                "Ensure desktop camera access is enabled under Windows Settings → Privacy & security → Camera."
                    .to_string(),
            ],
        }
    }

    #[cfg(target_os = "linux")]
    {
        VisionPermissions {
            camera: PermissionStatus::Unknown,
            screen_recording: PermissionStatus::Unknown,
            platform_guidance: vec![
                "Camera access uses V4L2/PipeWire. On Wayland, authorized screenshots require desktop portal permission."
                    .to_string(),
            ],
        }
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        VisionPermissions::default()
    }
}

/// Captures an authorized desktop or region screenshot as PNG bytes.
/// Temporary files are removed immediately after reading.
pub async fn capture_screen_png(region: Option<ScreenRegion>) -> Result<Vec<u8>, VisionError> {
    let unique = format!(
        "aura_capture_{}_{}.png",
        std::process::id(),
        crate::types::now_unix_ms()
    );
    let temp_path = std::env::temp_dir().join(unique);

    #[cfg(target_os = "macos")]
    {
        let mut cmd = tokio::process::Command::new("/usr/sbin/screencapture");
        cmd.arg("-x").arg("-t").arg("png");
        if let Some(r) = region {
            cmd.arg("-R")
                .arg(format!("{},{},{},{}", r.x, r.y, r.width.max(1), r.height.max(1)));
        }
        cmd.arg(&temp_path);

        let status = cmd
            .status()
            .await
            .map_err(|e| VisionError::ScreenCapture(format!("Failed to launch screencapture: {e}")))?;

        if !status.success() {
            let _ = std::fs::remove_file(&temp_path);
            return Err(VisionError::ScreenCapture(
                "macOS Screen Recording capture failed or permission was denied.".to_string(),
            ));
        }

        let bytes = std::fs::read(&temp_path)
            .map_err(|e| VisionError::ScreenCapture(format!("Failed to read capture file: {e}")));
        let _ = std::fs::remove_file(&temp_path);
        return bytes;
    }

    #[cfg(target_os = "windows")]
    {
        let path_str = temp_path.display().to_string().replace('\'', "''");
        let ps = if let Some(r) = region {
            format!(
                "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
                 $b = New-Object System.Drawing.Bitmap({},{}); \
                 $g = [System.Drawing.Graphics]::FromImage($b); \
                 $g.CopyFromScreen({},{},0,0,$b.Size); \
                 $b.Save('{}',[System.Drawing.Imaging.ImageFormat]::Png); \
                 $g.Dispose(); $b.Dispose();",
                r.width.max(1),
                r.height.max(1),
                r.x,
                r.y,
                path_str
            )
        } else {
            format!(
                "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; \
                 $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; \
                 $b = New-Object System.Drawing.Bitmap($s.Width,$s.Height); \
                 $g = [System.Drawing.Graphics]::FromImage($b); \
                 $g.CopyFromScreen($s.Location,[System.Drawing.Point]::Empty,$s.Size); \
                 $b.Save('{}',[System.Drawing.Imaging.ImageFormat]::Png); \
                 $g.Dispose(); $b.Dispose();",
                path_str
            )
        };
        let status = tokio::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", &ps])
            .status()
            .await
            .map_err(|e| VisionError::ScreenCapture(e.to_string()))?;
        if !status.success() {
            let _ = std::fs::remove_file(&temp_path);
            return Err(VisionError::ScreenCapture("Windows screen capture failed.".to_string()));
        }
        let bytes = std::fs::read(&temp_path)
            .map_err(|e| VisionError::ScreenCapture(e.to_string()));
        let _ = std::fs::remove_file(&temp_path);
        return bytes;
    }

    #[cfg(target_os = "linux")]
    {
        let _ = region;
        for (bin, args) in [
            ("grim", vec![temp_path.display().to_string()]),
            ("gnome-screenshot", vec!["-f".to_string(), temp_path.display().to_string()]),
            ("scrot", vec![temp_path.display().to_string()]),
        ] {
            if let Ok(status) = tokio::process::Command::new(bin).args(&args).status().await {
                if status.success() {
                    let bytes = std::fs::read(&temp_path)
                        .map_err(|e| VisionError::ScreenCapture(e.to_string()));
                    let _ = std::fs::remove_file(&temp_path);
                    return bytes;
                }
            }
        }
        let _ = std::fs::remove_file(&temp_path);
        return Err(VisionError::ScreenCapture(
            "No supported screenshot utility found (install grim, gnome-screenshot, or scrot).".to_string(),
        ));
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = (region, temp_path);
        Err(VisionError::ScreenCapture("Unsupported OS for screen capture.".to_string()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_real_macos_system_profiler_camera_json() {
        let sample = r#"{
          "SPCameraDataType": [
            {
              "_name": "FaceTime HD Camera",
              "spcamera_model-id": "Apple Camera VendorID_0x106B ProductID_0x1570",
              "spcamera_unique-id": "CC29245ZY1MG1HNA5"
            },
            {
              "_name": "iPhone Continuity Camera",
              "spcamera_model-id": "iPhone14,3",
              "spcamera_unique-id": "11B31C4F-DBE6-428A-9FF1-0A2B00000001"
            }
          ]
        }"#;
        let cams = parse_macos_camera_profiler_json(sample);
        assert_eq!(cams.len(), 2);
        assert_eq!(cams[0].name, "FaceTime HD Camera");
        assert!(cams[0].is_default);
        assert_eq!(cams[0].id, "CC29245ZY1MG1HNA5");
        assert!(!cams[1].is_default);
    }
}
