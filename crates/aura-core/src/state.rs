use crate::platform::PlatformInfo;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AssistantMode {
    #[default]
    Idle,
    Listening,
    Thinking,
    Speaking,
    Acting,
    Paused,
}

impl AssistantMode {
    pub fn label(self) -> &'static str {
        match self {
            Self::Idle => "Ready",
            Self::Listening => "Listening",
            Self::Thinking => "Thinking",
            Self::Speaking => "Speaking",
            Self::Acting => "Acting",
            Self::Paused => "Paused",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShortcutRegistrationStatus {
    pub id: String,
    pub label: String,
    pub accelerator: String,
    pub registered: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeSnapshot {
    pub assistant_mode: AssistantMode,
    pub main_visible: bool,
    pub main_maximized: bool,
    pub main_minimized: bool,
    pub orb_visible: bool,
    pub orb_always_on_top: bool,
    pub autostart_enabled: bool,
    pub shortcuts: Vec<ShortcutRegistrationStatus>,
    pub settings_path: String,
    pub platform: PlatformInfo,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assistant_mode_serializes_lowercase() {
        let json = serde_json::to_string(&AssistantMode::Thinking).unwrap();
        assert_eq!(json, "\"thinking\"");
        assert_eq!(AssistantMode::Idle.label(), "Ready");
    }
}
