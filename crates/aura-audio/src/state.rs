use aura_core::VoicePipelineMode;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;
use tokio_util::sync::CancellationToken;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum VoiceError {
    #[error("Audio device error: {0}")]
    Device(String),
    #[error("Voice session is already active.")]
    AlreadyRunning,
    #[error("Voice configuration error: {0}")]
    Config(String),
    #[error("Speech provider error: {0}")]
    Provider(String),
    #[error("Realtime WebSocket error: {0}")]
    WebSocket(String),
    #[error("Voice operation cancelled by interruption.")]
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum VoiceState {
    #[default]
    Idle,
    Listening,
    Processing,
    Speaking,
    Interrupted,
    Reconnecting,
    Error,
}

impl VoiceState {
    pub const fn label(self) -> &'static str {
        match self {
            Self::Idle => "IDLE",
            Self::Listening => "LISTENING",
            Self::Processing => "PROCESSING",
            Self::Speaking => "SPEAKING",
            Self::Interrupted => "INTERRUPTED",
            Self::Reconnecting => "RECONNECTING",
            Self::Error => "ERROR",
        }
    }
}

/// Generation ID + cooperative cancellation gate guaranteeing true barge-in.
/// Every audio chunk, STT call, LLM stream, and TTS chunk carries its `gen_id`;
/// calling `interrupt()` atomically increments the ID and cancels the token so
/// stale responses can NEVER continue playing or mutating state.
#[derive(Debug)]
pub struct GenerationGate {
    generation_id: AtomicU64,
    active_token: Mutex<CancellationToken>,
}

impl Default for GenerationGate {
    fn default() -> Self {
        Self::new()
    }
}

impl GenerationGate {
    pub fn new() -> Self {
        Self {
            generation_id: AtomicU64::new(0),
            active_token: Mutex::new(CancellationToken::new()),
        }
    }

    pub fn current_id(&self) -> u64 {
        self.generation_id.load(Ordering::SeqCst)
    }

    pub fn is_current(&self, gen_id: u64) -> bool {
        self.current_id() == gen_id
    }

    /// Cancels any previous generation, increments the ID, and installs a fresh token.
    pub fn begin_generation(&self) -> (u64, CancellationToken) {
        let mut guard = self.active_token.lock().expect("generation token mutex");
        guard.cancel();
        let next_id = self.generation_id.fetch_add(1, Ordering::SeqCst) + 1;
        let fresh = CancellationToken::new();
        *guard = fresh.clone();
        (next_id, fresh)
    }

    /// Immediately cancels the current generation and invalidates its ID.
    pub fn interrupt(&self) -> u64 {
        let mut guard = self.active_token.lock().expect("generation token mutex");
        guard.cancel();
        let next_id = self.generation_id.fetch_add(1, Ordering::SeqCst) + 1;
        *guard = CancellationToken::new();
        next_id
    }

    /// Cancels the active token without advancing further (e.g., on stop session).
    pub fn cancel_current(&self) {
        let guard = self.active_token.lock().expect("generation token mutex");
        guard.cancel();
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub is_default: bool,
    pub sample_rate: u32,
    pub channels: u16,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct LatencyMetrics {
    pub vad_to_stt_ms: Option<u64>,
    pub stt_ms: Option<u64>,
    pub llm_ttft_ms: Option<u64>,
    pub tts_first_audio_ms: Option<u64>,
    pub barge_in_stop_ms: Option<u64>,
    pub end_to_end_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct VoiceTranscriptEntry {
    pub id: String,
    pub generation_id: u64,
    pub role: String,
    pub text: String,
    pub interrupted: bool,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VoiceSnapshot {
    pub state: VoiceState,
    pub active: bool,
    pub muted: bool,
    #[serde(default)]
    pub mic_globally_disabled: bool,
    #[serde(default)]
    pub background_standby: bool,
    pub push_to_talk_active: bool,
    pub pipeline_active: VoicePipelineMode,
    pub active_generation_id: u64,
    pub input_level: f32,
    pub output_level: f32,
    pub noise_floor: f32,
    pub waveform: Vec<f32>,
    pub selected_device_name: Option<String>,
    pub reconnect_attempt: u8,
    pub last_error: Option<String>,
    pub latency: LatencyMetrics,
    pub transcripts: Vec<VoiceTranscriptEntry>,
}

impl Default for VoiceSnapshot {
    fn default() -> Self {
        Self {
            state: VoiceState::Idle,
            active: false,
            muted: false,
            mic_globally_disabled: false,
            background_standby: false,
            push_to_talk_active: false,
            pipeline_active: VoicePipelineMode::Auto,
            active_generation_id: 0,
            input_level: 0.0,
            output_level: 0.0,
            noise_floor: 0.0,
            waveform: vec![0.0; 32],
            selected_device_name: None,
            reconnect_attempt: 0,
            last_error: None,
            latency: LatencyMetrics::default(),
            transcripts: Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generation_gate_invalidates_prior_tokens_on_interrupt() {
        let gate = GenerationGate::new();
        let (gen1, tok1) = gate.begin_generation();
        assert!(gate.is_current(gen1));
        assert!(!tok1.is_cancelled());

        let gen2 = gate.interrupt();
        assert!(gen2 > gen1);
        assert!(tok1.is_cancelled());
        assert!(!gate.is_current(gen1));
        assert!(gate.is_current(gen2));
    }
}
