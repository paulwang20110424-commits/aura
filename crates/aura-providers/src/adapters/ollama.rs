use super::{apply_custom_headers, join_url, sanitize_error_body, DeltaCallback, ProviderAdapter};
use crate::capabilities::CapabilityRegistry;
use crate::types::{
    now_unix_ms, ConnectionTestResult, InferenceRequest, InferenceResponse, MessageRole,
    ProviderError, StreamChunk, TokenUsage,
};
use async_trait::async_trait;
use aura_core::ProviderProfile;
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, CONTENT_TYPE};
use serde_json::{json, Value};
use std::time::Instant;

pub struct OllamaAdapter;

fn build_headers(profile: &ProviderProfile) -> Result<HeaderMap, ProviderError> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    apply_custom_headers(&mut headers, profile)?;
    Ok(headers)
}

#[async_trait]
impl ProviderAdapter for OllamaAdapter {
    async fn test_connection(
        &self,
        client: &reqwest::Client,
        profile: &ProviderProfile,
        api_key: Option<&str>,
    ) -> ConnectionTestResult {
        let started = Instant::now();
        let headers = match build_headers(profile) {
            Ok(h) => h,
            Err(err) => {
                return ConnectionTestResult {
                    provider_id: profile.id.clone(),
                    ok: false,
                    status_code: None,
                    latency_ms: started.elapsed().as_millis() as u64,
                    message: "Invalid custom headers".to_string(),
                    error_detail: Some(err.to_string()),
                    discovered_models: Vec::new(),
                    tested_at_ms: now_unix_ms(),
                };
            }
        };

        let url = join_url(&profile.base_url, "api/tags");
        match client.get(&url).headers(headers).send().await {
            Ok(resp) => {
                let status = resp.status();
                let latency_ms = started.elapsed().as_millis() as u64;
                let body = resp.text().await.unwrap_or_default();
                if status.is_success() {
                    let models = serde_json::from_str::<Value>(&body)
                        .ok()
                        .and_then(|v| v.get("models").and_then(Value::as_array).cloned())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|m| m.get("name").and_then(Value::as_str).map(String::from))
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: true,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Connected to Ollama ({} local models).", models.len()),
                        error_detail: None,
                        discovered_models: models,
                        tested_at_ms: now_unix_ms(),
                    }
                } else {
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: false,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Ollama returned HTTP {}", status.as_u16()),
                        error_detail: Some(sanitize_error_body(&body, api_key)),
                        discovered_models: Vec::new(),
                        tested_at_ms: now_unix_ms(),
                    }
                }
            }
            Err(err) => ConnectionTestResult {
                provider_id: profile.id.clone(),
                ok: false,
                status_code: None,
                latency_ms: started.elapsed().as_millis() as u64,
                message: "Could not reach Ollama".to_string(),
                error_detail: Some(sanitize_error_body(&err.to_string(), api_key)),
                discovered_models: Vec::new(),
                tested_at_ms: now_unix_ms(),
            },
        }
    }

    async fn complete(
        &self,
        client: &reqwest::Client,
        profile: &ProviderProfile,
        model: &str,
        api_key: Option<&str>,
        request: &InferenceRequest,
        on_delta: Option<&DeltaCallback>,
    ) -> Result<InferenceResponse, ProviderError> {
        let started = Instant::now();
        let headers = build_headers(profile)?;
        let wants_stream = request.stream.unwrap_or(true)
            && CapabilityRegistry::ensure_streaming_supported(profile)
            && on_delta.is_some();

        let messages: Vec<Value> = request
            .messages
            .iter()
            .map(|m| {
                let role = match m.role {
                    MessageRole::System => "system",
                    MessageRole::User => "user",
                    MessageRole::Assistant => "assistant",
                };
                if m.images.is_empty() {
                    json!({ "role": role, "content": m.content })
                } else {
                    let imgs: Vec<&str> = m.images.iter().map(|i| i.data_base64.as_str()).collect();
                    json!({ "role": role, "content": m.content, "images": imgs })
                }
            })
            .collect();

        let mut payload = json!({
            "model": model,
            "messages": messages,
            "stream": wants_stream,
        });
        if let Some(temp) = request.temperature {
            payload["options"] = json!({ "temperature": temp });
        }

        let url = join_url(&profile.base_url, "api/chat");
        let resp = client
            .post(&url)
            .headers(headers)
            .json(&payload)
            .send()
            .await
            .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;

        let status = resp.status();
        if !status.is_success() {
            let body = resp.text().await.unwrap_or_default();
            return Err(ProviderError::Http {
                status: status.as_u16(),
                message: sanitize_error_body(&body, api_key),
            });
        }

        if wants_stream {
            let mut stream = resp.bytes_stream();
            let mut buffer = String::new();
            let mut text = String::new();
            let mut usage: Option<TokenUsage> = None;

            while let Some(chunk_res) = stream.next().await {
                let bytes = chunk_res
                    .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;
                buffer.push_str(&String::from_utf8_lossy(&bytes));
                while let Some(pos) = buffer.find('\n') {
                    let line = buffer[..pos].trim().to_string();
                    buffer.drain(..=pos);
                    if line.is_empty() {
                        continue;
                    }
                    let Ok(json) = serde_json::from_str::<Value>(&line) else {
                        continue;
                    };
                    if let Some(delta_text) = json
                        .get("message")
                        .and_then(|m| m.get("content"))
                        .and_then(Value::as_str)
                    {
                        if !delta_text.is_empty() {
                            text.push_str(delta_text);
                            if let Some(cb) = on_delta {
                                cb(StreamChunk {
                                    request_id: request.request_id.clone(),
                                    provider_id: profile.id.clone(),
                                    model: model.to_string(),
                                    delta_text: delta_text.to_string(),
                                    delta_reasoning: None,
                                    done: false,
                                    usage: None,
                                });
                            }
                        }
                    }
                    if json.get("done").and_then(Value::as_bool) == Some(true) {
                        let p = json.get("prompt_eval_count").and_then(Value::as_u64).unwrap_or(0);
                        let c = json.get("eval_count").and_then(Value::as_u64).unwrap_or(0);
                        if p > 0 || c > 0 {
                            usage = Some(TokenUsage::from_parts(p, c));
                        }
                    }
                }
            }
            if let Some(cb) = on_delta {
                cb(StreamChunk {
                    request_id: request.request_id.clone(),
                    provider_id: profile.id.clone(),
                    model: model.to_string(),
                    delta_text: String::new(),
                    delta_reasoning: None,
                    done: true,
                    usage: usage.clone(),
                });
            }
            return Ok(InferenceResponse {
                request_id: request.request_id.clone(),
                provider_id: profile.id.clone(),
                model: model.to_string(),
                category: request.category,
                text,
                reasoning_text: None,
                usage,
                latency_ms: started.elapsed().as_millis() as u64,
                used_fallback: false,
            });
        }

        let body = resp
            .text()
            .await
            .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;
        let json: Value = serde_json::from_str(&body)
            .map_err(|err| ProviderError::ResponseParse(err.to_string()))?;
        let text = json
            .get("message")
            .and_then(|m| m.get("content"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let p = json.get("prompt_eval_count").and_then(Value::as_u64).unwrap_or(0);
        let c = json.get("eval_count").and_then(Value::as_u64).unwrap_or(0);
        let usage = if p > 0 || c > 0 {
            Some(TokenUsage::from_parts(p, c))
        } else {
            None
        };

        Ok(InferenceResponse {
            request_id: request.request_id.clone(),
            provider_id: profile.id.clone(),
            model: model.to_string(),
            category: request.category,
            text,
            reasoning_text: None,
            usage,
            latency_ms: started.elapsed().as_millis() as u64,
            used_fallback: false,
        })
    }
}
