use crate::state::AppState;
use crate::{
    windows, EVENT_AGENTS_STATE, EVENT_NAVIGATE, EVENT_NOTIFICATIONS_CHANGED,
    EVENT_SETTINGS_CHANGED, EVENT_TASK_STATE, EVENT_VISION_STATE, EVENT_VOICE_STATE,
};
use aura_agents::AgentEventCallback;
use aura_automation::TaskEventCallback;
use aura_core::{
    validate_shortcut, validate_shortcut_bindings, DesktopNotification, NotificationSeverity,
    ShortcutConfig, ShortcutRegistrationStatus,
};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn push_shortcut_notification(
    app: &AppHandle,
    id_prefix: &str,
    title: impl Into<String>,
    body: impl Into<String>,
    severity: NotificationSeverity,
    action_section: Option<&str>,
) {
    let state = app.state::<AppState>();
    let prefs = state.settings().notifications;
    if !prefs.enabled {
        return;
    }
    let ts = now_ms();
    let list = state.push_notification(DesktopNotification {
        id: format!("{id_prefix}-{ts}"),
        title: title.into(),
        body: body.into(),
        severity,
        source: "desktop_presence".to_string(),
        action_section: action_section.map(str::to_string),
        persistent: prefs.persist_until_dismissed,
        dismissed: false,
        created_at_ms: ts,
    });
    let _ = app.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
}

pub fn trigger_quick_voice(app: &AppHandle) {
    let _ = windows::set_orb_visibility(app, true);
    let state = app.state::<AppState>();
    let settings = state.settings();
    if settings.voice.global_mic_disabled {
        push_shortcut_notification(
            app,
            "mic-blocked",
            "Microphone Disabled",
            "Global microphone kill switch is active. Re-enable it before starting Quick Voice.",
            NotificationSeverity::Warning,
            Some("voice"),
        );
        return;
    }
    let current = state.voice_engine().snapshot();
    if current.active {
        let stopped = state.voice_engine().stop_session();
        let _ = app.emit(EVENT_VOICE_STATE, &stopped);
    } else {
        let handle_cb = app.clone();
        let cb = Arc::new(move |snap| {
            let _ = handle_cb.emit(EVENT_VOICE_STATE, &snap);
        });
        match state.voice_engine().start_session(settings, cb) {
            Ok(started) => {
                let _ = app.emit(EVENT_VOICE_STATE, &started);
            }
            Err(err) => {
                push_shortcut_notification(
                    app,
                    "voice-err",
                    "Quick Voice Unavailable",
                    err.to_string(),
                    NotificationSeverity::Warning,
                    Some("voice"),
                );
            }
        }
    }
}

pub fn trigger_quick_screenshot(app: &AppHandle) {
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let state = handle.state::<AppState>();
        let settings = state.settings();
        let engine = state.vision_engine();
        match engine
            .capture_authorized_screen(&settings.vision, None, &settings)
            .await
        {
            Ok((_frame, snap)) => {
                let _ = handle.emit(EVENT_VISION_STATE, &snap);
                windows::show_main_window(&handle);
                let _ = handle.emit(EVENT_NAVIGATE, "vision");
                push_shortcut_notification(
                    &handle,
                    "screen-cap",
                    "Quick Screenshot Captured",
                    "Screen frame captured and ready for visual analysis in Vision Studio.",
                    NotificationSeverity::Success,
                    Some("vision"),
                );
            }
            Err(err) => {
                let snap = engine.snapshot(&settings);
                let _ = handle.emit(EVENT_VISION_STATE, &snap);
                push_shortcut_notification(
                    &handle,
                    "screen-err",
                    "Quick Screenshot Failed",
                    err.to_string(),
                    NotificationSeverity::Error,
                    Some("vision"),
                );
            }
        }
    });
}

pub fn toggle_global_mic_kill_switch(app: &AppHandle) {
    let state = app.state::<AppState>();
    let mut next = state.settings();
    let disabled = !next.voice.global_mic_disabled;
    next.voice.global_mic_disabled = disabled;
    if let Ok(saved) = state.save_settings(next) {
        let snap = state.voice_engine().set_global_mic_disabled(disabled);
        let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
        let _ = app.emit(EVENT_VOICE_STATE, &snap);
        push_shortcut_notification(
            app,
            "mic-switch",
            if disabled {
                "Microphone Globally Disabled"
            } else {
                "Microphone Re-enabled"
            },
            if disabled {
                "All audio capture stopped. AURA will not listen until you re-enable the microphone."
            } else {
                "Microphone switch is enabled. Audio is only captured when you start listening."
            },
            if disabled {
                NotificationSeverity::Warning
            } else {
                NotificationSeverity::Info
            },
            Some("voice"),
        );
    }
}

