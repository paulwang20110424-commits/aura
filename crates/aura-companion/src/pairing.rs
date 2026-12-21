use crate::types::{
    now_unix_ms, CompanionError, DeviceConnectionState, DevicePlatform, MobileAppLifecycle,
    PairedDeviceInfo, PairingOffer,
};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use subtle::ConstantTimeEq;
use url::form_urlencoded;

/// Generates `byte_len` cryptographically secure random bytes using OS entropy.
fn random_bytes(byte_len: usize) -> Result<Vec<u8>, CompanionError> {
    let mut buf = vec![0u8; byte_len];
    getrandom::getrandom(&mut buf).map_err(|e| CompanionError::Crypto(e.to_string()))?;
    Ok(buf)
}

fn random_token_url_safe(byte_len: usize) -> Result<String, CompanionError> {
    Ok(URL_SAFE_NO_PAD.encode(random_bytes(byte_len)?))
}

fn random_hex(byte_len: usize) -> Result<String, CompanionError> {
    let bytes = random_bytes(byte_len)?;
    let mut out = String::with_capacity(byte_len * 2);
    for b in bytes {
        out.push_str(&format!("{b:02x}"));
    }
    Ok(out)
}

/// Computes lowercase hex SHA-256 hash for storing session tokens securely
/// without retaining plaintext secrets in memory longer than the pairing exchange.
pub fn hash_token(token: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(token.as_bytes());
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for b in digest {
        out.push_str(&format!("{b:02x}"));
    }
    out
}

/// Constant-time comparison protecting pairing secrets and session token hashes
/// against timing side-channels.
pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    bool::from(ab.ct_eq(bb))
}

#[derive(Debug, Clone)]
struct ActiveTicket {
    offer: PairingOffer,
    secret_sha256: String,
    consumed: bool,
}

#[derive(Debug, Clone)]
struct StoredDevice {
    info: PairedDeviceInfo,
    token_sha256: String,
}

/// Manages single-use QR pairing tickets, SHA-256 hashed session tokens,
/// expiration checks, and device revocation.
#[derive(Debug, Default)]
pub struct PairingStore {
    active_ticket: Option<ActiveTicket>,
    devices: HashMap<String, StoredDevice>,
}

impl PairingStore {
    pub fn new() -> Self {
        Self::default()
    }

    /// Creates a new single-use QR pairing offer replacing any prior unconsumed offer.
    pub fn create_offer(
        &mut self,
        host: &str,
        port: u16,
        cert_sha256: &str,
        ttl_secs: u64,
        now_ms: u64,
    ) -> Result<PairingOffer, CompanionError> {
        let pairing_id = format!("pair-{}", random_hex(8)?);
        let pairing_secret = random_token_url_safe(32)?;
        let expires_at_ms = now_ms.saturating_add(ttl_secs.saturating_mul(1000));

        let query = form_urlencoded::Serializer::new(String::new())
            .append_pair("id", &pairing_id)
            .append_pair("secret", &pairing_secret)
            .append_pair("host", host)
            .append_pair("port", &port.to_string())
            .append_pair("fp", cert_sha256)
            .append_pair("exp", &expires_at_ms.to_string())
            .finish();
        let pairing_uri = format!("aura-pair://v1?{query}");

        let offer = PairingOffer {
            version: 1,
            pairing_id,
            pairing_secret: pairing_secret.clone(),
            host: host.to_string(),
            port,
            cert_sha256: cert_sha256.to_ascii_lowercase(),
            expires_at_ms,
            pairing_uri,
        };

        self.active_ticket = Some(ActiveTicket {
            offer: offer.clone(),
            secret_sha256: hash_token(&pairing_secret),
            consumed: false,
        });

        Ok(offer)
    }

    pub fn active_offer(&self, now_ms: u64) -> Option<PairingOffer> {
        let ticket = self.active_ticket.as_ref()?;
        if ticket.consumed || now_ms >= ticket.offer.expires_at_ms {
            return None;
        }
        Some(ticket.offer.clone())
    }

