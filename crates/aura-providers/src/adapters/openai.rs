use super::{apply_custom_headers, join_url, sanitize_error_body, DeltaCallback, ProviderAdapter};
use crate::capabilities::CapabilityRegistry;
use crate::types::{
    now_unix_ms, ConnectionTestResult, InferenceRequest, InferenceResponse, MessageRole,
    ProviderError, StreamChunk, TokenUsage,
};
use async_trait::async_trait;
use aura_core::{normalize_provider_base_url, ProviderProfile, StreamingProtocol};
use futures_util::StreamExt;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde_json::{json, Value};
use std::time::Instant;

pub struct OpenAiAdapter;

fn build_headers(profile: &ProviderProfile, api_key: Option<&str>) -> Result<HeaderMap, ProviderError> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    if let Some(key) = api_key.filter(|k| !k.trim().is_empty()) {
        let val = HeaderValue::from_str(&format!("Bearer {}", key.trim()))
            .map_err(|e| ProviderError::Config(format!("Invalid API key header: {e}")))?;
        headers.insert(AUTHORIZATION, val);
    }
    if let Some(org) = profile.options.get("organization").and_then(Value::as_str) {
        if !org.trim().is_empty() {
            if let Ok(val) = HeaderValue::from_str(org.trim()) {
                headers.insert("openai-organization", val);
            }
        }
    }
    apply_custom_headers(&mut headers, profile)?;
    Ok(headers)
}

