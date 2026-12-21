use crate::devices::{list_input_devices, start_input_stream, start_output_stream, AudioStreamHandle};
use crate::dsp::{
    compute_rms, compute_waveform_bars, linear_resample, AdaptiveVad, HighPassFilter, VadEvent,
};
use crate::pipelines::stt_llm_tts::run_stt_llm_tts_turn;
use crate::playback::PlaybackBuffer;
use crate::state::{
    now_unix_ms, AudioDeviceInfo, GenerationGate, LatencyMetrics, VoiceError, VoiceSnapshot,
    VoiceState, VoiceTranscriptEntry,
};
use aura_core::{AuraSettings, ListeningMode, ModelCategory, VoicePipelineMode};
use aura_providers::{ChatMessage, MessageRole, ModelHub};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

fn spawn_async<F>(fut: F)
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(fut);
    } else {
        std::thread::spawn(move || {
            if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                rt.block_on(fut);
            }
        });
    }
}

fn snapshot_locked(
    st: &VoiceEngineInner,
    mic_disabled: bool,
    gen_id: u64,
) -> VoiceSnapshot {
    VoiceSnapshot {
        state: st.state,
        active: st.active,
        muted: st.muted,
        mic_globally_disabled: mic_disabled,
        background_standby: st.background_standby,
        push_to_talk_active: st.push_to_talk_active,
        pipeline_active: st.pipeline_active,
        active_generation_id: gen_id,
        input_level: st.input_level,
        output_level: st.output_level,
        noise_floor: st.noise_floor,
        waveform: st.waveform.clone(),
        selected_device_name: st.selected_device_name.clone(),
        reconnect_attempt: st.reconnect_attempt,
        last_error: st.last_error.clone(),
        latency: st.latency.clone(),
        transcripts: st.transcripts.clone(),
    }
}

struct VoiceEngineInner {
    state: VoiceState,
    active: bool,
    muted: bool,
    background_standby: bool,
    push_to_talk_active: bool,
    pipeline_active: VoicePipelineMode,
    input_level: f32,
    output_level: f32,
    noise_floor: f32,
    waveform: Vec<f32>,
    selected_device_name: Option<String>,
    reconnect_attempt: u8,
    last_error: Option<String>,
    latency: LatencyMetrics,
    transcripts: Vec<VoiceTranscriptEntry>,
    history: Vec<ChatMessage>,
    input_stream: Option<AudioStreamHandle>,
    output_stream: Option<AudioStreamHandle>,
    session_cancel: Option<CancellationToken>,
}

impl Default for VoiceEngineInner {
    fn default() -> Self {
        Self {
            state: VoiceState::Idle,
            active: false,
            muted: false,
            background_standby: false,
            push_to_talk_active: false,
            pipeline_active: VoicePipelineMode::Auto,
            input_level: 0.0,
            output_level: 0.0,
            noise_floor: 0.0,
            waveform: vec![0.0; 32],
            selected_device_name: None,
            reconnect_attempt: 0,
            last_error: None,
            latency: LatencyMetrics::default(),
            transcripts: Vec::new(),
            history: Vec::new(),
            input_stream: None,
            output_stream: None,
            session_cancel: None,
        }
    }
}

/// Thread-safe real-time voice orchestrator integrating native `cpal` I/O,
/// adaptive VAD, generation-gated barge-in cancellation, and conversation history.
pub struct VoiceEngine {
    model_hub: Arc<ModelHub>,
    gate: Arc<GenerationGate>,
    playback: Arc<PlaybackBuffer>,
    mic_globally_disabled: Arc<AtomicBool>,
    inner: Arc<Mutex<VoiceEngineInner>>,
}

impl VoiceEngine {
    pub fn new(model_hub: Arc<ModelHub>) -> Self {
        Self {
            model_hub,
            gate: Arc::new(GenerationGate::new()),
            playback: Arc::new(PlaybackBuffer::new(24_000)),
            mic_globally_disabled: Arc::new(AtomicBool::new(false)),
            inner: Arc::new(Mutex::new(VoiceEngineInner::default())),
        }
    }

    pub fn list_microphones(&self) -> Vec<AudioDeviceInfo> {
        list_input_devices()
    }