    /// Atomically exchanges a valid, unexpired, unused QR pairing ticket for a
    /// long-lived session token (returned plaintext ONCE; only its SHA-256 hash is kept).
    pub fn exchange_pairing(
        &mut self,
        pairing_id: &str,
        pairing_secret: &str,
        device_name: &str,
        platform: DevicePlatform,
        session_ttl_hours: u32,
        now_ms: u64,
    ) -> Result<(PairedDeviceInfo, String), CompanionError> {
        let ticket = self
            .active_ticket
            .as_mut()
            .ok_or_else(|| CompanionError::Pairing("No active pairing offer exists.".to_string()))?;

        if ticket.consumed {
            return Err(CompanionError::Pairing(
                "Pairing offer has already been used. Generate a new QR code.".to_string(),
            ));
        }
        if now_ms >= ticket.offer.expires_at_ms {
            ticket.consumed = true;
            return Err(CompanionError::Pairing(
                "Pairing offer has expired. Generate a new QR code.".to_string(),
            ));
        }
        if !constant_time_eq(&ticket.offer.pairing_id, pairing_id.trim())
            || !constant_time_eq(&ticket.secret_sha256, &hash_token(pairing_secret.trim()))
        {
            return Err(CompanionError::Unauthorized(
                "Invalid pairing ID or secret.".to_string(),
            ));
        }

        // Single-use consumption prevents replay attacks.
        ticket.consumed = true;

        let device_id = format!("mob-{}", random_hex(8)?);
        let raw_session_token = random_token_url_safe(32)?;
        let token_sha256 = hash_token(&raw_session_token);
        let session_ttl_ms = (session_ttl_hours as u64).saturating_mul(3_600_000);
        let clean_name = if device_name.trim().is_empty() {
            "AURA Mobile Device".to_string()
        } else {
            device_name.trim().chars().take(64).collect()
        };

        let info = PairedDeviceInfo {
            device_id: device_id.clone(),
            device_name: clean_name,
            platform,
            paired_at_ms: now_ms,
            expires_at_ms: now_ms.saturating_add(session_ttl_ms),
            last_seen_ms: now_ms,
            state: DeviceConnectionState::Connected,
            app_lifecycle: MobileAppLifecycle::Active,
            revoked: false,
            camera_streaming: false,
            latency_ms: None,
            bandwidth_kbps: None,
            target_fps: None,
            frames_received: 0,
        };

        self.devices.insert(
            device_id,
            StoredDevice {
                info: info.clone(),
                token_sha256,
            },
        );

        Ok((info, raw_session_token))
    }

    pub fn authenticate_session(
        &mut self,
        device_id: &str,
        session_token: &str,
        now_ms: u64,
    ) -> Result<PairedDeviceInfo, CompanionError> {
        let entry = self
            .devices
            .get_mut(device_id)
            .ok_or_else(|| CompanionError::Unauthorized("Unknown device ID.".to_string()))?;

        if entry.info.revoked {
            return Err(CompanionError::Unauthorized(
                "This device pairing has been revoked.".to_string(),
            ));
        }
        if now_ms >= entry.info.expires_at_ms {
            return Err(CompanionError::Unauthorized(
                "Session token has expired. Pair again via QR code.".to_string(),
            ));
        }
        if !constant_time_eq(&entry.token_sha256, &hash_token(session_token.trim())) {
            return Err(CompanionError::Unauthorized(
                "Invalid session token.".to_string(),
            ));
        }

        entry.info.last_seen_ms = now_ms;
        entry.info.state = DeviceConnectionState::Connected;
        Ok(entry.info.clone())
    }

    pub fn get_device(&self, device_id: &str) -> Option<&PairedDeviceInfo> {
        self.devices.get(device_id).map(|d| &d.info)
    }

    pub fn get_device_mut(&mut self, device_id: &str) -> Option<&mut PairedDeviceInfo> {
        self.devices.get_mut(device_id).map(|d| &mut d.info)
    }

