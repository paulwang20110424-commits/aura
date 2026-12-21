use crate::devices::{capture_screen_png, enumerate_cameras, inspect_permissions};
use crate::processing::{process_image_bytes, ChangeDetector};
use crate::types::{
    now_unix_ms, CameraDeviceInfo, CapturedFrame, DataLocality, ScreenRegion,
    VisionAnalyzeRequest, VisionError, VisionSnapshot,
};
use aura_core::{AuraSettings, ModelCategory, VisionPreferences};
use aura_providers::adapters::DeltaCallback;
use aura_providers::{
    ChatMessage, ImageAttachment, InferenceRequest, InferenceResponse, MessageRole, ModelHub,
};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use std::sync::{Arc, Mutex};
use url::Url;

#[derive(Default)]
struct VisionEngineInner {
    camera_active: bool,
    screen_capture_active: bool,
    active_camera_id: Option<String>,
    active_camera_name: Option<String>,
    camera_disconnected: bool,
    frames_captured: u64,
    frames_skipped_unchanged: u64,
    frames_sent_to_ai: u64,
    latest_frame: Option<CapturedFrame>,
    detector: ChangeDetector,
    last_error: Option<String>,
}

/// Thread-safe visual intelligence orchestrator managing explicit privacy flags,
/// adaptive change detection, authorized screen capture, and data locality.
pub struct VisionEngine {
    model_hub: Arc<ModelHub>,
    inner: Mutex<VisionEngineInner>,
}

impl VisionEngine {
    pub fn new(model_hub: Arc<ModelHub>) -> Self {
        Self {
            model_hub,
            inner: Mutex::new(VisionEngineInner::default()),
        }
    }

    pub fn list_cameras(&self) -> Vec<CameraDeviceInfo> {
        enumerate_cameras()
    }

    /// Explicitly reports whether visual frames stay on localhost or are sent to
    /// an external remote provider.
    pub fn determine_data_locality(&self, settings: &AuraSettings) -> DataLocality {
        let Ok(route) = self
            .model_hub
            .resolve_route(settings, ModelCategory::Vision, None, None)
        else {
            return DataLocality::Unconfigured;
        };

        let Ok(url) = Url::parse(route.primary.base_url.trim()) else {
            return DataLocality::Unconfigured;
        };
        let host = url.host_str().unwrap_or("").to_ascii_lowercase();
        let is_local = host == "localhost"
            || host == "127.0.0.1"
            || host == "::1"
            || host == "[::1]"
            || host.ends_with(".localhost");

        if is_local {
            DataLocality::LocalOnly {
                provider_name: route.primary.name,
                endpoint: route.primary.base_url,
            }
        } else {
            DataLocality::RemoteProvider {
                provider_name: route.primary.name,
                host,
            }
        }
    }

    pub fn snapshot(&self, settings: &AuraSettings) -> VisionSnapshot {
        let inner = self.inner.lock().expect("vision inner mutex");
        VisionSnapshot {
            camera_active: inner.camera_active,
            screen_capture_active: inner.screen_capture_active,
            active_camera_id: inner.active_camera_id.clone(),
            active_camera_name: inner.active_camera_name.clone(),
            camera_disconnected: inner.camera_disconnected,
            frames_captured: inner.frames_captured,
            frames_skipped_unchanged: inner.frames_skipped_unchanged,
            frames_sent_to_ai: inner.frames_sent_to_ai,
            latest_frame: inner.latest_frame.clone(),
            permissions: inspect_permissions(),
            data_locality: self.determine_data_locality(settings),
            last_error: inner.last_error.clone(),
        }
    }

    pub fn set_camera_active(
        &self,
        active: bool,
        device_id: Option<String>,
        device_name: Option<String>,
        settings: &AuraSettings,
    ) -> VisionSnapshot {
        let mut inner = self.inner.lock().expect("vision inner mutex");
        inner.camera_active = active;
        inner.camera_disconnected = false;
        inner.last_error = None;
        if active {
            inner.active_camera_id = device_id;
            inner.active_camera_name = device_name;
            inner.detector.reset();
        } else {
            inner.active_camera_id = None;
            inner.active_camera_name = None;
        }
        drop(inner);
        self.snapshot(settings)
    }