#[async_trait]
impl ProviderAdapter for OpenAiAdapter {
    async fn test_connection(
        &self,
        client: &reqwest::Client,
        profile: &ProviderProfile,
        api_key: Option<&str>,
    ) -> ConnectionTestResult {
        let started = Instant::now();
        let headers = match build_headers(profile, api_key) {
            Ok(h) => h,
            Err(err) => {
                return ConnectionTestResult {
                    provider_id: profile.id.clone(),
                    ok: false,
                    status_code: None,
                    latency_ms: started.elapsed().as_millis() as u64,
                    message: "Invalid request headers".to_string(),
                    error_detail: Some(err.to_string()),
                    discovered_models: Vec::new(),
                    tested_at_ms: now_unix_ms(),
                };
            }
        };

        let base_url = normalize_provider_base_url(&profile.base_url, profile.kind);
        let url = join_url(&base_url, "models");
        match client.get(&url).headers(headers).send().await {
            Ok(resp) => {
                let status = resp.status();
                let latency_ms = started.elapsed().as_millis() as u64;
                let body = resp.text().await.unwrap_or_default();
                if status.is_success() {
                    let discovered_models = serde_json::from_str::<Value>(&body)
                        .ok()
                        .and_then(|v| v.get("data").and_then(Value::as_array).cloned())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|item| item.get("id").and_then(Value::as_str).map(String::from))
                                .take(50)
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();

                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: true,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!(
                            "Connected ({} models discovered).",
                            discovered_models.len()
                        ),
                        error_detail: None,
                        discovered_models,
                        tested_at_ms: now_unix_ms(),
                    }
                } else if matches!(status.as_u16(), 404 | 405) {
                    // Some OpenAI-compatible gateways omit GET /models; probe chat/completions directly.
                    let probe_headers = match build_headers(profile, api_key) {
                        Ok(h) => h,
                        Err(err) => {
                            return ConnectionTestResult {
                                provider_id: profile.id.clone(),
                                ok: false,
                                status_code: Some(status.as_u16()),
                                latency_ms,
                                message: "Invalid request headers".to_string(),
                                error_detail: Some(err.to_string()),
                                discovered_models: Vec::new(),
                                tested_at_ms: now_unix_ms(),
                            };
                        }
                    };
                    let chat_url = join_url(&base_url, "chat/completions");
                    let probe_payload = json!({
                        "model": profile.default_model,
                        "messages": [{ "role": "user", "content": "hi" }],
                        "max_tokens": 1,
                        "stream": false
                    });
                    match client
                        .post(&chat_url)
                        .headers(probe_headers)
                        .json(&probe_payload)
                        .send()
                        .await
                    {
                        Ok(chat_resp) => {
                            let chat_status = chat_resp.status();
                            let chat_latency = started.elapsed().as_millis() as u64;
                            let chat_body = chat_resp.text().await.unwrap_or_default();
                            if chat_status.is_success() {
                                ConnectionTestResult {
                                    provider_id: profile.id.clone(),
                                    ok: true,
                                    status_code: Some(chat_status.as_u16()),
                                    latency_ms: chat_latency,
                                    message: "Connected (verified via chat/completions).".to_string(),
                                    error_detail: None,
                                    discovered_models: Vec::new(),
                                    tested_at_ms: now_unix_ms(),
                                }
                            } else {
                                ConnectionTestResult {
                                    provider_id: profile.id.clone(),
                                    ok: false,
                                    status_code: Some(chat_status.as_u16()),
                                    latency_ms: chat_latency,
                                    message: format!("Endpoint returned HTTP {}", chat_status.as_u16()),
                                    error_detail: Some(sanitize_error_body(&chat_body, api_key)),
                                    discovered_models: Vec::new(),
                                    tested_at_ms: now_unix_ms(),
                                }
                            }
                        }
                        Err(err) => ConnectionTestResult {
                            provider_id: profile.id.clone(),
                            ok: false,
                            status_code: Some(status.as_u16()),
                            latency_ms: started.elapsed().as_millis() as u64,
                            message: "Connection failed".to_string(),
                            error_detail: Some(sanitize_error_body(&err.to_string(), api_key)),
                            discovered_models: Vec::new(),
                            tested_at_ms: now_unix_ms(),
                        },
                    }
                } else {
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: false,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Endpoint returned HTTP {}", status.as_u16()),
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
                message: "Connection failed".to_string(),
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
        let headers = build_headers(profile, api_key)?;
        let wants_stream = request.stream.unwrap_or(true)
            && CapabilityRegistry::ensure_streaming_supported(profile)
            && profile.streaming.protocol == StreamingProtocol::Sse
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
                    let mut parts = vec![json!({ "type": "text", "text": m.content })];
                    for img in &m.images {
                        parts.push(json!({
                            "type": "image_url",
                            "image_url": {
                                "url": format!("data:{};base64,{}", img.mime_type, img.data_base64),
                                "detail": "auto"
                            }
                        }));
                    }
                    json!({ "role": role, "content": parts })
                }
            })
            .collect();

        let mut payload = json!({
            "model": model,
            "messages": messages,
            "stream": wants_stream,
        });

        if let Some(temp) = request.temperature {
            payload["temperature"] = json!(temp);
        }
        if let Some(max_tokens) = request.max_tokens {
            payload["max_tokens"] = json!(max_tokens);
        }
        if wants_stream && profile.capabilities.supports_usage_reporting {
            payload["stream_options"] = json!({ "include_usage": true });
        }

        let base_url = normalize_provider_base_url(&profile.base_url, profile.kind);
        let url = join_url(&base_url, "chat/completions");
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
            let mut reasoning = String::new();
            let mut usage: Option<TokenUsage> = None;

            while let Some(chunk_res) = stream.next().await {
                let bytes = chunk_res
                    .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;
                buffer.push_str(&String::from_utf8_lossy(&bytes));

                while let Some(newline_pos) = buffer.find('\n') {
                    let line = buffer[..newline_pos].trim().to_string();
                    buffer.drain(..=newline_pos);

                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();
                    if data == "[DONE]" {
                        break;
                    }
                    let Ok(json) = serde_json::from_str::<Value>(data) else {
                        continue;
                    };
                    if let Some(u) = parse_usage(&json) {
                        usage = Some(u);
                    }
                    let delta = json
                        .get("choices")
                        .and_then(Value::as_array)
                        .and_then(|c| c.first())
                        .and_then(|c| c.get("delta"));
                    let delta_text = delta
                        .and_then(|d| d.get("content"))
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    let delta_reasoning = delta
                        .and_then(|d| d.get("reasoning_content"))
                        .and_then(Value::as_str)
                        .map(String::from);

                    if !delta_text.is_empty() {
                        text.push_str(delta_text);
                    }
                    if let Some(r) = &delta_reasoning {
                        reasoning.push_str(r);
                    }
                    if !delta_text.is_empty() || delta_reasoning.is_some() {
                        if let Some(cb) = on_delta {
                            cb(StreamChunk {
                                request_id: request.request_id.clone(),
                                provider_id: profile.id.clone(),
                                model: model.to_string(),
                                delta_text: delta_text.to_string(),
                                delta_reasoning,
                                done: false,
                                usage: None,
                            });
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
                reasoning_text: if reasoning.is_empty() { None } else { Some(reasoning) },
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
            .get("choices")
            .and_then(Value::as_array)
            .and_then(|c| c.first())
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("content"))
            .and_then(Value::as_str)
            .ok_or_else(|| ProviderError::ResponseParse("Missing choices[0].message.content".to_string()))?
            .to_string();
        let reasoning_text = json
            .get("choices")
            .and_then(Value::as_array)
            .and_then(|c| c.first())
            .and_then(|c| c.get("message"))
            .and_then(|m| m.get("reasoning_content"))
            .and_then(Value::as_str)
            .map(String::from);

        Ok(InferenceResponse {
            request_id: request.request_id.clone(),
            provider_id: profile.id.clone(),
            model: model.to_string(),
            category: request.category,
            text,
            reasoning_text,
            usage: parse_usage(&json),
            latency_ms: started.elapsed().as_millis() as u64,
            used_fallback: false,
        })
    }
}

fn parse_usage(json: &Value) -> Option<TokenUsage> {
    let usage = json.get("usage")?;
    let prompt = usage.get("prompt_tokens").and_then(Value::as_u64).unwrap_or(0);
    let completion = usage.get("completion_tokens").and_then(Value::as_u64).unwrap_or(0);
    let total = usage
        .get("total_tokens")
        .and_then(Value::as_u64)
        .unwrap_or(prompt + completion);
    Some(TokenUsage {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: total,
    })
}
