use serde::{Deserialize, Serialize};

/// Logical floating orb window sizes supported across macOS, Windows, and Linux.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum OrbSize {
    Compact,
    #[default]
    Standard,
    Large,
}

impl OrbSize {
    pub const fn window_px(self) -> f64 {
        match self {
            Self::Compact => 220.0,
            Self::Standard => 276.0,
            Self::Large => 332.0,
        }
    }
}

/// Screen anchor preset for the floating assistant orb.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum OrbPositionPreset {
    #[default]
    BottomRight,
    BottomLeft,
    TopRight,
    TopLeft,
    Custom,
}

/// Severity levels for persistent desktop task notifications.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NotificationSeverity {
    #[default]
    Info,
    Success,
    Warning,
    Error,
}

/// A persistent desktop notification surfaced in Studio and optionally on the floating orb.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DesktopNotification {
    pub id: String,
    pub title: String,
    pub body: String,
    pub severity: NotificationSeverity,
    pub source: String,
    #[serde(default)]
    pub action_section: Option<String>,
    #[serde(default = "default_true")]
    pub persistent: bool,
    #[serde(default)]
    pub dismissed: bool,
    pub created_at_ms: u64,
}

fn default_true() -> bool {
    true
}

/// Preferences governing persistent background task notifications.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NotificationPreferences {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub notify_task_complete: bool,
    #[serde(default = "default_true")]
    pub notify_task_failed: bool,
    #[serde(default = "default_true")]
    pub notify_approval_required: bool,
    #[serde(default = "default_true")]
    pub persist_until_dismissed: bool,
    #[serde(default = "default_true")]
    pub show_on_orb: bool,
}

impl Default for NotificationPreferences {
    fn default() -> Self {
        Self {
            enabled: true,
            notify_task_complete: true,
            notify_task_failed: true,
            notify_approval_required: true,
            persist_until_dismissed: true,
            show_on_orb: true,
        }
    }
}

impl NotificationPreferences {
    pub fn validate(&self) -> Result<(), String> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orb_size_window_px_scales_cleanly() {
        assert_eq!(OrbSize::Compact.window_px(), 220.0);
        assert_eq!(OrbSize::Standard.window_px(), 276.0);
        assert_eq!(OrbSize::Large.window_px(), 332.0);
    }

    #[test]
    fn presence_types_round_trip_serde() {
        let notif = DesktopNotification {
            id: "n-1".into(),
            title: "Task Completed".into(),
            body: "Organized Downloads folder.".into(),
            severity: NotificationSeverity::Success,
            source: "computer_use".into(),
            action_section: Some("tasks".into()),
            persistent: true,
            dismissed: false,
            created_at_ms: 12345,
        };
        let json = serde_json::to_string(&notif).unwrap();
        let decoded: DesktopNotification = serde_json::from_str(&json).unwrap();
        assert_eq!(decoded, notif);
        assert!(NotificationPreferences::default().validate().is_ok());
        assert_eq!(
            serde_json::from_str::<OrbPositionPreset>("\"top_left\"").unwrap(),
            OrbPositionPreset::TopLeft
        );
    }
}
