use crate::shortcuts::validate_shortcut;
use serde::{Deserialize, Serialize};

pub const DEFAULT_EMERGENCY_STOP_SHORTCUT: &str = "CommandOrControl+Shift+Escape";
pub const DEFAULT_MAX_STEPS_PER_TASK: u32 = 25;
pub const MIN_MAX_STEPS_PER_TASK: u32 = 1;
pub const MAX_MAX_STEPS_PER_TASK: u32 = 100;

fn default_emergency_stop_shortcut() -> String {
    DEFAULT_EMERGENCY_STOP_SHORTCUT.to_string()
}

fn default_true() -> bool {
    true
}

fn default_max_steps_per_task() -> u32 {
    DEFAULT_MAX_STEPS_PER_TASK
}

/// Persistent preferences for the Native Computer Use Engine (Phase 5).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutomationPreferences {
    /// Global accelerator that triggers immediate emergency stop for active tasks.
    #[serde(default = "default_emergency_stop_shortcut")]
    pub emergency_stop_shortcut: String,
    /// When true, captures a verification screenshot after significant UI actions
    /// when screen recording permission is granted.
    #[serde(default = "default_true")]
    pub capture_verification_screenshots: bool,
    /// Upper bound on loop iterations per autonomous task before pausing/stopping.
    #[serde(default = "default_max_steps_per_task")]
    pub max_steps_per_task: u32,
    /// Run Playwright browser automation in headless mode. Defaults to false so
    /// the user can always visually observe browser actions.
    #[serde(default)]
    pub browser_headless: bool,
    /// Optional explicit path to a Chrome/Chromium executable for Playwright.
    #[serde(default)]
    pub browser_executable_path: Option<String>,
}

impl Default for AutomationPreferences {
    fn default() -> Self {
        Self {
            emergency_stop_shortcut: default_emergency_stop_shortcut(),
            capture_verification_screenshots: true,
            max_steps_per_task: DEFAULT_MAX_STEPS_PER_TASK,
            browser_headless: false,
            browser_executable_path: None,
        }
    }
}

impl AutomationPreferences {
    pub fn validate(&self) -> Result<(), String> {
        validate_shortcut(&self.emergency_stop_shortcut)
            .map_err(|e| format!("automation.emergency_stop_shortcut: {e}"))?;
        if !(MIN_MAX_STEPS_PER_TASK..=MAX_MAX_STEPS_PER_TASK).contains(&self.max_steps_per_task) {
            return Err(format!(
                "automation.max_steps_per_task must be between {MIN_MAX_STEPS_PER_TASK} and {MAX_MAX_STEPS_PER_TASK}"
            ));
        }
        if let Some(ref exe) = self.browser_executable_path {
            if exe.trim().is_empty() {
                return Err(
                    "automation.browser_executable_path must not be blank when set".to_string(),
                );
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_preferences_are_valid() {
        let prefs = AutomationPreferences::default();
        assert!(prefs.validate().is_ok());
        assert_eq!(prefs.emergency_stop_shortcut, DEFAULT_EMERGENCY_STOP_SHORTCUT);
        assert!(prefs.capture_verification_screenshots);
        assert!(!prefs.browser_headless);
    }

    #[test]
    fn rejects_invalid_step_bounds_or_shortcut() {
        let mut prefs = AutomationPreferences::default();
        prefs.max_steps_per_task = 0;
        assert!(prefs.validate().is_err());

        prefs.max_steps_per_task = 101;
        assert!(prefs.validate().is_err());

        prefs.max_steps_per_task = 25;
        prefs.emergency_stop_shortcut = "Escape".to_string();
        assert!(prefs.validate().is_err());

        prefs.emergency_stop_shortcut = DEFAULT_EMERGENCY_STOP_SHORTCUT.to_string();
        prefs.browser_executable_path = Some("   ".to_string());
        assert!(prefs.validate().is_err());
    }
}
