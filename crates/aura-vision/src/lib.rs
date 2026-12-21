//! `aura-vision` — Real-time multimodal visual intelligence for Project AURA.
//!
//! Architecture:
//! - `types`: Camera/screen/permission/locality/task/frame contracts.
//! - `processing`: Pure-Rust image decoding, aspect-ratio downscaling, JPEG
//!   compression, region cropping, and 16x16 perceptual luminance change detection.
//! - `devices`: Native camera enumeration (`system_profiler` on macOS, PowerShell
//!   PnP on Windows, V4L2 on Linux) & authorized desktop/region screen capture.
//! - `engine`: `VisionEngine` orchestrating privacy flags, data-locality checks,
//!   adaptive frame skipping, and multimodal `ModelHub` inference.

pub mod devices;
pub mod engine;
pub mod processing;
pub mod types;

pub use devices::{
    capture_screen_png, enumerate_cameras, inspect_permissions, parse_macos_camera_profiler_json,
};
pub use engine::VisionEngine;
pub use processing::{crop_image_region, process_image_bytes, ChangeDetector, ProcessedFrame};
pub use types::{
    CameraDeviceInfo, CapturedFrame, DataLocality, PermissionStatus, ScreenRegion,
    VisionAnalyzeRequest, VisionError, VisionPermissions, VisionSnapshot, VisionTaskKind,
};