    pub fn snapshot(&self) -> VoiceSnapshot {
        let inner = self.inner.lock().expect("voice inner mutex");
        VoiceSnapshot {
            state: inner.state,
            active: inner.active,
            muted: inner.muted,
            mic_globally_disabled: self.mic_globally_disabled.load(Ordering::SeqCst),
            background_standby: inner.background_standby,
            push_to_talk_active: inner.push_to_talk_active,
            pipeline_active: inner.pipeline_active,
            active_generation_id: self.gate.current_id(),
            input_level: inner.input_level,
            output_level: self.playback.last_output_rms().max(inner.output_level),
            noise_floor: inner.noise_floor,
            waveform: inner.waveform.clone(),
            selected_device_name: inner.selected_device_name.clone(),
            reconnect_attempt: inner.reconnect_attempt,
            last_error: inner.last_error.clone(),
            latency: inner.latency.clone(),
            transcripts: inner.transcripts.clone(),
        }
    }

    pub fn select_pipeline(&self, settings: &AuraSettings) -> VoicePipelineMode {
        match settings.voice.pipeline_mode {
            VoicePipelineMode::Auto => {
                if self
                    .model_hub
                    .resolve_route(settings, ModelCategory::RealtimeAudio, None, None)
                    .is_ok()
                {
                    VoicePipelineMode::RealtimeS2s
                } else {
                    VoicePipelineMode::SttLlmTts
                }
            }
            explicit => explicit,
        }
    }

