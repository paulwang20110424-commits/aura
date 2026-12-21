use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum CompanionError {
    #[error("TLS identity error: {0}")]
    Tls(String),
    #[error("Pairing error: {0}")]
    Pairing(String),
    #[error("Authentication failed: {0}")]
    Unauthorized(String),
    #[error("Device not found: {0}")]
    DeviceNotFound(String),
    #[error("Device is not currently connected: {0}")]
    DeviceOffline(String),
    #[error("Gateway error: {0}")]
    Gateway(String),
    #[error("Cryptographic RNG failure: {0}")]
    Crypto(String),
    #[error("Invalid configuration: {0}")]
    InvalidConfig(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DevicePlatform {
    Ios,
    Android,
    #[default]
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum DeviceConnectionState {
    #[default]
    PairedOffline,
    Connected,
    StreamingCamera,
    PausedBackground,
    Revoked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum MobileAppLifecycle {
    #[default]
    Active,
    Inactive,
    Background,
}

/// Single-use, short-lived QR pairing offer issued by AURA Desktop.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PairingOffer {
    pub version: u8,
    pub pairing_id: String,
    pub pairing_secret: String,
    pub host: String,
    pub port: u16,
    pub cert_sha256: String,
    pub expires_at_ms: u64,
    pub pairing_uri: String,
}

/// Public metadata for a paired mobile device.
/// SECURITY: Never contains plaintext session tokens or pairing secrets.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PairedDeviceInfo {
    pub device_id: String,
    pub device_name: String,
    pub platform: DevicePlatform,
    pub paired_at_ms: u64,
    pub expires_at_ms: u64,
    pub last_seen_ms: u64,
    pub state: DeviceConnectionState,
    pub app_lifecycle: MobileAppLifecycle,
    pub revoked: bool,
    pub camera_streaming: bool,
    pub latency_ms: Option<u32>,
    pub bandwidth_kbps: Option<u32>,
    pub target_fps: Option<f32>,
    pub frames_received: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct BandwidthAllocation {
    pub target_fps: f32,
    pub max_dimension_px: u32,
    pub jpeg_quality: u8,
    pub max_kbps: u32,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompanionSnapshot {
    pub gateway_running: bool,
    pub listen_host: String,
    pub listen_port: u16,
    pub cert_sha256: String,
    pub active_pairing: Option<PairingOffer>,
    pub devices: Vec<PairedDeviceInfo>,
    pub active_camera_device_id: Option<String>,
    pub last_error: Option<String>,
}

/// Detects natural-language requests asking AURA to switch visual input
/// to the user's paired phone camera.
pub fn detect_use_phone_camera_intent(text: &str) -> bool {
    let lower = text.trim().to_ascii_lowercase();
    [
        "use my phone camera",
        "switch to phone camera",
        "switch to my phone camera",
        "use phone camera",
        "use mobile camera",
        "use my mobile camera",
    ]
    .iter()
    .any(|phrase| lower.contains(phrase))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_phone_camera_intents() {
        assert!(detect_use_phone_camera_intent("Use my phone camera."));
        assert!(detect_use_phone_camera_intent("Please switch to my phone camera right now"));
        assert!(detect_use_phone_camera_intent("use mobile camera"));
        assert!(!detect_use_phone_camera_intent("What is on my desk?"));
    }
}
