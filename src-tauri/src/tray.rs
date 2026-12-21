use crate::state::AppState;
use crate::{autostart, shortcuts, windows, EVENT_NAVIGATE, EVENT_SETTINGS_CHANGED};
use tauri::image::Image;
use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder};
#[cfg(not(target_os = "macos"))]
use tauri::tray::TrayIconEvent;
use tauri::{AppHandle, Emitter, Manager};

const TRAY_ID: &str = "aura-main-tray";

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    let settings = state.settings();

    let open_item = MenuItemBuilder::with_id("tray_open", "Open AURA Studio").build(app)?;
    let orb_item = MenuItemBuilder::with_id("tray_toggle_orb", "Toggle Floating Orb").build(app)?;
    let quick_voice_item =
        MenuItemBuilder::with_id("tray_quick_voice", "Quick Voice").build(app)?;
    let quick_shot_item =
        MenuItemBuilder::with_id("tray_quick_screenshot", "Quick Screenshot").build(app)?;
    let mic_disable_item =
        CheckMenuItemBuilder::with_id("tray_mic_disable", "Disable Microphone Globally")
            .checked(settings.voice.global_mic_disabled)
            .build(app)?;
    let hide_all_item =
        MenuItemBuilder::with_id("tray_hide_all", "Hide Assistant").build(app)?;
    let bg_item = CheckMenuItemBuilder::with_id("tray_bg_mode", "Keep Running in Background")
        .checked(settings.window.close_to_tray)
        .build(app)?;
    let autostart_item = CheckMenuItemBuilder::with_id("tray_autostart", "Launch at Login")
        .checked(autostart::is_enabled(app))
        .build(app)?;
    let settings_item = MenuItemBuilder::with_id("tray_settings", "Settings…").build(app)?;
    let quit_item = MenuItemBuilder::with_id("tray_quit", "Quit AURA").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&open_item)
        .item(&orb_item)
        .item(&quick_voice_item)
        .item(&quick_shot_item)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&mic_disable_item)
        .item(&hide_all_item)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&bg_item)
        .item(&autostart_item)
        .item(&settings_item)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&quit_item)
        .build()?;

    let icon_bytes = include_bytes!("../icons/tray-icon.png");
    let icon = Image::from_bytes(icon_bytes)?;

    let builder = TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("AURA — Desktop AI Assistant")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(move |app_handle, event| match event.id().as_ref() {
            "tray_open" => windows::show_main_window(app_handle),
            "tray_toggle_orb" => {
                let _ = windows::toggle_orb_window(app_handle);
            }
            "tray_quick_voice" => {
                shortcuts::trigger_quick_voice(app_handle);
            }
            "tray_quick_screenshot" => {
                shortcuts::trigger_quick_screenshot(app_handle);
            }
            "tray_mic_disable" => {
                shortcuts::toggle_global_mic_kill_switch(app_handle);
            }
            "tray_hide_all" => {
                windows::hide_assistant(app_handle);
            }
            "tray_bg_mode" => {
                let app_state = app_handle.state::<AppState>();
                let mut next = app_state.settings();
                next.window.close_to_tray = !next.window.close_to_tray;
                if let Ok(saved) = app_state.save_settings(next) {
                    let _ = app_handle.emit(EVENT_SETTINGS_CHANGED, &saved);
                    windows::emit_runtime_snapshot(app_handle);
                }
            }
            "tray_autostart" => {
                let current = autostart::is_enabled(app_handle);
                if autostart::set_enabled(app_handle, !current).is_ok() {
                    let app_state = app_handle.state::<AppState>();
                    let mut next = app_state.settings();
                    next.window.launch_at_login = !current;
                    if let Ok(saved) = app_state.save_settings(next) {
                        let _ = app_handle.emit(EVENT_SETTINGS_CHANGED, &saved);
                        windows::emit_runtime_snapshot(app_handle);
                    }
                }
            }
            "tray_settings" => {
                windows::show_main_window(app_handle);
                let _ = app_handle.emit(EVENT_NAVIGATE, "settings");
            }
            "tray_quit" => {
                let state = app_handle.state::<AppState>();
                state
                    .is_quitting
                    .store(true, std::sync::atomic::Ordering::SeqCst);
                state.shutdown_all();
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            #[cfg(not(target_os = "macos"))]
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                windows::toggle_main_window(tray.app_handle());
            }
            #[cfg(target_os = "macos")]
            {
                let _ = (tray, event, MouseButton::Left, MouseButtonState::Up);
            }
        });

    #[cfg(target_os = "macos")]
    let builder = builder.icon_as_template(true);

    let _tray = builder.build(app)?;
    Ok(())
}
