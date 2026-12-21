use crate::dsp::{decode_pcm16_le, encode_wav_pcm16, extract_speakable_sentences, strip_wake_word};
use crate::playback::PlaybackBuffer;
use crate::state::{GenerationGate, LatencyMetrics, VoiceError};
use aura_core::{AuraSettings, ModelCategory, ProviderProfile, VoicePreferences};
use aura_providers::adapters::DeltaCallback;
use aura_providers::{
    build_safe_http_client, validate_and_resolve_endpoint, ChatMessage, InferenceRequest,
    MessageRole, ModelHub,
};
use futures_util::StreamExt;
use reqwest::multipart::{Form, Part};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio_util::sync::CancellationToken;

fn join_url(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/'))
}

/// Uploads captured mono PCM samples as WAV PCM16 to the configured STT endpoint
/// (SSRF-checked, Keychain-authenticated, cooperatively cancellable).
pub async fn transcribe_audio(
    hub: &ModelHub,
    profile: &ProviderProfile,
    model: &str,
    samples: &[f32],
    sample_rate: u32,
    cancel: &CancellationToken,
) -> Result<(String, u64), VoiceError> {
    let started = Instant::now();
    validate_and_resolve_endpoint(&profile.base_url, profile.kind, profile.allow_private_lan())
        .await
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let client = build_safe_http_client(profile.timeout_ms)
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let api_key = hub
        .credentials()
        .get_api_key(&profile.id)
        .map_err(|e| VoiceError::Provider(e.to_string()))?;

    let wav_bytes = encode_wav_pcm16(samples, sample_rate);
    let file_part = Part::bytes(wav_bytes)
        .file_name("utterance.wav")
        .mime_str("audio/wav")
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let form = Form::new()
        .text("model", model.to_string())
        .part("file", file_part);

    let url = join_url(&profile.base_url, "audio/transcriptions");
    let mut req = client.post(&url).multipart(form);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let resp = tokio::select! {
        _ = cancel.cancelled() => return Err(VoiceError::Cancelled),
        res = req.send() => res.map_err(|e| VoiceError::Provider(e.to_string()))?,
    };

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        return Err(VoiceError::Provider(format!("STT HTTP {code}: {body}")));
    }

    let json: Value = resp
        .json()
        .await
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let text = json
        .get("text")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();

    Ok((text, started.elapsed().as_millis() as u64))
}

/// Streams PCM16 audio chunks from the configured TTS endpoint straight into
/// `PlaybackBuffer` tagged with `gen_id`. Immediately aborts if `cancel` fires
/// or if `gen_id` becomes stale during barge-in.
pub async fn synthesize_sentence_pcm(
    hub: &ModelHub,
    profile: &ProviderProfile,
    model: &str,
    text: &str,
    voice_prefs: &VoicePreferences,
    playback: &PlaybackBuffer,
    gate: &GenerationGate,
    gen_id: u64,
    cancel: &CancellationToken,
) -> Result<Option<u64>, VoiceError> {
    if cancel.is_cancelled() || !gate.is_current(gen_id) {
        return Err(VoiceError::Cancelled);
    }

    validate_and_resolve_endpoint(&profile.base_url, profile.kind, profile.allow_private_lan())
        .await
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let client = build_safe_http_client(profile.timeout_ms)
        .map_err(|e| VoiceError::Provider(e.to_string()))?;
    let api_key = hub
        .credentials()
        .get_api_key(&profile.id)
        .map_err(|e| VoiceError::Provider(e.to_string()))?;

    let url = join_url(&profile.base_url, "audio/speech");
    let payload = json!({
        "model": model,
        "input": text,
        "voice": voice_prefs.voice_id,
        "speed": voice_prefs.speaking_speed,
        "response_format": "pcm"
    });

    let mut req = client.post(&url).json(&payload);
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        req = req.bearer_auth(key.trim());
    }

    let started = Instant::now();
    let resp = tokio::select! {
        _ = cancel.cancelled() => return Err(VoiceError::Cancelled),
        res = req.send() => res.map_err(|e| VoiceError::Provider(e.to_string()))?,
    };

    if !resp.status().is_success() {
        let code = resp.status().as_u16();
        let body = resp.text().await.unwrap_or_default();
        return Err(VoiceError::Provider(format!("TTS HTTP {code}: {body}")));
    }

    let mut stream = resp.bytes_stream();
    let mut leftover_byte: Option<u8> = None;
    let mut first_audio_ms: Option<u64> = None;

    loop {
        tokio::select! {
            _ = cancel.cancelled() => return Err(VoiceError::Cancelled),
            chunk_opt = stream.next() => {
                let Some(chunk_res) = chunk_opt else { break; };
                if !gate.is_current(gen_id) {
                    return Err(VoiceError::Cancelled);
                }
                let bytes = chunk_res.map_err(|e| VoiceError::Provider(e.to_string()))?;
                let mut combined = Vec::with_capacity(bytes.len() + 1);
                if let Some(b) = leftover_byte.take() {
                    combined.push(b);
                }
                combined.extend_from_slice(&bytes);
                if combined.len() % 2 == 1 {
                    leftover_byte = combined.pop();
                }
                if !combined.is_empty() {
                    let samples = decode_pcm16_le(&combined);
                    if !playback.push_pcm(gen_id, &samples) {
                        return Err(VoiceError::Cancelled);
                    }
                    if first_audio_ms.is_none() {
                        first_audio_ms = Some(started.elapsed().as_millis() as u64);
                    }
                }
            }
        }
    }

    Ok(first_audio_ms)
}

