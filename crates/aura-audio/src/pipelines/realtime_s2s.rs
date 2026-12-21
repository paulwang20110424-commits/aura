use crate::dsp::{decode_pcm16_le, encode_pcm16_le};
use crate::playback::PlaybackBuffer;
use crate::state::{GenerationGate, VoiceError};
use aura_core::{ProviderProfile, VoicePreferences};
use aura_providers::{validate_and_resolve_endpoint, ModelHub};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::mpsc;
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::http::HeaderValue;
use tokio_tungstenite::tungstenite::Message;
use tokio_util::sync::CancellationToken;

/// Exponential reconnect backoff capped at 10 seconds.
pub fn backoff_delay_ms(attempt: u8) -> u64 {
    let exp = attempt.saturating_sub(1).min(5) as u32;
    (500u64.saturating_mul(1u64 << exp)).min(10_000)
}

/// Converts an HTTP(S) provider base URL to a WebSocket Realtime URL securely.
pub fn realtime_ws_url(base_url: &str, model: &str) -> Result<String, VoiceError> {
    let trimmed = base_url.trim_end_matches('/');
    let ws_base = if let Some(rest) = trimmed.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        return Err(VoiceError::WebSocket(
            "Unsupported base URL scheme for Realtime WebSocket.".to_string(),
        ));
    };
    Ok(format!("{ws_base}/realtime?model={model}"))
}

