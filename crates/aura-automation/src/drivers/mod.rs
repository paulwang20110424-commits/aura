pub mod filesystem;
#[cfg(target_os = "linux")]
pub mod linux;
#[cfg(target_os = "macos")]
pub mod macos;
#[cfg(target_os = "windows")]
pub mod windows;

use crate::types::{AutomationError, UiElementNode, WindowInfo};
use async_trait::async_trait;

pub use filesystem::{
    create_folder, delete_path_guarded, expand_user_path, organize_folder, search_files,
    OrganizeResult,
};

#[derive(Debug, Clone)]
pub struct DriverCapabilities {
    pub driver_name: String,
    pub display_server: Option<String>,
    pub accessibility_granted: bool,
    pub input_control_available: bool,
    pub platform_guidance: Vec<String>,
    pub limitations: Vec<String>,
}

/// Cross-platform native desktop automation interface.
#[async_trait]
pub trait DesktopDriver: Send + Sync {
    async fn capabilities(&self) -> DriverCapabilities;
    async fn launch_app(&self, app_name: &str) -> Result<String, AutomationError>;
    async fn focus_app(&self, app_name: &str) -> Result<(), AutomationError>;
    async fn open_path(&self, resolved_path: &str) -> Result<(), AutomationError>;
    async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError>;
    async fn inspect_ui_tree(&self, app_name: &str) -> Result<Vec<UiElementNode>, AutomationError>;
    async fn click_point(&self, x: i32, y: i32, button: &str) -> Result<(), AutomationError>;
    async fn scroll(&self, delta_x: i32, delta_y: i32) -> Result<(), AutomationError>;
    async fn type_text(&self, text: &str) -> Result<(), AutomationError>;
    async fn press_key(&self, key: &str, modifiers: &[String]) -> Result<(), AutomationError>;
}

pub fn native_driver() -> Box<dyn DesktopDriver> {
    #[cfg(target_os = "macos")]
    {
        Box::new(macos::MacOsDriver)
    }
    #[cfg(target_os = "windows")]
    {
        Box::new(windows::WindowsDriver)
    }
    #[cfg(target_os = "linux")]
    {
        Box::new(linux::LinuxDriver)
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        Box::new(FallbackDriver)
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
struct FallbackDriver;

#[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
#[async_trait]
impl DesktopDriver for FallbackDriver {
    async fn capabilities(&self) -> DriverCapabilities {
        DriverCapabilities {
            driver_name: "unsupported".to_string(),
            display_server: None,
            accessibility_granted: false,
            input_control_available: false,
            platform_guidance: vec!["This OS does not have a native desktop driver yet.".to_string()],
            limitations: vec!["Only filesystem and Playwright browser tasks may be available.".to_string()],
        }
    }
    async fn launch_app(&self, _: &str) -> Result<String, AutomationError> {
        Err(AutomationError::Unsupported("launch_app not supported on this OS".into()))
    }
    async fn focus_app(&self, _: &str) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("focus_app not supported on this OS".into()))
    }
    async fn open_path(&self, _: &str) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("open_path not supported on this OS".into()))
    }
    async fn list_windows(&self) -> Result<Vec<WindowInfo>, AutomationError> {
        Ok(Vec::new())
    }
    async fn inspect_ui_tree(&self, _: &str) -> Result<Vec<UiElementNode>, AutomationError> {
        Ok(Vec::new())
    }
    async fn click_point(&self, _: i32, _: i32, _: &str) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("click_point not supported on this OS".into()))
    }
    async fn scroll(&self, _: i32, _: i32) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("scroll not supported on this OS".into()))
    }
    async fn type_text(&self, _: &str) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("type_text not supported on this OS".into()))
    }
    async fn press_key(&self, _: &str, _: &[String]) -> Result<(), AutomationError> {
        Err(AutomationError::Unsupported("press_key not supported on this OS".into()))
    }
}
