use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ScreenCaptureMode {
    #[default]
    FullDisplay,
    ActiveWindow,
    Region,
}

/// Adaptive capture and compression settings for AURA Live Vision.
/// By privacy design, there is intentionally NO auto-start or background
/// auto-recording flag: camera and screen capture require explicit user action.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct VisionPreferences {
    pub camera_device_id: Option<String>,
    pub capture_interval_ms: u32,
    pub max_dimension_px: u32,
    pub jpeg_quality: u8,
    pub change_detection_enabled: bool,
    pub change_threshold: f32,
    pub auto_attach_live_context: bool,
    pub screen_capture_mode: ScreenCaptureMode,
}

impl Default for VisionPreferences {
    fn default() -> Self {
        Self {
            camera_device_id: None,
            capture_interval_ms: 2500,
            max_dimension_px: 1024,
            jpeg_quality: 78,
            change_detection_enabled: true,
            change_threshold: 0.06,
            auto_attach_live_context: true,
            screen_capture_mode: ScreenCaptureMode::FullDisplay,
        }
    }
}

impl VisionPreferences {
    pub fn validate(&self) -> Result<(), String> {
        if !(500..=30_000).contains(&self.capture_interval_ms) {
            return Err(
                "vision.capture_interval_ms must be between 500 and 30000 ms.".to_string(),
            );
        }
        if !(320..=2048).contains(&self.max_dimension_px) {
            return Err("vision.max_dimension_px must be between 320 and 2048 px.".to_string());
        }
        if !(35..=95).contains(&self.jpeg_quality) {
            return Err("vision.jpeg_quality must be between 35 and 95.".to_string());
        }
        if !(0.01..=0.40).contains(&self.change_threshold) {
            return Err("vision.change_threshold must be between 0.01 and 0.40.".to_string());
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_vision_prefs_are_valid() {
        assert!(VisionPreferences::default().validate().is_ok());
    }

    #[test]
    fn rejects_invalid_vision_ranges() {
        let mut p = VisionPreferences::default();
        p.capture_interval_ms = 100;
        assert!(p.validate().is_err());

        p = VisionPreferences::default();
        p.max_dimension_px = 4096;
        assert!(p.validate().is_err());

        p = VisionPreferences::default();
        p.jpeg_quality = 10;
        assert!(p.validate().is_err());

        p = VisionPreferences::default();
        p.change_threshold = 0.8;
        assert!(p.validate().is_err());
    }
}