    pub fn start_session(
        &self,
        settings: AuraSettings,
        on_snapshot: Arc<dyn Fn(VoiceSnapshot) + Send + Sync>,
    ) -> Result<VoiceSnapshot, VoiceError> {
        settings.voice.validate().map_err(VoiceError::Config)?;

        if settings.voice.global_mic_disabled || self.mic_globally_disabled.load(Ordering::SeqCst) {
            return Err(VoiceError::Config(
                "Microphone listening is globally disabled. Re-enable the microphone switch to capture audio."
                    .to_string(),
            ));
        }

        {
            let inner = self.inner.lock().expect("voice inner mutex");
            if inner.active {
                return Err(VoiceError::AlreadyRunning);
            }
        }

        let pipeline_active = self.select_pipeline(&settings);
        let session_cancel = CancellationToken::new();
        let (initial_gen, _) = self.gate.begin_generation();
        self.playback.flush_and_advance(initial_gen);

        let (output_handle, _out_rate) = start_output_stream(Arc::clone(&self.playback))?;

        let inner_ref = Arc::clone(&self.inner);
        let playback_ref = Arc::clone(&self.playback);
        let gate_ref = Arc::clone(&self.gate);
        let mic_disabled_ref = Arc::clone(&self.mic_globally_disabled);
        let on_snap_cb = Arc::clone(&on_snapshot);
        let voice_prefs = settings.voice.clone();
        let is_ptt = voice_prefs.listening_mode == ListeningMode::PushToTalk;
        let is_wake_standby =
            voice_prefs.listening_mode == ListeningMode::WakeWord || voice_prefs.wake_word_enabled;
        let noise_suppression_enabled = voice_prefs.noise_suppression_enabled;
        let background_voice_enabled = voice_prefs.background_voice_enabled;

        let mut hpf = HighPassFilter::new(85.0, 16_000.0);
        let mut vad = AdaptiveVad::new(
            voice_prefs.vad_sensitivity,
            voice_prefs.echo_guard_multiplier,
            voice_prefs.barge_in_enabled,
            voice_prefs.barge_in_min_speech_ms,
            voice_prefs.silence_end_ms,
        );
        let mut last_ui_emit = Instant::now()
            .checked_sub(std::time::Duration::from_millis(100))
            .unwrap_or_else(Instant::now);

        let (turn_tx, mut turn_rx) = mpsc::channel::<Vec<f32>>(4);
        let mut speech_buf: Vec<f32> = Vec::new();
        const MAX_UTTERANCE_SAMPLES: usize = 16_000 * 30;
        const MIN_UTTERANCE_SAMPLES: usize = 16_000 / 5;

        let (input_handle, dev_name, _in_rate) = start_input_stream(
            voice_prefs.input_device_id.as_deref(),
            move |mono, sample_rate| {
                // Hard hardware kill-switch check: skip reading/buffering immediately.
                if mic_disabled_ref.load(Ordering::SeqCst) {
                    return;
                }
                // Low-power idle pre-gate during wake-word standby skips resampling/waveform DSP.
                if is_wake_standby && compute_rms(mono) < 0.0015 {
                    let st = inner_ref.lock().expect("voice inner mutex");
                    if st.state == VoiceState::Idle || st.background_standby {
                        return;
                    }
                }
                let mut resampled = if sample_rate == 16_000 {
                    mono.to_vec()
                } else {
                    linear_resample(mono, sample_rate, 16_000)
                };
                if noise_suppression_enabled {
                    hpf.process_in_place(&mut resampled);
                }
                let frame_ms = ((resampled.len() as f32 / 16_000.0) * 1000.0).round().max(1.0) as u32;
                let rms = compute_rms(&resampled);
                let bars = compute_waveform_bars(&resampled, 32);
                let speaker_rms = playback_ref.last_output_rms();

                let (muted, ptt_active, should_barge_in) = {
                    let mut st = inner_ref.lock().expect("voice inner mutex");
                    if !st.active {
                        return;
                    }
                    st.input_level = if st.muted { 0.0 } else { rms.min(1.0) };
                    st.waveform = if st.muted { vec![0.0; 32] } else { bars };
                    st.noise_floor = vad.noise_floor();
                    st.output_level = speaker_rms;

                    if st.muted || (is_ptt && !st.push_to_talk_active) {
                        speech_buf.clear();
                        (st.muted, st.push_to_talk_active, false)
                    } else {
                        let ev = vad.process_frame(&resampled, frame_ms, speaker_rms);
                        let barge = ev == VadEvent::BargeInDetected;
                        match ev {
                            VadEvent::SpeechStart | VadEvent::BargeInDetected => {
                                speech_buf.clear();
                                speech_buf.extend_from_slice(&resampled);
                                if st.state == VoiceState::Idle {
                                    st.state = VoiceState::Listening;
                                }
                            }
                            VadEvent::SpeechFrame => {
                                if speech_buf.len() < MAX_UTTERANCE_SAMPLES {
                                    speech_buf.extend_from_slice(&resampled);
                                }
                            }
                            VadEvent::SpeechEnd => {
                                if speech_buf.len() >= MIN_UTTERANCE_SAMPLES {
                                    let utterance = std::mem::take(&mut speech_buf);
                                    let _ = turn_tx.try_send(utterance);
                                } else {
                                    speech_buf.clear();
                                }
                            }
                            VadEvent::Silence => {}
                        }
                        (false, st.push_to_talk_active, barge)
                    }
                };

                let _ = (muted, ptt_active);

                if should_barge_in {
                    let stop_started = Instant::now();
                    let new_gen = gate_ref.interrupt();
                    playback_ref.flush_and_advance(new_gen);
                    let stop_ms = stop_started.elapsed().as_millis() as u64;

                    let snapshot = {
                        let mut st = inner_ref.lock().expect("voice inner mutex");
                        st.state = VoiceState::Interrupted;
                        st.latency.barge_in_stop_ms = Some(stop_ms);
                        if let Some(last) = st.transcripts.last_mut() {
                            if last.role == "assistant" {
                                last.interrupted = true;
                            }
                        }
                        VoiceSnapshot {
                            state: st.state,
                            active: st.active,
                            muted: st.muted,
                            mic_globally_disabled: mic_disabled_ref.load(Ordering::SeqCst),
                            background_standby: st.background_standby,
                            push_to_talk_active: st.push_to_talk_active,
                            pipeline_active: st.pipeline_active,
                            active_generation_id: new_gen,
                            input_level: st.input_level,
                            output_level: 0.0,
                            noise_floor: st.noise_floor,
                            waveform: st.waveform.clone(),
                            selected_device_name: st.selected_device_name.clone(),
                            reconnect_attempt: st.reconnect_attempt,
                            last_error: st.last_error.clone(),
                            latency: st.latency.clone(),
                            transcripts: st.transcripts.clone(),
                        }
                    };
                    last_ui_emit = Instant::now();
                    on_snap_cb(snapshot);
                } else if last_ui_emit.elapsed() >= std::time::Duration::from_millis(65) {
                    let snapshot = {
                        let st = inner_ref.lock().expect("voice inner mutex");
                        if !st.active {
                            return;
                        }
                        VoiceSnapshot {
                            state: st.state,
                            active: st.active,
                            muted: st.muted,
                            mic_globally_disabled: mic_disabled_ref.load(Ordering::SeqCst),
                            background_standby: st.background_standby,
                            push_to_talk_active: st.push_to_talk_active,
                            pipeline_active: st.pipeline_active,
                            active_generation_id: gate_ref.current_id(),
                            input_level: st.input_level,
                            output_level: st.output_level,
                            noise_floor: st.noise_floor,
                            waveform: st.waveform.clone(),
                            selected_device_name: st.selected_device_name.clone(),
                            reconnect_attempt: st.reconnect_attempt,
                            last_error: st.last_error.clone(),
                            latency: st.latency.clone(),
                            transcripts: st.transcripts.clone(),
                        }
                    };
                    last_ui_emit = Instant::now();
                    on_snap_cb(snapshot);
                }
            },
        )?;

        {
            let mut inner = self.inner.lock().expect("voice inner mutex");
            inner.active = true;
            inner.background_standby = is_wake_standby && background_voice_enabled;
            inner.state = VoiceState::Listening;
            inner.pipeline_active = pipeline_active;
            inner.selected_device_name = Some(dev_name);
            inner.reconnect_attempt = 0;
            inner.last_error = None;
            inner.input_stream = Some(input_handle);
            inner.output_stream = Some(output_handle);
            inner.session_cancel = Some(session_cancel.clone());
        }

        // Dispatch detected speech utterances asynchronously through the STT -> LLM -> TTS pipeline.
        let hub_turn = Arc::clone(&self.model_hub);
        let playback_turn = Arc::clone(&self.playback);
        let gate_turn = Arc::clone(&self.gate);
        let inner_turn = Arc::clone(&self.inner);
        let mic_turn = Arc::clone(&self.mic_globally_disabled);
        let on_snap_turn = Arc::clone(&on_snapshot);
        let settings_turn = settings.clone();

        spawn_async(async move {
            loop {
                let maybe_audio = tokio::select! {
                    _ = session_cancel.cancelled() => break,
                    item = turn_rx.recv() => item,
                };
                let Some(audio) = maybe_audio else {
                    break;
                };
                if mic_turn.load(Ordering::SeqCst) {
                    continue;
                }

                let (gen_id, turn_cancel) = gate_turn.begin_generation();
                playback_turn.flush_and_advance(gen_id);

                let (history, proc_snap) = {
                    let mut st = inner_turn.lock().expect("voice inner mutex");
                    if !st.active {
                        break;
                    }
                    st.state = VoiceState::Processing;
                    st.last_error = None;
                    let snap = snapshot_locked(&st, mic_turn.load(Ordering::SeqCst), gen_id);
                    (st.history.clone(), snap)
                };
                on_snap_turn(proc_snap);

                let inner_speak = Arc::clone(&inner_turn);
                let mic_speak = Arc::clone(&mic_turn);
                let snap_speak = Arc::clone(&on_snap_turn);
                let result = run_stt_llm_tts_turn(
                    Arc::clone(&hub_turn),
                    &settings_turn,
                    &history,
                    &audio,
                    16_000,
                    Arc::clone(&playback_turn),
                    Arc::clone(&gate_turn),
                    gen_id,
                    turn_cancel,
                    move |speaking_gen| {
                        let maybe = {
                            let mut st = inner_speak.lock().expect("voice inner mutex");
                            if !st.active {
                                None
                            } else {
                                st.state = VoiceState::Speaking;
                                Some(snapshot_locked(
                                    &st,
                                    mic_speak.load(Ordering::SeqCst),
                                    speaking_gen,
                                ))
                            }
                        };
                        if let Some(s) = maybe {
                            snap_speak(s);
                        }
                    },
                )
                .await;

                let done_snap = {
                    let mut st = inner_turn.lock().expect("voice inner mutex");
                    match result {
                        Ok(outcome) => {
                            if !outcome.user_text.is_empty() {
                                let ts = now_unix_ms();
                                st.history.push(ChatMessage {
                                    role: MessageRole::User,
                                    content: outcome.user_text.clone(),
                                    images: Vec::new(),
                                });
                                st.transcripts.push(VoiceTranscriptEntry {
                                    id: format!("u-{gen_id}-{ts}"),
                                    generation_id: gen_id,
                                    role: "user".to_string(),
                                    text: outcome.user_text,
                                    interrupted: false,
                                    timestamp_ms: ts,
                                });
                                if !outcome.assistant_text.is_empty() {
                                    st.history.push(ChatMessage {
                                        role: MessageRole::Assistant,
                                        content: outcome.assistant_text.clone(),
                                        images: Vec::new(),
                                    });
                                    st.transcripts.push(VoiceTranscriptEntry {
                                        id: format!("a-{gen_id}-{ts}"),
                                        generation_id: gen_id,
                                        role: "assistant".to_string(),
                                        text: outcome.assistant_text,
                                        interrupted: outcome.interrupted,
                                        timestamp_ms: ts,
                                    });
                                }
                                if st.history.len() > 40 {
                                    let drain = st.history.len() - 40;
                                    st.history.drain(..drain);
                                }
                                if st.transcripts.len() > 60 {
                                    let drain = st.transcripts.len() - 60;
                                    st.transcripts.drain(..drain);
                                }
                            }
                            st.latency = outcome.latency;
                            st.state = if st.active {
                                VoiceState::Listening
                            } else {
                                VoiceState::Idle
                            };
                        }
                        Err(VoiceError::Cancelled) => {
                            st.state = if st.active {
                                VoiceState::Listening
                            } else {
                                VoiceState::Idle
                            };
                        }
                        Err(err) => {
                            st.last_error = Some(err.to_string());
                            st.state = if st.active {
                                VoiceState::Listening
                            } else {
                                VoiceState::Idle
                            };
                        }
                    }
                    snapshot_locked(&st, mic_turn.load(Ordering::SeqCst), gate_turn.current_id())
                };
                on_snap_turn(done_snap);
            }
        });

        let snap = self.snapshot();
        on_snapshot(snap.clone());
        Ok(snap)
    }

