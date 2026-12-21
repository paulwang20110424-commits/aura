use aura_providers::ImageAttachment;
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
pub enum VisionError {
    #[error("Image processing error: {0}")]
    Image(String),
    #[error("Screen capture error: {0}")]
    ScreenCapture(String),
    #[error("Camera error: {0}")]
    Camera(String),
    #[error("Vision provider error: {0}")]
    Provider(String),
    #[error("No visual context available. Capture a camera/screen frame or attach an image first.")]
    NoVisualContext,
    #[error("Invalid base64 image payload: {0}")]
    InvalidPayload(String),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CameraDeviceInfo {
    pub id: String,
    pub name: String,
    pub model_id: Option<String>,
    pub is_default: bool,
    pub connected: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScreenRegion {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PermissionStatus {
    #[default]
    Unknown,
    Granted,
    Denied,
    NotDetermined,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct VisionPermissions {
    pub camera: PermissionStatus,
    pub screen_recording: PermissionStatus,
    pub platform_guidance: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum VisionTaskKind {
    #[default]
    VisualQa,
    SceneUnderstanding,
    ObjectRecognition,
    Ocr,
    DocumentUnderstanding,
    DiagramAnalysis,
    ImageComparison,
    RepairGuidance,
}

impl VisionTaskKind {
    pub const fn system_instruction(self) -> &'static str {
        match self {
            Self::VisualQa => "Answer the user's question accurately using only what is clearly visible in the provided image(s). Call out uncertainty explicitly.",
            Self::SceneUnderstanding => "Describe the scene clearly: setting, spatial layout, key objects, notable activity, and relevant details.",
            Self::ObjectRecognition => "Identify visible objects, labels, brands, ports, connectors, or components precisely.",
            Self::Ocr => "Extract all legible text verbatim preserving reading order, headings, tables, and numbers.",
            Self::DocumentUnderstanding => "Read and summarize the document structure, key facts, dates, figures, and action items accurately.",
            Self::DiagramAnalysis => "Analyze the diagram, schematic, chart, or architecture: nodes, relationships, flows, axes, values, and anomalies.",
            Self::ImageComparison => "Compare all attached images side by side, highlighting concrete visual similarities, differences, defects, or changes.",
            Self::RepairGuidance => "Inspect the device/hardware carefully, identify visible components, connectors, damage, or misalignment, and give safe step-by-step repair checks. Warn about electrical/safety hazards first.",
        }
    }
}

/// Explicitly discloses whether visual data stays on this device or leaves for
/// an external API provider.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum DataLocality {
    LocalOnly {
        provider_name: String,
        endpoint: String,
    },
    RemoteProvider {
        provider_name: String,
        host: String,
    },
    Unconfigured,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CapturedFrame {
    pub id: String,
    pub source: String,
    pub label: Option<String>,
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub byte_size: usize,
    pub data_base64: String,
    pub captured_at_ms: u64,
    pub change_score: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisionAnalyzeRequest {
    pub request_id: String,
    #[serde(default)]
    pub task_kind: VisionTaskKind,
    pub prompt: String,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub images: Vec<ImageAttachment>,
    #[serde(default)]
    pub include_live_frame: bool,
    #[serde(default)]
    pub stream: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisionSnapshot {
    pub camera_active: bool,
    pub screen_capture_active: bool,
    pub active_camera_id: Option<String>,
    pub active_camera_name: Option<String>,
    pub camera_disconnected: bool,
    pub frames_captured: u64,
    pub frames_skipped_unchanged: u64,
    pub frames_sent_to_ai: u64,
    pub latest_frame: Option<CapturedFrame>,
    pub permissions: VisionPermissions,
    pub data_locality: DataLocality,
    pub last_error: Option<String>,
}

impl Default for VisionSnapshot {
    fn default() -> Self {
        Self {
            camera_active: false,
            screen_capture_active: false,
            active_camera_id: None,
            active_camera_name: None,
            camera_disconnected: false,
            frames_captured: 0,
            frames_skipped_unchanged: 0,
            frames_sent_to_ai: 0,
            latest_frame: None,
            permissions: VisionPermissions::default(),
            data_locality: DataLocality::Unconfigured,
            last_error: None,
        }
    }
}
