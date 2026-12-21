#[cfg(target_os = "macos")]
use crate::state::AppState;
#[cfg(target_os = "macos")]
use crate::EVENT_NAVIGATE;
#[cfg(not(target_os = "macos"))]
use crate::windows;
#[cfg(target_os = "macos")]
use crate::windows;
#[cfg(target_os = "macos")]
use tauri::Emitter;
#[cfg(not(target_os = "macos"))]
use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri::Manager;
use tauri::{AppHandle, WebviewWindow};

#[cfg(target_os = "macos")]
use tauri::TitleBarStyle;

#[cfg(target_os = "macos")]
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};

/// Configures platform-native window chrome without breaking cross-platform APIs.
pub fn configure_main_window(window: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let _ = window.set_title_bar_style(TitleBarStyle::Overlay);
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = window.set_decorations(true);
    }
}

/// Applies Dock visibility on macOS (`Regular` vs `Accessory`) or taskbar skip on Win/Linux.
pub fn apply_dock_visibility(app: &AppHandle, visible: bool) {
    #[cfg(target_os = "macos")]
    {
        let policy = if visible {
            tauri::ActivationPolicy::Regular
        } else {
            tauri::ActivationPolicy::Accessory
        };
        if let Err(err) = app.set_activation_policy(policy) {
            tracing::warn!("Failed to update macOS Dock activation policy: {err}");
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        if let Some(main) = app.get_webview_window(windows::MAIN_WINDOW_LABEL) {
            if let Err(err) = main.set_skip_taskbar(!visible) {
                tracing::warn!("Failed to update taskbar visibility: {err}");
            }
        }
    }
}

/// Builds a functional macOS application menu bar with real actions (no dead items).
pub fn build_native_menu(app: &AppHandle) -> tauri::Result<()> {
    #[cfg(target_os = "macos")]
    {
        let open_item = MenuItemBuilder::with_id("menu_open_studio", "Open AURA Studio")
            .accelerator("CmdOrCtrl+Shift+A")
            .build(app)?;
        let orb_item = MenuItemBuilder::with_id("menu_toggle_orb", "Toggle Floating Orb")
            .accelerator("Alt+Space")
            .build(app)?;
        let settings_item = MenuItemBuilder::with_id("menu_settings", "Settings…")
            .accelerator("CmdOrCtrl+,")
            .build(app)?;
        let quit_item = MenuItemBuilder::with_id("menu_quit", "Quit AURA")
            .accelerator("CmdOrCtrl+Q")
            .build(app)?;

        let app_submenu = SubmenuBuilder::new(app, "AURA")
            .item(&PredefinedMenuItem::about(app, Some("About AURA"), None)?)
            .separator()
            .item(&settings_item)
            .separator()
            .item(&PredefinedMenuItem::hide(app, None)?)
            .item(&PredefinedMenuItem::hide_others(app, None)?)
            .item(&PredefinedMenuItem::show_all(app, None)?)
            .separator()
            .item(&quit_item)
            .build()?;

        let edit_submenu = SubmenuBuilder::new(app, "Edit")
            .item(&PredefinedMenuItem::undo(app, None)?)
            .item(&PredefinedMenuItem::redo(app, None)?)
            .separator()
            .item(&PredefinedMenuItem::cut(app, None)?)
            .item(&PredefinedMenuItem::copy(app, None)?)
            .item(&PredefinedMenuItem::paste(app, None)?)
            .item(&PredefinedMenuItem::select_all(app, None)?)
            .build()?;

        let window_submenu = SubmenuBuilder::new(app, "Window")
            .item(&open_item)
            .item(&orb_item)
            .separator()
            .item(&PredefinedMenuItem::minimize(app, None)?)
            .item(&PredefinedMenuItem::maximize(app, None)?)
            .separator()
            .item(&PredefinedMenuItem::close_window(app, None)?)
            .build()?;

        let menu = MenuBuilder::new(app)
            .items(&[&app_submenu, &edit_submenu, &window_submenu])
            .build()?;

        app.set_menu(menu)?;

        app.on_menu_event(move |app_handle, event| match event.id().as_ref() {
            "menu_open_studio" => windows::show_main_window(app_handle),
            "menu_toggle_orb" => {
                let _ = windows::toggle_orb_window(app_handle);
            }
            "menu_settings" => {
                windows::show_main_window(app_handle);
                let _ = app_handle.emit(EVENT_NAVIGATE, "settings");
            }
            "menu_quit" => {
                let state = app_handle.state::<AppState>();
                state
                    .is_quitting
                    .store(true, std::sync::atomic::Ordering::SeqCst);
                state.shutdown_all();
                app_handle.exit(0);
            }
            _ => {}
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
    }

    Ok(())
}
