pub mod autostart;
pub mod commands;
pub mod platform;
pub mod shortcuts;
pub mod state;
pub mod tray;
pub mod windows;

use aura_core::SettingsStore;
use state::AppState;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::MacosLauncher;

pub const EVENT_SETTINGS_CHANGED: &str = "aura://settings-changed";
pub const EVENT_RUNTIME_CHANGED: &str = "aura://runtime-changed";
pub const EVENT_NAVIGATE: &str = "aura://navigate";
pub const EVENT_PROVIDERS_CHANGED: &str = "aura://providers-changed";
pub const EVENT_INFERENCE_DELTA: &str = "aura://inference-delta";
pub const EVENT_VOICE_STATE: &str = "aura://voice-state";
pub const EVENT_VISION_STATE: &str = "aura://vision-state";
pub const EVENT_TASK_STATE: &str = "aura://task-state";
pub const EVENT_COMPANION_STATE: &str = "aura://companion-state";
pub const EVENT_AGENTS_STATE: &str = "aura://agents-state";
pub const EVENT_MEMORY_CHANGED: &str = "aura://memory-changed";
pub const EVENT_MCP_CHANGED: &str = "aura://mcp-changed";
pub const EVENT_NOTIFICATIONS_CHANGED: &str = "aura://notifications-changed";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "aura_lib=info,aura_core=info".into()),
        )
        .init();

    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            windows::show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|window, event| {
            if window.label() == windows::MAIN_WINDOW_LABEL {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    windows::handle_main_close_requested(window.app_handle(), api);
                } else if matches!(
                    event,
                    WindowEvent::Resized(_) | WindowEvent::Moved(_) | WindowEvent::Focused(_)
                ) {
                    windows::emit_runtime_snapshot(window.app_handle());
                }
            } else if window.label() == windows::ORB_WINDOW_LABEL {
                if let WindowEvent::Moved(pos) = event {
                    let scale = window.scale_factor().unwrap_or(1.0);
                    let lx = pos.x as f64 / scale;
                    let ly = pos.y as f64 / scale;
                    if let Some(saved) = window
                        .app_handle()
                        .state::<AppState>()
                        .record_orb_position_if_moved(lx, ly)
                    {
                        let _ = window.app_handle().emit(EVENT_SETTINGS_CHANGED, &saved);
                    }
                } else if matches!(event, WindowEvent::Focused(_) | WindowEvent::Destroyed) {
                    windows::emit_runtime_snapshot(window.app_handle());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::update_settings,
            commands::reset_settings,
            commands::get_settings_path,
            commands::get_runtime_snapshot,
            commands::set_assistant_mode,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_restore,
            commands::window_close,
            commands::show_main_window,
            commands::toggle_orb,
            commands::set_orb_visible,
            commands::set_orb_always_on_top,
            commands::update_shortcuts,
            commands::set_launch_at_login,
            commands::quit_application,
            commands::list_providers_status,
            commands::upsert_provider,
            commands::delete_provider,
            commands::clear_provider_api_key,
            commands::test_provider_connection,
            commands::auto_connect_providers,
            commands::open_external_url,
            commands::open_system_privacy_settings,
            commands::update_model_routing,
            commands::get_usage_summary,
            commands::reset_usage_summary,
            commands::run_assistant_prompt,
            commands::list_audio_devices,
            commands::get_voice_snapshot,
            commands::start_voice_session,
            commands::stop_voice_session,
            commands::set_voice_muted,
            commands::interrupt_voice,
            commands::push_to_talk_set,
            commands::update_voice_preferences,
            commands::list_camera_devices,
            commands::get_vision_snapshot,
            commands::set_camera_active,
            commands::report_camera_disconnected,
            commands::submit_camera_frame,
            commands::capture_screen_frame,
            commands::stop_all_vision_capture,
            commands::analyze_vision,
            commands::update_vision_preferences,
            commands::get_task_snapshot,
            commands::get_desktop_environment_status,
            commands::start_computer_task,
            commands::pause_computer_task,
            commands::resume_computer_task,
            commands::cancel_computer_task,
            commands::respond_task_approval,
            commands::trigger_emergency_stop,
            commands::reset_emergency_stop,
            commands::update_automation_preferences,
            commands::get_companion_snapshot,
            commands::start_companion_gateway,
            commands::stop_companion_gateway,
            commands::create_companion_pairing_offer,
            commands::disconnect_companion_device,
            commands::revoke_companion_device,
            commands::select_phone_camera,
            commands::stop_phone_camera,
            commands::update_companion_preferences,
            commands::get_agent_control_center,
            commands::submit_agent_task,
            commands::interrupt_agent_task,
            commands::voice_interrupt_agent,
            commands::recover_agent_task,
            commands::update_agent_preferences,
            commands::get_memory_snapshot,
            commands::search_memories,
            commands::save_memory,
            commands::update_memory,
            commands::delete_memory,
            commands::summarize_to_memory,
            commands::retrieve_memory_context,
            commands::export_memories_json,
            commands::import_memories_json,
            commands::update_memory_preferences,
            commands::get_mcp_ecosystem,
            commands::upsert_mcp_server,
            commands::delete_mcp_server,
            commands::connect_mcp_server,
            commands::disconnect_mcp_server,
            commands::set_mcp_tool_enabled,
            commands::install_plugin_manifest,
            commands::set_plugin_enabled,
            commands::update_plugin_permissions,
            commands::invoke_ecosystem_tool,
            commands::respond_tool_approval,
            commands::update_mcp_preferences,
            commands::set_global_mic_disabled,
            commands::set_orb_layout,
            commands::set_main_always_on_top,
            commands::hide_assistant,
            commands::quick_screenshot_analysis,
            commands::list_notifications,
            commands::dismiss_notification,
            commands::clear_notifications,
        ])
        .setup(|app| {
            let handle = app.handle();
            let config_dir = handle
                .path()
                .app_config_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("aura-assistant"));
            let store = SettingsStore::new(config_dir);
            let mut settings = store.load_or_default().unwrap_or_default();

            // Sync persisted launch-at-login flag with OS autostart state.
            let actual_autostart = autostart::is_enabled(handle);
            if settings.window.launch_at_login != actual_autostart {
                if let Err(err) = autostart::set_enabled(handle, settings.window.launch_at_login) {
                    tracing::warn!("Could not reconcile autostart setting on startup: {err}");
                    settings.window.launch_at_login = actual_autostart;
                }
            }

            let app_state = AppState::new(store, settings.clone());
            handle.manage(app_state);

            // Configure native window styling and menu bar.
            if let Some(main_win) = handle.get_webview_window(windows::MAIN_WINDOW_LABEL) {
                platform::configure_main_window(&main_win);
            }
            if let Err(err) = platform::build_native_menu(handle) {
                tracing::warn!("Failed to build native application menu: {err}");
            }

            // Apply Dock/Taskbar visibility preference.
            platform::apply_dock_visibility(handle, settings.window.show_in_dock);

            // Build system tray / macOS menu bar icon.
            if let Err(err) = tray::setup_tray(handle) {
                tracing::error!("Failed to initialize system tray: {err}");
            }

            // Register global shortcuts (gracefully logs Wayland/conflict errors).
            let statuses = shortcuts::register_configured_shortcuts(
                handle,
                &settings.shortcuts,
                Some(&settings.automation.emergency_stop_shortcut),
            );
            handle.state::<AppState>().set_shortcut_statuses(statuses);

            // Position & size floating orb and apply saved pinning / visibility.
            windows::apply_orb_layout(handle, &settings.window);
            let _ = windows::set_orb_always_on_top(handle, settings.window.orb_always_on_top);
            if settings.window.main_always_on_top {
                let _ = windows::set_main_always_on_top(handle, true);
            }
            if settings.window.orb_enabled {
                let _ = windows::set_orb_visibility(handle, true);
            }

            // Reveal main window unless user configured start_minimized.
            let launched_via_autostart = std::env::args().any(|arg| arg == "--autostart");
            if !(settings.window.start_minimized || (launched_via_autostart && settings.window.close_to_tray)) {
                windows::show_main_window(handle);
            }

            windows::emit_runtime_snapshot(handle);

            // Auto-connect configured providers in the background on startup.
            let startup_handle = handle.clone();
            tauri::async_runtime::spawn(async move {
                let _ = commands::run_auto_connect_all(&startup_handle).await;
            });
            Ok(())
        });

    let app = builder
        .build(tauri::generate_context!())
        .expect("Failed to build AURA Tauri application");

    app.run(|app_handle, event| match event {
        RunEvent::ExitRequested { api, .. } => {
            let state = app_handle.state::<AppState>();
            let quitting = state.is_quitting.load(Ordering::SeqCst);
            let keep_alive = state.settings().window.close_to_tray;
            if !quitting && keep_alive {
                api.prevent_exit();
            }
        }
        RunEvent::Exit => {
            app_handle.state::<AppState>().shutdown_all();
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen {
            has_visible_windows,
            ..
        } => {
            if !has_visible_windows {
                windows::show_main_window(app_handle);
            }
        }
        _ => {}
    });
}