pub struct TurnOutcome {
    pub user_text: String,
    pub assistant_text: String,
    pub interrupted: bool,
    pub latency: LatencyMetrics,
}

/// Runs a full interruptible STT -> (Wake Word) -> Streaming LLM -> Streaming TTS turn.
pub async fn run_stt_llm_tts_turn(
    hub: Arc<ModelHub>,
    settings: &AuraSettings,
    history: &[ChatMessage],
    captured_audio: &[f32],
    sample_rate: u32,
    playback: Arc<PlaybackBuffer>,
    gate: Arc<GenerationGate>,
    gen_id: u64,
    cancel: CancellationToken,
    on_speaking_started: impl Fn(u64) + Send + Sync,
) -> Result<TurnOutcome, VoiceError> {
    let turn_started = Instant::now();
    let mut latency = LatencyMetrics::default();

    let stt_route = hub
        .resolve_route(settings, ModelCategory::SpeechToText, None, None)
        .map_err(|e| VoiceError::Provider(format!("STT route unavailable: {e}")))?;
    let tts_route = hub
        .resolve_route(settings, ModelCategory::TextToSpeech, None, None)
        .map_err(|e| VoiceError::Provider(format!("TTS route unavailable: {e}")))?;

    let (raw_user_text, stt_ms) = transcribe_audio(
        &hub,
        &stt_route.primary,
        &stt_route.primary_model,
        captured_audio,
        sample_rate,
        &cancel,
    )
    .await?;
    latency.stt_ms = Some(stt_ms);

    let user_text = if settings.voice.wake_word_enabled {
        match strip_wake_word(&raw_user_text, &settings.voice.wake_word_phrase) {
            Some(stripped) if !stripped.is_empty() => stripped,
            _ => {
                return Ok(TurnOutcome {
                    user_text: String::new(),
                    assistant_text: String::new(),
                    interrupted: false,
                    latency,
                });
            }
        }
    } else {
        raw_user_text
    };

    if user_text.is_empty() {
        return Ok(TurnOutcome {
            user_text,
            assistant_text: String::new(),
            interrupted: false,
            latency,
        });
    }

    let mut messages = history.to_vec();
    messages.push(ChatMessage {
        role: MessageRole::User,
        content: user_text.clone(),
        images: Vec::new(),
    });

    let sentence_buf = Arc::new(Mutex::new(String::new()));
    let spoken_text = Arc::new(Mutex::new(String::new()));
    let ttft_slot = Arc::new(Mutex::new(None::<u64>));
    let llm_started = Instant::now();

    let buf_clone = Arc::clone(&sentence_buf);
    let ttft_clone = Arc::clone(&ttft_slot);
    let delta_cb: DeltaCallback = Box::new(move |chunk| {
        if !chunk.delta_text.is_empty() {
            let mut ttft = ttft_clone.lock().expect("ttft mutex");
            if ttft.is_none() {
                *ttft = Some(llm_started.elapsed().as_millis() as u64);
            }
            buf_clone
                .lock()
                .expect("sentence buffer mutex")
                .push_str(&chunk.delta_text);
        }
    });

    let req = InferenceRequest {
        request_id: format!("voice-gen-{gen_id}"),
        category: ModelCategory::GeneralText,
        provider_id: None,
        model: None,
        messages,
        stream: Some(true),
        temperature: None,
        max_tokens: None,
    };

    let llm_res = tokio::select! {
        _ = cancel.cancelled() => return Err(VoiceError::Cancelled),
        res = hub.execute_completion(settings, &req, Some(&delta_cb)) => res,
    };

    latency.llm_ttft_ms = *ttft_slot.lock().expect("ttft mutex");

    let assistant_full = match llm_res {
        Ok(resp) => resp.text,
        Err(err) => return Err(VoiceError::Provider(err.to_string())),
    };

    let sentences = {
        let mut buf = sentence_buf.lock().expect("sentence buffer mutex");
        if buf.is_empty() && !assistant_full.is_empty() {
            *buf = assistant_full.clone();
        }
        extract_speakable_sentences(&mut buf, true)
    };

    let mut interrupted = false;
    for sentence in sentences {
        if cancel.is_cancelled() || !gate.is_current(gen_id) {
            interrupted = true;
            break;
        }
        on_speaking_started(gen_id);
        match synthesize_sentence_pcm(
            &hub,
            &tts_route.primary,
            &tts_route.primary_model,
            &sentence,
            &settings.voice,
            &playback,
            &gate,
            gen_id,
            &cancel,
        )
        .await
        {
            Ok(first_ms) => {
                if latency.tts_first_audio_ms.is_none() {
                    latency.tts_first_audio_ms = first_ms;
                }
                let mut spoken = spoken_text.lock().expect("spoken mutex");
                if !spoken.is_empty() {
                    spoken.push(' ');
                }
                spoken.push_str(&sentence);
            }
            Err(VoiceError::Cancelled) => {
                interrupted = true;
                break;
            }
            Err(err) => return Err(err),
        }
    }

    latency.end_to_end_ms = Some(turn_started.elapsed().as_millis() as u64);
    let final_text = if interrupted {
        spoken_text.lock().expect("spoken mutex").clone()
    } else {
        assistant_full
    };

    Ok(TurnOutcome {
        user_text,
        assistant_text: final_text,
        interrupted,
        latency,
    })
}