/// Connects to a native Speech-to-Speech Realtime WebSocket (OpenAI Realtime
/// protocol) with SSRF validation, generation-tagged barge-in cancellation,
/// and exponential-backoff reconnection.
pub async fn run_realtime_session(
    hub: Arc<ModelHub>,
    profile: ProviderProfile,
    model: String,
    voice_prefs: VoicePreferences,
    playback: Arc<PlaybackBuffer>,
    gate: Arc<GenerationGate>,
    mut mic_rx: mpsc::Receiver<Vec<f32>>,
    mut cancel_rx: mpsc::Receiver<()>,
    session_cancel: CancellationToken,
    on_state: Arc<dyn Fn(u8, Option<String>) + Send + Sync>,
) -> Result<(), VoiceError> {
    validate_and_resolve_endpoint(&profile.base_url, profile.kind, profile.allow_private_lan())
        .await
        .map_err(|e| VoiceError::Provider(e.to_string()))?;

    let api_key = hub
        .credentials()
        .get_api_key(&profile.id)
        .map_err(|e| VoiceError::Provider(e.to_string()))?
        .filter(|k| !k.trim().is_empty())
        .ok_or_else(|| VoiceError::Provider(format!("Missing API key for {}", profile.name)))?;

    let ws_url = realtime_ws_url(&profile.base_url, &model)?;
    let mut attempt: u8 = 0;

    loop {
        if session_cancel.is_cancelled() {
            return Ok(());
        }

        let mut req = ws_url
            .clone()
            .into_client_request()
            .map_err(|e| VoiceError::WebSocket(e.to_string()))?;
        let headers = req.headers_mut();
        headers.insert(
            "Authorization",
            HeaderValue::from_str(&format!("Bearer {}", api_key.trim()))
                .map_err(|e| VoiceError::WebSocket(e.to_string()))?,
        );
        headers.insert("OpenAI-Beta", HeaderValue::from_static("realtime=v1"));

        match connect_async(req).await {
            Ok((ws_stream, _)) => {
                attempt = 0;
                on_state(0, None);
                let (mut sink, mut source) = ws_stream.split();

                // Configure session with chosen voice & server VAD disabled so AURA's
                // local instant-flush barge-in detector remains authoritative.
                let init_event = json!({
                    "type": "session.update",
                    "session": {
                        "modalities": ["audio", "text"],
                        "voice": voice_prefs.voice_id,
                        "input_audio_format": "pcm16",
                        "output_audio_format": "pcm16",
                        "turn_detection": null
                    }
                });
                let _ = sink.send(Message::Text(init_event.to_string().into())).await;

                let mut active_gen_id = gate.current_id();

                let disconnect_reason: String = loop {
                    tokio::select! {
                        _ = session_cancel.cancelled() => {
                            let _ = sink.send(Message::Close(None)).await;
                            return Ok(());
                        }
                        Some(_) = cancel_rx.recv() => {
                            // True barge-in: send response.cancel + clear remote audio buffer
                            active_gen_id = gate.current_id();
                            let cancel_ev = json!({ "type": "response.cancel" });
                            let clear_ev = json!({ "type": "input_audio_buffer.clear" });
                            let _ = sink.send(Message::Text(cancel_ev.to_string().into())).await;
                            let _ = sink.send(Message::Text(clear_ev.to_string().into())).await;
                        }
                        Some(samples) = mic_rx.recv() => {
                            let pcm = encode_pcm16_le(&samples);
                            let encoded = BASE64.encode(pcm);
                            let append_ev = json!({
                                "type": "input_audio_buffer.append",
                                "audio": encoded
                            });
                            if let Err(err) = sink.send(Message::Text(append_ev.to_string().into())).await {
                                break format!("WebSocket write failed: {err}");
                            }
                        }
                        msg_opt = source.next() => {
                            match msg_opt {
                                Some(Ok(Message::Text(txt))) => {
                                    if let Ok(ev) = serde_json::from_str::<Value>(&txt) {
                                        match ev.get("type").and_then(Value::as_str) {
                                            Some("response.created") => {
                                                active_gen_id = gate.current_id();
                                            }
                                            Some("response.audio.delta") => {
                                                if gate.is_current(active_gen_id) {
                                                    if let Some(b64) = ev.get("delta").and_then(Value::as_str) {
                                                        if let Ok(raw) = BASE64.decode(b64) {
                                                            let samples = decode_pcm16_le(&raw);
                                                            let _ = playback.push_pcm(active_gen_id, &samples);
                                                        }
                                                    }
                                                }
                                            }
                                            _ => {}
                                        }
                                    }
                                }
                                Some(Ok(Message::Close(_))) | None => {
                                    break "Realtime connection closed by remote host.".to_string();
                                }
                                Some(Err(err)) => {
                                    break format!("WebSocket receive error: {err}");
                                }
                                _ => {}
                            }
                        }
                    }
                };

                if !voice_prefs.auto_reconnect {
                    on_state(0, Some(disconnect_reason.clone()));
                    return Err(VoiceError::WebSocket(disconnect_reason));
                }
                attempt = attempt.saturating_add(1);
                if attempt > voice_prefs.max_reconnect_attempts {
                    on_state(attempt, Some(disconnect_reason.clone()));
                    return Err(VoiceError::WebSocket(format!(
                        "Exceeded max reconnect attempts ({}): {disconnect_reason}",
                        voice_prefs.max_reconnect_attempts
                    )));
                }
                on_state(attempt, Some(disconnect_reason));
                let delay = Duration::from_millis(backoff_delay_ms(attempt));
                tokio::select! {
                    _ = session_cancel.cancelled() => return Ok(()),
                    _ = tokio::time::sleep(delay) => {}
                }
            }
            Err(err) => {
                let msg = format!("Failed to connect Realtime WebSocket: {err}");
                if !voice_prefs.auto_reconnect {
                    on_state(0, Some(msg.clone()));
                    return Err(VoiceError::WebSocket(msg));
                }
                attempt = attempt.saturating_add(1);
                if attempt > voice_prefs.max_reconnect_attempts {
                    on_state(attempt, Some(msg.clone()));
                    return Err(VoiceError::WebSocket(format!(
                        "Exceeded max reconnect attempts ({}): {msg}",
                        voice_prefs.max_reconnect_attempts
                    )));
                }
                on_state(attempt, Some(msg));
                let delay = Duration::from_millis(backoff_delay_ms(attempt));
                tokio::select! {
                    _ = session_cancel.cancelled() => return Ok(()),
                    _ = tokio::time::sleep(delay) => {}
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_backoff_doubles_and_caps_at_10s() {
        assert_eq!(backoff_delay_ms(1), 500);
        assert_eq!(backoff_delay_ms(2), 1_000);
        assert_eq!(backoff_delay_ms(3), 2_000);
        assert_eq!(backoff_delay_ms(4), 4_000);
        assert_eq!(backoff_delay_ms(5), 8_000);
        assert_eq!(backoff_delay_ms(6), 10_000);
        assert_eq!(backoff_delay_ms(20), 10_000);
    }

    #[test]
    fn converts_https_base_url_to_wss_realtime_url() {
        assert_eq!(
            realtime_ws_url("https://api.openai.com/v1", "gpt-4o-realtime-preview").unwrap(),
            "wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview"
        );
    }
}