    pub fn report_camera_disconnected(
        &self,
        reason: String,
        settings: &AuraSettings,
    ) -> VisionSnapshot {
        let mut inner = self.inner.lock().expect("vision inner mutex");
        inner.camera_active = false;
        inner.camera_disconnected = true;
        inner.last_error = Some(reason);
        drop(inner);
        self.snapshot(settings)
    }

    pub fn stop_all_capture(&self, settings: &AuraSettings) -> VisionSnapshot {
        let mut inner = self.inner.lock().expect("vision inner mutex");
        inner.camera_active = false;
        inner.screen_capture_active = false;
        inner.active_camera_id = None;
        inner.active_camera_name = None;
        inner.detector.reset();
        drop(inner);
        self.snapshot(settings)
    }

    /// Compresses a camera or screen frame and applies perceptual change detection
    /// so unchanged frames are skipped rather than forwarded to AI models.
    pub fn ingest_frame(
        &self,
        raw_base64: &str,
        source: &str,
        label: Option<String>,
        prefs: &VisionPreferences,
        force: bool,
        settings: &AuraSettings,
    ) -> Result<(Option<CapturedFrame>, VisionSnapshot), VisionError> {
        let cleaned = raw_base64
            .split_once(',')
            .map(|(_, rest)| rest)
            .unwrap_or(raw_base64);
        let raw_bytes = BASE64
            .decode(cleaned.trim())
            .map_err(|e| VisionError::InvalidPayload(e.to_string()))?;

        let processed = process_image_bytes(&raw_bytes, prefs.max_dimension_px, prefs.jpeg_quality)?;

        let stored = {
            let mut inner = self.inner.lock().expect("vision inner mutex");
            inner.frames_captured += 1;
            let (forward, score) = if prefs.change_detection_enabled {
                inner
                    .detector
                    .should_forward(&processed.thumbnail_16x16, prefs.change_threshold, force)
            } else {
                (true, 1.0)
            };

            if !forward {
                inner.frames_skipped_unchanged += 1;
                None
            } else {
                let frame = CapturedFrame {
                    id: format!("vf-{}", now_unix_ms()),
                    source: source.to_string(),
                    label,
                    mime_type: "image/jpeg".to_string(),
                    width: processed.width,
                    height: processed.height,
                    byte_size: processed.jpeg_bytes.len(),
                    data_base64: processed.data_base64,
                    captured_at_ms: now_unix_ms(),
                    change_score: score,
                };
                inner.latest_frame = Some(frame.clone());
                Some(frame)
            }
        };

        Ok((stored, self.snapshot(settings)))
    }

    /// Performs an explicit, user-authorized screenshot capture and immediately
    /// clears `screen_capture_active` afterward (even if capture fails).
    pub async fn capture_authorized_screen(
        &self,
        prefs: &VisionPreferences,
        region: Option<ScreenRegion>,
        settings: &AuraSettings,
    ) -> Result<(CapturedFrame, VisionSnapshot), VisionError> {
        {
            let mut inner = self.inner.lock().expect("vision inner mutex");
            inner.screen_capture_active = true;
            inner.last_error = None;
        }

        let png_res = capture_screen_png(region).await;

        {
            let mut inner = self.inner.lock().expect("vision inner mutex");
            inner.screen_capture_active = false;
            if let Err(err) = &png_res {
                inner.last_error = Some(err.to_string());
            }
        }

        let png_bytes = png_res?;
        let processed = process_image_bytes(&png_bytes, prefs.max_dimension_px, prefs.jpeg_quality)?;
        let frame = CapturedFrame {
            id: format!("sc-{}", now_unix_ms()),
            source: if region.is_some() {
                "screen_region".to_string()
            } else {
                "screen".to_string()
            },
            label: Some(if region.is_some() {
                "Selected screen region".to_string()
            } else {
                "Desktop screenshot".to_string()
            }),
            mime_type: "image/jpeg".to_string(),
            width: processed.width,
            height: processed.height,
            byte_size: processed.jpeg_bytes.len(),
            data_base64: processed.data_base64,
            captured_at_ms: now_unix_ms(),
            change_score: 1.0,
        };

        {
            let mut inner = self.inner.lock().expect("vision inner mutex");
            inner.frames_captured += 1;
            inner.latest_frame = Some(frame.clone());
        }

        Ok((frame, self.snapshot(settings)))
    }

