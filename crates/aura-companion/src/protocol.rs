use crate::types::{
    BandwidthAllocation, DevicePlatform, MobileAppLifecycle, PairedDeviceInfo,
};
use aura_automation::TaskStatus;
use serde::{Deserialize, Serialize};

/// Messages sent from the React Native / Expo mobile companion app to AURA Desktop.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CompanionClientMessage {
    PairRequest {
        pairing_id: String,
        pairing_secret: String,
        device_name: String,
        platform: DevicePlatform,
    },
    Auth {
        device_id: String,
        session_token: String,
    },
    Heartbeat {
        client_ts_ms: u64,
        app_lifecycle: MobileAppLifecycle,
    },
    CameraFrame {
        data_base64: String,
        width: u32,
        height: u32,
        captured_at_ms: u64,
    },
    CameraStill {
        data_base64: String,
        label: Option<String>,
        captured_at_ms: u64,
    },
    CameraState {
        streaming: bool,
        app_lifecycle: MobileAppLifecycle,
        reason: Option<String>,
    },
    VoiceAudio {
        data_base64: String,
        mime_type: String,
        transcript_hint: Option<String>,
    },
    VoiceInterrupt,
    TaskApproval {
        approval_id: String,
        decision: String,
    },
    EmergencyStop,
    Disconnect {
        revoke: bool,
    },
}

/// Messages sent from AURA Desktop to the mobile companion app.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum CompanionServerMessage {
    PairResult {
        ok: bool,
        device: Option<PairedDeviceInfo>,
        session_token: Option<String>,
        error: Option<String>,
    },
    AuthResult {
        ok: bool,
        device: Option<PairedDeviceInfo>,
        allocation: Option<BandwidthAllocation>,
        error: Option<String>,
    },
    HeartbeatAck {
        client_ts_ms: u64,
        server_ts_ms: u64,
    },
    CameraCommand {
        action: String,
        allocation: Option<BandwidthAllocation>,
    },
    BandwidthHint {
        allocation: BandwidthAllocation,
    },
    VoiceReply {
        text: String,
        state: String,
    },
    TaskNotification {
        task_id: Option<String>,
        goal: Option<String>,
        status: TaskStatus,
        operation: Option<String>,
        approval_id: Option<String>,
        approval_summary: Option<String>,
        timestamp_ms: u64,
    },
    Revoked {
        reason: String,
    },
}
