use serde::{Deserialize, Serialize};

pub const DEFAULT_COMPANION_PORT: u16 = 48443;
pub const MIN_COMPANION_PORT: u16 = 1024;
pub const DEFAULT_PAIRING_TTL_SECS: u64 = 300;
pub const MIN_PAIRING_TTL_SECS: u64 = 60;
pub const MAX_PAIRING_TTL_SECS: u64 = 600;
pub const DEFAULT_SESSION_TTL_HOURS: u32 = 168;
pub const MIN_SESSION_TTL_HOURS: u32 = 1;
pub const MAX_SESSION_TTL_HOURS: u32 = 720;
pub const DEFAULT_MAX_BANDWIDTH_KBPS: u32 = 450;
pub const MIN_BANDWIDTH_KBPS: u32 = 100;
pub const MAX_BANDWIDTH_KBPS: u32 = 2500;

fn default_port() -> u16 {
    DEFAULT_COMPANION_PORT
}

fn default_pairing_ttl_secs() -> u64 {
    DEFAULT_PAIRING_TTL_SECS
}

fn default_session_ttl_hours() -> u32 {
    DEFAULT_SESSION_TTL_HOURS
}

fn default_max_bandwidth_kbps() -> u32 {
    DEFAULT_MAX_BANDWIDTH_KBPS
}

fn default_true() -> bool {
    true
}

/// Persistent configuration for the AURA Mobile Companion Gateway (Phase 6).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompanionPreferences {
    /// Whether the TLS WebSocket companion gateway starts automatically.
    #[serde(default)]
    pub enabled: bool,
    /// Local TCP port used by the `wss://` companion gateway listener.
    #[serde(default = "default_port")]
    pub listen_port: u16,
    /// Lifetime in seconds for single-use QR pairing offers (60–600).
    #[serde(default = "default_pairing_ttl_secs")]
    pub pairing_ttl_secs: u64,
    /// Lifetime in hours for authenticated mobile session tokens (1–720).
    #[serde(default = "default_session_ttl_hours")]
    pub session_ttl_hours: u32,
    /// Target maximum video frame bitrate for adaptive mobile camera streaming (100–2500 kbps).
    #[serde(default = "default_max_bandwidth_kbps")]
    pub max_bandwidth_kbps: u32,
    /// Allow paired mobile devices to send voice audio to Desktop AURA.
    #[serde(default = "default_true")]
    pub allow_voice_input: bool,
    /// Forward task lifecycle and approval notifications to paired devices.
    #[serde(default = "default_true")]
    pub allow_task_notifications: bool,
    /// Optional preferred paired mobile camera device ID (`companion:<device_id>`).
    #[serde(default)]
    pub preferred_camera_device_id: Option<String>,
}

impl Default for CompanionPreferences {
    fn default() -> Self {
        Self {
            enabled: false,
            listen_port: DEFAULT_COMPANION_PORT,
            pairing_ttl_secs: DEFAULT_PAIRING_TTL_SECS,
            session_ttl_hours: DEFAULT_SESSION_TTL_HOURS,
            max_bandwidth_kbps: DEFAULT_MAX_BANDWIDTH_KBPS,
            allow_voice_input: true,
            allow_task_notifications: true,
            preferred_camera_device_id: None,
        }
    }
}

impl CompanionPreferences {
    pub fn validate(&self) -> Result<(), String> {
        if self.listen_port < MIN_COMPANION_PORT {
            return Err(format!(
                "companion.listen_port must be >= {MIN_COMPANION_PORT} (got {})",
                self.listen_port
            ));
        }
        if !(MIN_PAIRING_TTL_SECS..=MAX_PAIRING_TTL_SECS).contains(&self.pairing_ttl_secs) {
            return Err(format!(
                "companion.pairing_ttl_secs must be between {MIN_PAIRING_TTL_SECS} and {MAX_PAIRING_TTL_SECS}"
            ));
        }
        if !(MIN_SESSION_TTL_HOURS..=MAX_SESSION_TTL_HOURS).contains(&self.session_ttl_hours) {
            return Err(format!(
                "companion.session_ttl_hours must be between {MIN_SESSION_TTL_HOURS} and {MAX_SESSION_TTL_HOURS}"
            ));
        }
        if !(MIN_BANDWIDTH_KBPS..=MAX_BANDWIDTH_KBPS).contains(&self.max_bandwidth_kbps) {
            return Err(format!(
                "companion.max_bandwidth_kbps must be between {MIN_BANDWIDTH_KBPS} and {MAX_BANDWIDTH_KBPS}"
            ));
        }
        if let Some(ref cam) = self.preferred_camera_device_id {
            if cam.trim().is_empty() {
                return Err(
                    "companion.preferred_camera_device_id must not be blank when set".to_string(),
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
    fn default_companion_preferences_are_valid() {
        let prefs = CompanionPreferences::default();
        assert!(prefs.validate().is_ok());
        assert!(!prefs.enabled);
        assert_eq!(prefs.listen_port, DEFAULT_COMPANION_PORT);
        assert_eq!(prefs.pairing_ttl_secs, DEFAULT_PAIRING_TTL_SECS);
        assert_eq!(prefs.session_ttl_hours, DEFAULT_SESSION_TTL_HOURS);
        assert_eq!(prefs.max_bandwidth_kbps, DEFAULT_MAX_BANDWIDTH_KBPS);
    }

    #[test]
    fn rejects_out_of_range_companion_preferences() {
        let mut prefs = CompanionPreferences::default();
        prefs.listen_port = 80;
        assert!(prefs.validate().is_err());

        prefs = CompanionPreferences::default();
        prefs.pairing_ttl_secs = 30;
        assert!(prefs.validate().is_err());
        prefs.pairing_ttl_secs = 900;
        assert!(prefs.validate().is_err());

        prefs = CompanionPreferences::default();
        prefs.session_ttl_hours = 0;
        assert!(prefs.validate().is_err());
        prefs.session_ttl_hours = 1000;
        assert!(prefs.validate().is_err());

        prefs = CompanionPreferences::default();
        prefs.max_bandwidth_kbps = 50;
        assert!(prefs.validate().is_err());
        prefs.max_bandwidth_kbps = 5000;
        assert!(prefs.validate().is_err());

        prefs = CompanionPreferences::default();
        prefs.preferred_camera_device_id = Some("   ".to_string());
        assert!(prefs.validate().is_err());
    }
}