    pub fn stop_session(&self) -> VoiceSnapshot {
        self.gate.cancel_current();
        let next_gen = self.gate.interrupt();
        self.playback.flush_and_advance(next_gen);

        let mut inner = self.inner.lock().expect("voice inner mutex");
        if let Some(tok) = inner.session_cancel.take() {
            tok.cancel();
        }
        inner.input_stream.take();
        inner.output_stream.take();
        inner.active = false;
        inner.background_standby = false;
        inner.push_to_talk_active = false;
        inner.state = VoiceState::Idle;
        inner.input_level = 0.0;
        inner.output_level = 0.0;
        inner.waveform = vec![0.0; 32];
        inner.reconnect_attempt = 0;
        drop(inner);

        self.snapshot()
    }

    /// Global hardware microphone kill switch.
    /// When `disabled` is `true`, immediately closes all audio streams, cancels active
    /// generations, flushes playback buffers, and refuses new capture sessions.
    pub fn set_global_mic_disabled(&self, disabled: bool) -> VoiceSnapshot {
        self.mic_globally_disabled.store(disabled, Ordering::SeqCst);
        if disabled {
            return self.stop_session();
        }
        self.snapshot()
    }

    pub fn set_muted(&self, muted: bool) -> VoiceSnapshot {
        let mut inner = self.inner.lock().expect("voice inner mutex");
        inner.muted = muted;
        if muted {
            inner.input_level = 0.0;
            inner.waveform = vec![0.0; 32];
        }
        drop(inner);
        self.snapshot()
    }