    pub fn list_devices(&self) -> Vec<PairedDeviceInfo> {
        let mut out: Vec<PairedDeviceInfo> =
            self.devices.values().map(|d| d.info.clone()).collect();
        out.sort_by(|a, b| b.paired_at_ms.cmp(&a.paired_at_ms));
        out
    }

    pub fn revoke_device(&mut self, device_id: &str) -> Result<PairedDeviceInfo, CompanionError> {
        let entry = self
            .devices
            .get_mut(device_id)
            .ok_or_else(|| CompanionError::DeviceNotFound(device_id.to_string()))?;
        entry.info.revoked = true;
        entry.info.camera_streaming = false;
        entry.info.state = DeviceConnectionState::Revoked;
        entry.token_sha256.clear();
        Ok(entry.info.clone())
    }

    pub fn remove_device(&mut self, device_id: &str) -> bool {
        self.devices.remove(device_id).is_some()
    }

    pub fn mark_disconnected(&mut self, device_id: &str) {
        if let Some(entry) = self.devices.get_mut(device_id) {
            entry.info.camera_streaming = false;
            if !entry.info.revoked {
                entry.info.state = DeviceConnectionState::PairedOffline;
            }
            entry.info.last_seen_ms = now_unix_ms();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FP: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    #[test]
    fn valid_pairing_roundtrip_and_single_use_replay_blocked() {
        let mut store = PairingStore::new();
        let now = 1_000_000u64;
        let offer = store.create_offer("192.168.1.10", 48443, FP, 300, now).unwrap();
        assert!(offer.pairing_uri.starts_with("aura-pair://v1?"));

        let (device, token) = store
            .exchange_pairing(
                &offer.pairing_id,
                &offer.pairing_secret,
                "iPhone 15 Pro",
                DevicePlatform::Ios,
                168,
                now + 5_000,
            )
            .unwrap();
        assert_eq!(device.device_name, "iPhone 15 Pro");
        assert!(!token.is_empty());

        // Replaying the same ticket must fail
        let replay = store.exchange_pairing(
            &offer.pairing_id,
            &offer.pairing_secret,
            "Attacker",
            DevicePlatform::Android,
            168,
            now + 6_000,
        );
        assert!(replay.is_err());

        // Valid token authenticates; wrong token fails
        assert!(store.authenticate_session(&device.device_id, &token, now + 10_000).is_ok());
        assert!(store.authenticate_session(&device.device_id, "wrong-token", now + 10_000).is_err());
    }

    #[test]
    fn rejects_expired_offer_wrong_secret_and_revoked_device() {
        let mut store = PairingStore::new();
        let now = 2_000_000u64;
        let offer = store.create_offer("192.168.1.10", 48443, FP, 60, now).unwrap();

        // Wrong secret
        assert!(store
            .exchange_pairing(&offer.pairing_id, "bad", "Phone", DevicePlatform::Ios, 24, now + 100)
            .is_err());

        // Expired offer
        assert!(store
            .exchange_pairing(
                &offer.pairing_id,
                &offer.pairing_secret,
                "Phone",
                DevicePlatform::Ios,
                24,
                now + 61_000
            )
            .is_err());

        // Fresh pair, then expire session, then revoke
        let offer2 = store.create_offer("192.168.1.10", 48443, FP, 60, now + 70_000).unwrap();
        let (dev, tok) = store
            .exchange_pairing(
                &offer2.pairing_id,
                &offer2.pairing_secret,
                "Pixel",
                DevicePlatform::Android,
                1,
                now + 71_000,
            )
            .unwrap();

        assert!(store
            .authenticate_session(&dev.device_id, &tok, now + 71_000 + 3_700_000)
            .is_err());

        store.revoke_device(&dev.device_id).unwrap();
        assert!(store
            .authenticate_session(&dev.device_id, &tok, now + 72_000)
            .is_err());
    }
}