pub fn register_configured_shortcuts(
    app: &AppHandle,
    config: &ShortcutConfig,
    emergency_stop_expr: Option<&str>,
) -> Vec<ShortcutRegistrationStatus> {
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();

    let entries = [
        ("toggle_orb", "Toggle Floating Orb", config.toggle_orb.as_str()),
        ("toggle_main", "Toggle AURA Studio", config.toggle_main.as_str()),
        ("quick_voice", "Quick Voice", config.quick_voice.as_str()),
        (
            "quick_screenshot",
            "Quick Screenshot Analysis",
            config.quick_screenshot.as_str(),
        ),
        (
            "toggle_mic",
            "Toggle Microphone Kill Switch",
            config.toggle_mic.as_str(),
        ),
    ];

    let pairs: Vec<(&str, &str)> = entries.iter().map(|(id, _, raw)| (*id, *raw)).collect();
    let normalized = match validate_shortcut_bindings(&pairs) {
        Ok(list) => list,
        Err(err) => {
            let msg = err.to_string();
            return entries
                .iter()
                .map(|(id, label, raw)| ShortcutRegistrationStatus {
                    id: (*id).to_string(),
                    label: (*label).to_string(),
                    accelerator: (*raw).to_string(),
                    registered: false,
                    error: Some(msg.clone()),
                })
                .collect();
        }
    };

    let mut statuses = Vec::with_capacity(entries.len() + 1);
    let mut used_norms = Vec::with_capacity(entries.len());
    for ((id, label, _), (_, norm)) in entries.iter().zip(normalized.iter()) {
        statuses.push(register_single(app, id, label, norm));
        used_norms.push(norm.clone());
    }

    if let Some(raw_stop) = emergency_stop_expr {
        match validate_shortcut(raw_stop) {
            Ok(stop_norm) => {
                if used_norms.iter().any(|u| u.eq_ignore_ascii_case(&stop_norm)) {
                    statuses.push(ShortcutRegistrationStatus {
                        id: "emergency_stop".to_string(),
                        label: "Emergency Stop Computer Use".to_string(),
                        accelerator: raw_stop.to_string(),
                        registered: false,
                        error: Some(
                            "Emergency stop shortcut collides with another global shortcut."
                                .to_string(),
                        ),
                    });
                } else {
                    statuses.push(register_single(
                        app,
                        "emergency_stop",
                        "Emergency Stop Computer Use",
                        &stop_norm,
                    ));
                }
            }
            Err(err) => {
                statuses.push(ShortcutRegistrationStatus {
                    id: "emergency_stop".to_string(),
                    label: "Emergency Stop Computer Use".to_string(),
                    accelerator: raw_stop.to_string(),
                    registered: false,
                    error: Some(err.to_string()),
                });
            }
        }
    }

    statuses
}

fn register_single(
    app: &AppHandle,
    id: &str,
    label: &str,
    accelerator: &str,
) -> ShortcutRegistrationStatus {
    let action_id = id.to_string();
    let result = app
        .global_shortcut()
        .on_shortcut(accelerator, move |app_handle, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                match action_id.as_str() {
                    "toggle_orb" => {
                        let _ = windows::toggle_orb_window(app_handle);
                    }
                    "toggle_main" => {
                        windows::toggle_main_window(app_handle);
                    }
                    "quick_voice" => {
                        trigger_quick_voice(app_handle);
                    }
                    "quick_screenshot" => {
                        trigger_quick_screenshot(app_handle);
                    }
                    "toggle_mic" => {
                        toggle_global_mic_kill_switch(app_handle);
                    }
                    "emergency_stop" => {
                        let state = app_handle.state::<AppState>();
                        let handle_cb = app_handle.clone();
                        let cb: TaskEventCallback = Arc::new(move |snap| {
                            let _ = handle_cb.emit(EVENT_TASK_STATE, snap);
                        });
                        let _ = state.computer_use().trigger_emergency_stop(
                            "Triggered via global emergency stop shortcut",
                            &cb,
                        );
                        let handle_agent = app_handle.clone();
                        let agent_cb: AgentEventCallback = Arc::new(move |snap| {
                            let _ = handle_agent.emit(EVENT_AGENTS_STATE, snap);
                        });
                        let _ = state.agent_orchestrator().stop_all(
                            "Triggered via global emergency stop shortcut",
                            &agent_cb,
                        );
                    }
                    _ => {}
                }
            }
        });

    match result {
        Ok(()) => ShortcutRegistrationStatus {
            id: id.to_string(),
            label: label.to_string(),
            accelerator: accelerator.to_string(),
            registered: true,
            error: None,
        },
        Err(err) => {
            tracing::warn!("Could not register global shortcut '{accelerator}': {err}");
            ShortcutRegistrationStatus {
                id: id.to_string(),
                label: label.to_string(),
                accelerator: accelerator.to_string(),
                registered: false,
                error: Some(err.to_string()),
            }
        }
    }
}