    pub fn set_push_to_talk(&self, active: bool) -> VoiceSnapshot {
        let mut inner = self.inner.lock().expect("voice inner mutex");
        inner.push_to_talk_active = active;
        if inner.active && active {
            inner.state = VoiceState::Listening;
        }
        drop(inner);
        self.snapshot()
    }

    /// Triggers immediate barge-in interruption: cancels active generation,
    /// flushes queued audio output instantaneously, marks the last assistant
    /// turn as interrupted, and preserves conversation context.
    pub fn trigger_barge_in(&self) -> (VoiceSnapshot, u64) {
        let started = Instant::now();
        let new_gen = self.gate.interrupt();
        self.playback.flush_and_advance(new_gen);
        let stop_ms = started.elapsed().as_millis() as u64;

        let mut inner = self.inner.lock().expect("voice inner mutex");
        inner.latency.barge_in_stop_ms = Some(stop_ms);
        inner.output_level = 0.0;
        if let Some(last) = inner.transcripts.last_mut() {
            if last.role == "assistant" {
                last.interrupted = true;
            }
        }
        inner.state = if inner.active {
            VoiceState::Interrupted
        } else {
            VoiceState::Idle
        };
        drop(inner);

        (self.snapshot(), stop_ms)
    }

    /// Records a user/assistant exchange into persistent session context,
    /// annotating interrupted responses cleanly so follow-up turns remain coherent.
    pub fn preserve_interrupted_context(&self, user_text: &str, spoken_prefix: &str, gen_id: u64) {
        let mut inner = self.inner.lock().expect("voice inner mutex");
        let ts = now_unix_ms();
        inner.history.push(ChatMessage {
            role: MessageRole::User,
            content: user_text.to_string(),
            images: Vec::new(),
        });
        inner.transcripts.push(VoiceTranscriptEntry {
            id: format!("u-{gen_id}-{ts}"),
            generation_id: gen_id,
            role: "user".to_string(),
            text: user_text.to_string(),
            interrupted: false,
            timestamp_ms: ts,
        });

        let assistant_content = if spoken_prefix.trim().is_empty() {
            "[interrupted before speaking]".to_string()
        } else {
            format!("{} [interrupted]", spoken_prefix.trim())
        };
        inner.history.push(ChatMessage {
            role: MessageRole::Assistant,
            content: assistant_content,
            images: Vec::new(),
        });
        inner.transcripts.push(VoiceTranscriptEntry {
            id: format!("a-{gen_id}-{ts}"),
            generation_id: gen_id,
            role: "assistant".to_string(),
            text: spoken_prefix.trim().to_string(),
            interrupted: true,
            timestamp_ms: ts,
        });
    }

