use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;

pub fn is_enabled(app: &AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set_enabled(app: &AppHandle, enabled: bool) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager
            .enable()
            .map_err(|err| format!("Failed to enable launch at login: {err}"))?;
    } else {
        manager
            .disable()
            .map_err(|err| format!("Failed to disable launch at login: {err}"))?;
    }
    Ok(manager.is_enabled().unwrap_or(enabled))
}
