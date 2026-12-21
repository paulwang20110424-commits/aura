use crate::agents::AgentPreferences;
use crate::automation::AutomationPreferences;
use crate::companion::CompanionPreferences;
use crate::mcp::McpPluginPreferences;
use crate::presence::{NotificationPreferences, OrbPositionPreset, OrbSize};
use crate::providers::{
    default_providers, validate_providers, ModelRoutingConfig, ProviderProfile,
};
use crate::vision::VisionPreferences;
use crate::voice::VoicePreferences;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use thiserror::Error;

pub const SETTINGS_SCHEMA_VERSION: u32 = 10;

#[derive(Debug, Error)]
pub enum SettingsError {
    #[error("I/O error accessing settings file {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: io::Error,
    },
    #[error("Failed to serialize or deserialize settings JSON: {0}")]
    Json(#[from] serde_json::Error),
    #[error("Invalid settings configuration: {0}")]
    Validation(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AccentPreset {
    #[default]
    Aurora,
    Sapphire,
    Graphite,
    Emerald,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SafetyPolicyTier {
    #[default]
    AskEveryTime,
    SessionScoped,
    ReadOnly,
}

fn default_quick_voice_shortcut() -> String {
    "Alt+Shift+V".to_string()
}

fn default_quick_screenshot_shortcut() -> String {
    "Alt+Shift+S".to_string()
}

fn default_toggle_mic_shortcut() -> String {
    "Alt+Shift+M".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShortcutConfig {
    pub toggle_orb: String,
    pub toggle_main: String,
    #[serde(default = "default_quick_voice_shortcut")]
    pub quick_voice: String,
    #[serde(default = "default_quick_screenshot_shortcut")]
    pub quick_screenshot: String,
    #[serde(default = "default_toggle_mic_shortcut")]
    pub toggle_mic: String,
}

impl Default for ShortcutConfig {
    fn default() -> Self {
        Self {
            toggle_orb: "Alt+Space".to_string(),
            toggle_main: "CommandOrControl+Shift+A".to_string(),
            quick_voice: default_quick_voice_shortcut(),
            quick_screenshot: default_quick_screenshot_shortcut(),
            toggle_mic: default_toggle_mic_shortcut(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WindowPreferences {
    pub orb_enabled: bool,
    pub orb_always_on_top: bool,
    #[serde(default)]
    pub main_always_on_top: bool,
    #[serde(default)]
    pub orb_size: OrbSize,
    #[serde(default)]
    pub orb_position_preset: OrbPositionPreset,
    #[serde(default)]
    pub orb_x: Option<f64>,
    #[serde(default)]
    pub orb_y: Option<f64>,
    pub close_to_tray: bool,
    pub show_in_dock: bool,
    pub launch_at_login: bool,
    pub confirm_on_quit: bool,
    pub start_minimized: bool,
    pub sidebar_compact: bool,
    pub reduce_motion: bool,
}

impl Default for WindowPreferences {
    fn default() -> Self {
        Self {
            orb_enabled: true,
            orb_always_on_top: true,
            main_always_on_top: false,
            orb_size: OrbSize::Standard,
            orb_position_preset: OrbPositionPreset::BottomRight,
            orb_x: None,
            orb_y: None,
            close_to_tray: true,
            show_in_dock: true,
            launch_at_login: false,
            confirm_on_quit: false,
            start_minimized: false,
            sidebar_compact: false,
            reduce_motion: false,
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_max_context_items() -> u8 {
    6
}

fn default_max_context_chars() -> usize {
    2400
}

fn default_min_relevance_score() -> f32 {
    0.18
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MemoryPreferences {
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub local_only: bool,
    pub retention_days: u32,
    #[serde(default = "default_true")]
    pub auto_retrieve: bool,
    #[serde(default = "default_true")]
    pub auto_summarize: bool,
    #[serde(default = "default_max_context_items")]
    pub max_context_items: u8,
    #[serde(default = "default_max_context_chars")]
    pub max_context_chars: usize,
    #[serde(default = "default_min_relevance_score")]
    pub min_relevance_score: f32,
}

impl Default for MemoryPreferences {
    fn default() -> Self {
        Self {
            enabled: true,
            local_only: true,
            retention_days: 90,
            auto_retrieve: true,
            auto_summarize: true,
            max_context_items: 6,
            max_context_chars: 2400,
            min_relevance_score: 0.18,
        }
    }
}

impl MemoryPreferences {
    pub fn validate(&self) -> Result<(), String> {
        if self.retention_days == 0 {
            return Err("memory.retention_days must be at least 1".to_string());
        }
        if !(1..=20).contains(&self.max_context_items) {
            return Err("memory.max_context_items must be between 1 and 20".to_string());
        }
        if !(400..=12_000).contains(&self.max_context_chars) {
            return Err("memory.max_context_chars must be between 400 and 12000".to_string());
        }
        if !(0.05..=0.95).contains(&self.min_relevance_score) {
            return Err("memory.min_relevance_score must be between 0.05 and 0.95".to_string());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuraSettings {
    pub schema_version: u32,
    pub theme: ThemeMode,
    pub accent: AccentPreset,
    pub safety_policy: SafetyPolicyTier,
    pub window: WindowPreferences,
    pub shortcuts: ShortcutConfig,
    pub memory: MemoryPreferences,
    pub active_provider_id: String,
    pub providers: Vec<ProviderProfile>,
    #[serde(default)]
    pub model_routing: ModelRoutingConfig,
    #[serde(default)]
    pub voice: VoicePreferences,
    #[serde(default)]
    pub vision: VisionPreferences,
    #[serde(default)]
    pub automation: AutomationPreferences,
    #[serde(default)]
    pub companion: CompanionPreferences,
    #[serde(default)]
    pub agents: AgentPreferences,
    #[serde(default)]
    pub mcp: McpPluginPreferences,
    #[serde(default)]
    pub notifications: NotificationPreferences,
}

impl Default for AuraSettings {
    fn default() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            theme: ThemeMode::System,
            accent: AccentPreset::Aurora,
            safety_policy: SafetyPolicyTier::AskEveryTime,
            window: WindowPreferences::default(),
            shortcuts: ShortcutConfig::default(),
            memory: MemoryPreferences::default(),
            active_provider_id: "ollama-local".to_string(),
            providers: default_providers(),
            model_routing: ModelRoutingConfig::default_local(),
            voice: VoicePreferences::default(),
            vision: VisionPreferences::default(),
            automation: AutomationPreferences::default(),
            companion: CompanionPreferences::default(),
            agents: AgentPreferences::default(),
            mcp: McpPluginPreferences::default(),
            notifications: NotificationPreferences::default(),
        }
    }
}

impl AuraSettings {
    pub fn validate(&self) -> Result<(), SettingsError> {
        if self.schema_version == 0 {
            return Err(SettingsError::Validation(
                "schema_version must be >= 1".to_string(),
            ));
        }
        crate::shortcuts::validate_shortcut_pair(
            &self.shortcuts.toggle_orb,
            &self.shortcuts.toggle_main,
        )
        .map_err(|e| SettingsError::Validation(e.to_string()))?;
        self.memory
            .validate()
            .map_err(SettingsError::Validation)?;
        validate_providers(&self.providers)
            .map_err(|e| SettingsError::Validation(e.to_string()))?;
        self.model_routing
            .validate(&self.providers)
            .map_err(|e| SettingsError::Validation(e.to_string()))?;
        self.voice
            .validate()
            .map_err(SettingsError::Validation)?;
        self.vision
            .validate()
            .map_err(SettingsError::Validation)?;
        self.automation
            .validate()
            .map_err(SettingsError::Validation)?;
        self.companion
            .validate()
            .map_err(SettingsError::Validation)?;
        self.agents
            .validate()
            .map_err(SettingsError::Validation)?;
        self.mcp
            .validate()
            .map_err(SettingsError::Validation)?;
        self.notifications
            .validate()
            .map_err(SettingsError::Validation)?;
        if let Some(x) = self.window.orb_x {
            if !x.is_finite() {
                return Err(SettingsError::Validation(
                    "window.orb_x must be a finite number.".to_string(),
                ));
            }
        }
        if let Some(y) = self.window.orb_y {
            if !y.is_finite() {
                return Err(SettingsError::Validation(
                    "window.orb_y must be a finite number.".to_string(),
                ));
            }
        }
        crate::shortcuts::validate_shortcut_bindings(&[
            ("toggle_orb", &self.shortcuts.toggle_orb),
            ("toggle_main", &self.shortcuts.toggle_main),
            ("quick_voice", &self.shortcuts.quick_voice),
            ("quick_screenshot", &self.shortcuts.quick_screenshot),
            ("toggle_mic", &self.shortcuts.toggle_mic),
            ("emergency_stop", &self.automation.emergency_stop_shortcut),
        ])
        .map_err(|e| SettingsError::Validation(e.to_string()))?;
        Ok(())
    }
}

/// Atomic JSON settings store located in the OS application config directory.
#[derive(Debug, Clone)]
pub struct SettingsStore {
    path: PathBuf,
}

impl SettingsStore {
    pub fn new(config_dir: impl Into<PathBuf>) -> Self {
        Self {
            path: config_dir.into().join("settings.json"),
        }
    }

    pub fn from_path(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Loads persisted settings. Creates defaults when missing and backs up
    /// unreadable/corrupt JSON to `settings.corrupt.json` before recovering.
    pub fn load_or_default(&self) -> Result<AuraSettings, SettingsError> {
        if !self.path.exists() {
            let defaults = AuraSettings::default();
            self.save(&defaults)?;
            return Ok(defaults);
        }

        let raw = fs::read_to_string(&self.path).map_err(|source| SettingsError::Io {
            path: self.path.clone(),
            source,
        })?;

        match serde_json::from_str::<AuraSettings>(&raw) {
            Ok(parsed) => {
                if parsed.validate().is_ok() {
                    Ok(parsed)
                } else {
                    self.backup_corrupt();
                    let defaults = AuraSettings::default();
                    self.save(&defaults)?;
                    Ok(defaults)
                }
            }
            Err(_) => {
                self.backup_corrupt();
                let defaults = AuraSettings::default();
                self.save(&defaults)?;
                Ok(defaults)
            }
        }
    }

    /// Writes settings atomically using a sibling temporary file + rename.
    pub fn save(&self, settings: &AuraSettings) -> Result<(), SettingsError> {
        settings.validate()?;

        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|source| SettingsError::Io {
                path: parent.to_path_buf(),
                source,
            })?;
        }

        let serialized = serde_json::to_string_pretty(settings)?;
        let tmp_path = self.path.with_extension("json.tmp");

        fs::write(&tmp_path, serialized).map_err(|source| SettingsError::Io {
            path: tmp_path.clone(),
            source,
        })?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if let Ok(meta) = fs::metadata(&tmp_path) {
                let mut perms = meta.permissions();
                perms.set_mode(0o600);
                let _ = fs::set_permissions(&tmp_path, perms);
            }
        }

        // On Windows, renaming over an existing file can fail in older std contexts;
        // remove existing file only if rename fails directly.
        if let Err(err) = fs::rename(&tmp_path, &self.path) {
            if self.path.exists() {
                let _ = fs::remove_file(&self.path);
                fs::rename(&tmp_path, &self.path).map_err(|source| SettingsError::Io {
                    path: self.path.clone(),
                    source,
                })?;
            } else {
                return Err(SettingsError::Io {
                    path: self.path.clone(),
                    source: err,
                });
            }
        }

        Ok(())
    }

    pub fn reset(&self) -> Result<AuraSettings, SettingsError> {
        let defaults = AuraSettings::default();
        self.save(&defaults)?;
        Ok(defaults)
    }

    fn backup_corrupt(&self) {
        let backup_path = self.path.with_file_name("settings.corrupt.json");
        let _ = fs::rename(&self.path, backup_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock")
            .as_nanos();
        std::env::temp_dir().join(format!("aura_core_test_{label}_{nanos}"))
    }

    #[test]
    fn default_settings_round_trip_json() {
        let defaults = AuraSettings::default();
        let json = serde_json::to_string_pretty(&defaults).expect("serialize");
        let parsed: AuraSettings = serde_json::from_str(&json).expect("deserialize");
        assert_eq!(defaults, parsed);
        assert_eq!(parsed.schema_version, SETTINGS_SCHEMA_VERSION);
        assert!(parsed.providers.iter().any(|p| p.id == "ollama-local"));
    }

    #[test]
    fn store_creates_saves_and_loads_atomically() {
        let dir = unique_temp_dir("atomic");
        let store = SettingsStore::new(&dir);

        let mut settings = store.load_or_default().expect("create default");
        assert!(store.path().exists());
        assert_eq!(settings.theme, ThemeMode::System);

        settings.theme = ThemeMode::Dark;
        settings.window.orb_always_on_top = false;
        settings.window.close_to_tray = false;
        store.save(&settings).expect("save updated settings");

        let reloaded = store.load_or_default().expect("reload");
        assert_eq!(reloaded.theme, ThemeMode::Dark);
        assert!(!reloaded.window.orb_always_on_top);
        assert!(!reloaded.window.close_to_tray);
        assert!(!store.path().with_extension("json.tmp").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn store_recovers_from_corrupt_json_with_backup() {
        let dir = unique_temp_dir("corrupt");
        fs::create_dir_all(&dir).expect("mkdir");
        let store = SettingsStore::new(&dir);
        fs::write(store.path(), "{ invalid json").expect("write corrupt");

        let recovered = store.load_or_default().expect("recover");
        assert_eq!(recovered, AuraSettings::default());
        assert!(dir.join("settings.corrupt.json").exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validation_rejects_duplicate_shortcuts() {
        let mut settings = AuraSettings::default();
        settings.shortcuts.toggle_main = settings.shortcuts.toggle_orb.clone();
        assert!(settings.validate().is_err());
    }

    #[test]
    fn upgrades_v1_settings_json_cleanly() {
        let v1_json = r#"{
            "schema_version": 1,
            "theme": "dark",
            "accent": "aurora",
            "safety_policy": "ask_every_time",
            "window": {
                "orb_enabled": true,
                "orb_always_on_top": true,
                "close_to_tray": true,
                "show_in_dock": true,
                "launch_at_login": false,
                "confirm_on_quit": false,
                "start_minimized": false,
                "sidebar_compact": false,
                "reduce_motion": false
            },
            "shortcuts": {
                "toggle_orb": "Alt+Space",
                "toggle_main": "CommandOrControl+Shift+A"
            },
            "memory": {
                "local_only": true,
                "retention_days": 90
            },
            "active_provider_id": "ollama-local",
            "providers": [
                {
                    "id": "ollama-local",
                    "name": "Ollama (Local)",
                    "kind": "ollama",
                    "base_url": "http://127.0.0.1:11434",
                    "default_model": "qwen3:4b",
                    "enabled": true
                }
            ]
        }"#;
        let parsed: AuraSettings = serde_json::from_str(v1_json).expect("parse v1");
        assert!(parsed.validate().is_ok());
        assert_eq!(parsed.providers[0].timeout_ms, 30_000);
        assert!(parsed.model_routing.routes.is_empty());
        assert_eq!(
            parsed.automation.emergency_stop_shortcut,
            "CommandOrControl+Shift+Escape"
        );
        assert_eq!(parsed.companion.listen_port, 48443);
        assert_eq!(parsed.agents.max_parallel_tasks, 2);
        assert!(parsed.memory.enabled);
        assert_eq!(parsed.memory.max_context_items, 6);
        assert!(parsed.mcp.require_approval_for_sensitive);
        assert!(parsed.notifications.enabled);
        assert_eq!(parsed.window.orb_size, OrbSize::Standard);
        assert_eq!(parsed.window.orb_position_preset, OrbPositionPreset::BottomRight);
        assert_eq!(parsed.shortcuts.quick_voice, "Alt+Shift+V");
        assert_eq!(parsed.shortcuts.quick_screenshot, "Alt+Shift+S");
        assert_eq!(parsed.shortcuts.toggle_mic, "Alt+Shift+M");
    }

    #[test]
    fn validation_rejects_emergency_stop_collision() {
        let mut settings = AuraSettings::default();
        settings.automation.emergency_stop_shortcut = settings.shortcuts.toggle_orb.clone();
        assert!(settings.validate().is_err());
    }
}
