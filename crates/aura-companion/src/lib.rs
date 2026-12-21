//! `aura-companion` — Secure Mobile Companion Gateway for Project AURA (Phase 6).
//!
//! Architecture:
//! - `types`: Pairing offers, paired device metadata (never plaintext tokens),
//!   connection/lifecycle states, bandwidth allocations, and intent detection.
//! - `tls`: Persistent ECDSA P-256 self-signed TLS identity (`rcgen`) with
//!   SHA-256 certificate pinning fingerprint and LAN IP detection.
//! - `pairing`: CSPRNG single-use QR pairing tickets, SHA-256 hashed session
//!   tokens, constant-time verification (`subtle`), expiry, and revocation.
//! - `bandwidth`: Adaptive frame rate / resolution / JPEG quality controller
//!   respecting configured bandwidth budgets and mobile background suspension.
//! - `protocol`: Typed bidirectional JSON WebSocket messages shared with the
//!   React Native / Expo mobile companion app.
//! - `gateway`: `CompanionGateway` running a `wss://` listener, routing
//!   authorized mobile camera frames into `VisionEngine` and broadcasting
//!   remote task notifications.

pub mod bandwidth;
pub mod gateway;
pub mod pairing;
pub mod protocol;
pub mod tls;
pub mod types;

pub use bandwidth::AdaptiveBandwidthController;
pub use gateway::{CompanionEventCallback, CompanionGateway};
pub use pairing::{constant_time_eq, hash_token, PairingStore};
pub use protocol::{CompanionClientMessage, CompanionServerMessage};
pub use tls::{build_tls_acceptor, detect_lan_ipv4, load_or_create_tls_identity, TlsIdentity};
pub use types::{
    detect_use_phone_camera_intent, now_unix_ms, BandwidthAllocation, CompanionError,
    CompanionSnapshot, DeviceConnectionState, DevicePlatform, MobileAppLifecycle, PairedDeviceInfo,
    PairingOffer,
};
