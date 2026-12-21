//! `aura-audio` — Real-time, interruptible full-duplex voice engine for Project AURA.
//!
//! Architecture:
//! - `state`: 7 conversation states, generation counter & `CancellationToken` gate.
//! - `dsp`: High-pass noise suppression, adaptive VAD, simultaneous-speech barge-in
//!   detector, PCM16/WAV conversion, linear resampler, wake-word matcher, and
//!   incremental sentence splitter for streaming TTS.
//! - `playback`: Instant-flush generation-tagged ring buffer so stale audio chunks
//!   from cancelled generations are unconditionally dropped.
//! - `devices`: Cross-platform `cpal` microphone capture and speaker output.
//! - `pipelines`: Both universal `STT -> LLM -> Streaming TTS` and native
//!   WebSocket `Realtime S2S` (with exponential backoff auto-reconnect).
//! - `engine`: Thread-safe `VoiceEngine` orchestrator shared with Tauri IPC.

pub mod devices;
pub mod dsp;
pub mod engine;
pub mod pipelines;
pub mod playback;
pub mod state;

pub use devices::{list_input_devices, AudioStreamHandle};
pub use dsp::{
    compute_rms, compute_waveform_bars, decode_pcm16_le, encode_pcm16_le, encode_wav_pcm16,
    extract_speakable_sentences, linear_resample, strip_wake_word, AdaptiveVad, HighPassFilter,
    VadEvent,
};
pub use engine::VoiceEngine;
pub use playback::PlaybackBuffer;
pub use state::{
    now_unix_ms, AudioDeviceInfo, GenerationGate, LatencyMetrics, VoiceError, VoiceSnapshot,
    VoiceState, VoiceTranscriptEntry,
};