    pub async fn analyze(
        &self,
        settings: &AuraSettings,
        request: &VisionAnalyzeRequest,
        on_delta: Option<&DeltaCallback>,
    ) -> Result<InferenceResponse, VisionError> {
        let mut images = request.images.clone();

        if request.include_live_frame {
            let latest = self
                .inner
                .lock()
                .expect("vision inner mutex")
                .latest_frame
                .clone();
            if let Some(frame) = latest {
                images.push(ImageAttachment {
                    id: frame.id,
                    mime_type: frame.mime_type,
                    data_base64: frame.data_base64,
                    label: frame.label,
                    width: Some(frame.width),
                    height: Some(frame.height),
                });
            }
        }

        if images.is_empty() {
            return Err(VisionError::NoVisualContext);
        }

        let image_count = images.len();
        let messages = vec![
            ChatMessage {
                role: MessageRole::System,
                content: request.task_kind.system_instruction().to_string(),
                images: Vec::new(),
            },
            ChatMessage {
                role: MessageRole::User,
                content: request.prompt.clone(),
                images,
            },
        ];

        let inf_req = InferenceRequest {
            request_id: request.request_id.clone(),
            category: ModelCategory::Vision,
            provider_id: request.provider_id.clone(),
            model: request.model.clone(),
            messages,
            stream: request.stream,
            temperature: None,
            max_tokens: None,
        };

        let resp = self
            .model_hub
            .execute_completion(settings, &inf_req, on_delta)
            .await
            .map_err(|e| VisionError::Provider(e.to_string()))?;

        {
            let mut inner = self.inner.lock().expect("vision inner mutex");
            inner.frames_sent_to_ai += image_count as u64;
        }

        Ok(resp)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aura_core::CategoryRoute;
    use aura_providers::MemoryCredentialStore;

    #[test]
    fn classifies_local_and_remote_data_locality_accurately() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let engine = VisionEngine::new(hub);

        let mut settings = AuraSettings::default();
        assert!(matches!(
            engine.determine_data_locality(&settings),
            DataLocality::LocalOnly { .. }
        ));

        if let Some(openai) = settings.providers.iter_mut().find(|p| p.id == "openai") {
            openai.enabled = true;
        }
        settings.model_routing.routes.insert(
            ModelCategory::Vision,
            CategoryRoute {
                provider_id: "openai".to_string(),
                model: "gpt-4.1".to_string(),
                fallback_provider_id: None,
                fallback_model: None,
            },
        );
        assert!(matches!(
            engine.determine_data_locality(&settings),
            DataLocality::RemoteProvider { .. }
        ));
    }

    #[test]
    fn handles_camera_disconnect_and_immediate_stop() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let engine = VisionEngine::new(hub);
        let settings = AuraSettings::default();

        let live = engine.set_camera_active(
            true,
            Some("cam-1".into()),
            Some("FaceTime HD Camera".into()),
            &settings,
        );
        assert!(live.camera_active);
        assert!(!live.camera_disconnected);

        let dropped = engine.report_camera_disconnected("Camera unplugged".into(), &settings);
        assert!(!dropped.camera_active);
        assert!(dropped.camera_disconnected);
        assert_eq!(dropped.last_error.as_deref(), Some("Camera unplugged"));

        let stopped = engine.stop_all_capture(&settings);
        assert!(!stopped.camera_active);
        assert!(!stopped.screen_capture_active);
    }
}
