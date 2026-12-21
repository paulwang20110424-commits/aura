use crate::autostart;
use crate::state::AppState;
use crate::EVENT_RUNTIME_CHANGED;
use aura_core::{OrbPositionPreset, RuntimeSnapshot, WindowPreferences};
use tauri::{
    AppHandle, CloseRequestApi, Emitter, LogicalPosition, LogicalSize, Manager, Position, Size,
};

pub const MAIN_WINDOW_LABEL: &str = "main";
pub const ORB_WINDOW_LABEL: &str = "orb";

pub fn build_runtime_snapshot(app: &AppHandle) -> RuntimeSnapshot {
    let state = app.state::<AppState>();
    let (main_visible, main_maximized, main_minimized) =
        if let Some(w) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            (
                w.is_visible().unwrap_or(false),
                w.is_maximized().unwrap_or(false),
                w.is_minimized().unwrap_or(false),
            )
        } else {
            (false, false, false)
        };

    let (orb_visible, orb_always_on_top) =
        if let Some(w) = app.get_webview_window(ORB_WINDOW_LABEL) {
            (
                w.is_visible().unwrap_or(false),
                w.is_always_on_top()
                    .unwrap_or_else(|_| state.settings().window.orb_always_on_top),
            )
        } else {
            (false, state.settings().window.orb_always_on_top)
        };

    let autostart_enabled = autostart::is_enabled(app);
    state.snapshot(
        main_visible,
        main_maximized,
        main_minimized,
        orb_visible,
        orb_always_on_top,
        autostart_enabled,
    )
}

pub fn emit_runtime_snapshot(app: &AppHandle) {
    let snapshot = build_runtime_snapshot(app);
    let _ = app.emit(EVENT_RUNTIME_CHANGED, &snapshot);
}

pub fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        emit_runtime_snapshot(app);
    }
}

pub fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let visible = window.is_visible().unwrap_or(false);
        let minimized = window.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = window.hide();
            emit_runtime_snapshot(app);
        } else {
            show_main_window(app);
        }
    }
}

pub fn handle_main_close_requested(app: &AppHandle, api: &CloseRequestApi) {
    let state = app.state::<AppState>();
    let quitting = state.is_quitting.load(std::sync::atomic::Ordering::SeqCst);
    let close_to_tray = state.settings().window.close_to_tray;
    if !quitting && close_to_tray {
        api.prevent_close();
        if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
            let _ = window.hide();
        }
        emit_runtime_snapshot(app);
    } else {
        state
            .is_quitting
            .store(true, std::sync::atomic::Ordering::SeqCst);
    }
}

pub fn position_orb_default(app: &AppHandle) {
    let prefs = app.state::<AppState>().settings().window;
    apply_orb_layout(app, &prefs);
}

/// Applies configured orb logical size and anchor preset (or clamped custom coordinates).
pub fn apply_orb_layout(app: &AppHandle, prefs: &WindowPreferences) {
    let Some(orb) = app.get_webview_window(ORB_WINDOW_LABEL) else {
        return;
    };
    let orb_size = prefs.orb_size.window_px();
    let _ = orb.set_size(Size::Logical(LogicalSize::new(orb_size, orb_size)));

    let Some(monitor) = app.primary_monitor().ok().flatten() else {
        return;
    };

    let scale = monitor.scale_factor();
    let logical_w = monitor.size().width as f64 / scale;
    let logical_h = monitor.size().height as f64 / scale;
    let margin = 28.0;

    let max_x = (logical_w - orb_size - 12.0).max(12.0);
    let max_y = (logical_h - orb_size - 12.0).max(24.0);

    let (x, y) = match prefs.orb_position_preset {
        OrbPositionPreset::BottomRight => (
            (logical_w - orb_size - margin).max(24.0),
            (logical_h - orb_size - margin - 48.0).max(48.0),
        ),
        OrbPositionPreset::BottomLeft => (
            margin,
            (logical_h - orb_size - margin - 48.0).max(48.0),
        ),
        OrbPositionPreset::TopRight => (
            (logical_w - orb_size - margin).max(24.0),
            margin + 24.0,
        ),
        OrbPositionPreset::TopLeft => (margin, margin + 24.0),
        OrbPositionPreset::Custom => {
            let cx = prefs
                .orb_x
                .unwrap_or((logical_w - orb_size - margin).max(24.0));
            let cy = prefs
                .orb_y
                .unwrap_or((logical_h - orb_size - margin - 48.0).max(48.0));
            (cx.clamp(12.0, max_x), cy.clamp(24.0, max_y))
        }
    };

    app.state::<AppState>().mark_programmatic_orb_move(x, y);
    let _ = orb.set_position(Position::Logical(LogicalPosition::new(x, y)));
}

pub fn set_main_always_on_top(app: &AppHandle, pinned: bool) -> Result<bool, String> {
    let main = app
        .get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main Studio window is not available.".to_string())?;
    main.set_always_on_top(pinned).map_err(|e| e.to_string())?;

    let state = app.state::<AppState>();
    let mut settings = state.settings();
    if settings.window.main_always_on_top != pinned {
        settings.window.main_always_on_top = pinned;
        let _ = state.save_settings(settings.clone());
        let _ = app.emit(crate::EVENT_SETTINGS_CHANGED, &settings);
    }

    emit_runtime_snapshot(app);
    Ok(pinned)
}

/// Hides both Studio and Floating Orb windows cleanly without quitting background services.
pub fn hide_assistant(app: &AppHandle) {
    if let Some(main) = app.get_webview_window(MAIN_WINDOW_LABEL) {
        let _ = main.hide();
    }
    if let Some(orb) = app.get_webview_window(ORB_WINDOW_LABEL) {
        let _ = orb.hide();
    }
    emit_runtime_snapshot(app);
}

pub fn set_orb_visibility(app: &AppHandle, visible: bool) -> Result<bool, String> {
    let orb = app
        .get_webview_window(ORB_WINDOW_LABEL)
        .ok_or_else(|| "Floating orb window is not available.".to_string())?;
    if visible {
        orb.show().map_err(|e| e.to_string())?;
    } else {
        orb.hide().map_err(|e| e.to_string())?;
    }

    let state = app.state::<AppState>();
    let mut settings = state.settings();
    if settings.window.orb_enabled != visible {
        settings.window.orb_enabled = visible;
        let _ = state.save_settings(settings.clone());
        let _ = app.emit(crate::EVENT_SETTINGS_CHANGED, &settings);
    }

    emit_runtime_snapshot(app);
    Ok(visible)
}

pub fn toggle_orb_window(app: &AppHandle) -> Result<bool, String> {
    let orb = app
        .get_webview_window(ORB_WINDOW_LABEL)
        .ok_or_else(|| "Floating orb window is not available.".to_string())?;
    let next = !orb.is_visible().unwrap_or(false);
    set_orb_visibility(app, next)
}

pub fn set_orb_always_on_top(app: &AppHandle, pinned: bool) -> Result<bool, String> {
    let orb = app
        .get_webview_window(ORB_WINDOW_LABEL)
        .ok_or_else(|| "Floating orb window is not available.".to_string())?;
    orb.set_always_on_top(pinned).map_err(|e| e.to_string())?;

    let state = app.state::<AppState>();
    let mut settings = state.settings();
    if settings.window.orb_always_on_top != pinned {
        settings.window.orb_always_on_top = pinned;
        let _ = state.save_settings(settings.clone());
        let _ = app.emit(crate::EVENT_SETTINGS_CHANGED, &settings);
    }

    emit_runtime_snapshot(app);
    Ok(pinned)
}