    #[cfg(test)]
    pub(crate) fn queue_test_audio(&self, gen_id: u64, samples: &[f32]) -> bool {
        self.playback.push_pcm(gen_id, samples)
    }

    #[cfg(test)]
    pub(crate) fn begin_test_generation(&self) -> (u64, CancellationToken) {
        let (gen_id, tok) = self.gate.begin_generation();
        self.playback.flush_and_advance(gen_id);
        (gen_id, tok)
    }

    #[cfg(test)]
    pub(crate) fn playback_queued(&self) -> usize {
        self.playback.queued_samples()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aura_providers::MemoryCredentialStore;

    #[test]
    fn full_barge_in_cancels_generation_flushes_audio_and_preserves_context() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let engine = VoiceEngine::new(hub);

        let (gen1, tok1) = engine.begin_test_generation();
        assert!(engine.queue_test_audio(gen1, &[0.4; 24_000]));
        assert_eq!(engine.playback_queued(), 24_000);

        engine.preserve_interrupted_context("Tell me a long story", "Once upon a time", gen1);
        let (snap, _stop_ms) = engine.trigger_barge_in();

        assert!(tok1.is_cancelled());
        assert_eq!(engine.playback_queued(), 0);
        assert!(!engine.queue_test_audio(gen1, &[0.9; 1000]));
        assert!(snap.active_generation_id > gen1);
        assert_eq!(snap.transcripts.len(), 2);
        assert!(snap.transcripts[1].interrupted);
        assert_eq!(snap.transcripts[1].text, "Once upon a time");
    }

    #[test]
    fn global_mic_kill_switch_blocks_capture_and_resets_state() {
        let hub = Arc::new(ModelHub::new(Arc::new(MemoryCredentialStore::default())));
        let engine = VoiceEngine::new(hub);

        let snap = engine.set_global_mic_disabled(true);
        assert!(snap.mic_globally_disabled);
        assert!(!snap.active);
        assert!(!snap.background_standby);

        let settings = AuraSettings::default();
        let err = engine
            .start_session(settings.clone(), Arc::new(|_| {}))
            .expect_err("must block capture while mic globally disabled");
        assert!(err.to_string().to_lowercase().contains("globally disabled"));

        let reenabled = engine.set_global_mic_disabled(false);
        assert!(!reenabled.mic_globally_disabled);
    }
}
