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

pub struct AnthropicAdapter;

fn build_headers(profile: &ProviderProfile, api_key: Option<&str>) -> Result<HeaderMap, ProviderError> {
    let key = api_key
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| ProviderError::MissingApiKey(profile.name.clone()))?;

    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(
        "x-api-key",
        HeaderValue::from_str(key)
            .map_err(|e| ProviderError::Config(format!("Invalid Anthropic API key header: {e}")))?,
    );
    let version = profile
        .options
        .get("anthropic_version")
        .and_then(Value::as_str)
        .unwrap_or("2023-06-01");
    headers.insert(
        "anthropic-version",
        HeaderValue::from_str(version)
            .map_err(|e| ProviderError::Config(format!("Invalid anthropic-version header: {e}")))?,
    );
    apply_custom_headers(&mut headers, profile)?;
    Ok(headers)
}

#[async_trait]
impl ProviderAdapter for AnthropicAdapter {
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
                    message: "Missing or invalid API key".to_string(),
                    error_detail: Some(err.to_string()),
                    discovered_models: Vec::new(),
                    tested_at_ms: now_unix_ms(),
                };
            }
        };

        let url = join_url(&profile.base_url, "models");
        match client.get(&url).headers(headers).send().await {
            Ok(resp) => {
                let status = resp.status();
                let latency_ms = started.elapsed().as_millis() as u64;
                let body = resp.text().await.unwrap_or_default();
                if status.is_success() {
                    let models = serde_json::from_str::<Value>(&body)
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
                        message: format!("Connected to Anthropic ({} models).", models.len()),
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
                        message: format!("Anthropic returned HTTP {}", status.as_u16()),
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
            && on_delta.is_some();

        let mut system_parts = Vec::new();
        let mut messages = Vec::new();
        for m in &request.messages {
            match m.role {
                MessageRole::System => system_parts.push(m.content.clone()),
                MessageRole::User => {
                    if m.images.is_empty() {
                        messages.push(json!({ "role": "user", "content": m.content }));
                    } else {
                        let mut blocks: Vec<Value> = m
                            .images
                            .iter()
                            .map(|img| {
                                json!({
                                    "type": "image",
                                    "source": {
                                        "type": "base64",
                                        "media_type": img.mime_type,
                                        "data": img.data_base64
                                    }
                                })
                            })
                            .collect();
                        blocks.push(json!({ "type": "text", "text": m.content }));
                        messages.push(json!({ "role": "user", "content": blocks }));
                    }
                }
                MessageRole::Assistant => {
                    messages.push(json!({ "role": "assistant", "content": m.content }))
                }
            }
        }

        let mut payload = json!({
            "model": model,
            "max_tokens": request.max_tokens.unwrap_or(2048),
            "messages": messages,
            "stream": wants_stream,
        });
        if !system_parts.is_empty() {
            payload["system"] = json!(system_parts.join("\n\n"));
        }
        if let Some(temp) = request.temperature {
            payload["temperature"] = json!(temp);
        }

        let url = join_url(&profile.base_url, "messages");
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
            let mut input_tokens = 0_u64;
            let mut output_tokens = 0_u64;

            while let Some(chunk_res) = stream.next().await {
                let bytes = chunk_res
                    .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;
                buffer.push_str(&String::from_utf8_lossy(&bytes));

                while let Some(pos) = buffer.find('\n') {
                    let line = buffer[..pos].trim().to_string();
                    buffer.drain(..=pos);
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let Ok(json) = serde_json::from_str::<Value>(data.trim()) else {
                        continue;
                    };
                    match json.get("type").and_then(Value::as_str) {
                        Some("message_start") => {
                            input_tokens = json
                                .get("message")
                                .and_then(|m| m.get("usage"))
                                .and_then(|u| u.get("input_tokens"))
                                .and_then(Value::as_u64)
                                .unwrap_or(input_tokens);
                        }
                        Some("message_delta") => {
                            output_tokens = json
                                .get("usage")
                                .and_then(|u| u.get("output_tokens"))
                                .and_then(Value::as_u64)
                                .unwrap_or(output_tokens);
                        }
                        Some("content_block_delta") => {
                            let delta = json.get("delta");
                            let kind = delta.and_then(|d| d.get("type")).and_then(Value::as_str);
                            if kind == Some("text_delta") {
                                if let Some(chunk_text) = delta.and_then(|d| d.get("text")).and_then(Value::as_str) {
                                    text.push_str(chunk_text);
                                    if let Some(cb) = on_delta {
                                        cb(StreamChunk {
                                            request_id: request.request_id.clone(),
                                            provider_id: profile.id.clone(),
                                            model: model.to_string(),
                                            delta_text: chunk_text.to_string(),
                                            delta_reasoning: None,
                                            done: false,
                                            usage: None,
                                        });
                                    }
                                }
                            } else if kind == Some("thinking_delta") {
                                if let Some(t) = delta.and_then(|d| d.get("thinking")).and_then(Value::as_str) {
                                    reasoning.push_str(t);
                                    if let Some(cb) = on_delta {
                                        cb(StreamChunk {
                                            request_id: request.request_id.clone(),
                                            provider_id: profile.id.clone(),
                                            model: model.to_string(),
                                            delta_text: String::new(),
                                            delta_reasoning: Some(t.to_string()),
                                            done: false,
                                            usage: None,
                                        });
                                    }
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }

            let usage = if input_tokens > 0 || output_tokens > 0 {
                Some(TokenUsage::from_parts(input_tokens, output_tokens))
            } else {
                None
            };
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
            .get("content")
            .and_then(Value::as_array)
            .map(|blocks| {
                blocks
                    .iter()
                    .filter(|b| b.get("type").and_then(Value::as_str) == Some("text"))
                    .filter_map(|b| b.get("text").and_then(Value::as_str))
                    .collect::<String>()
            })
            .unwrap_or_default();
        let usage = json.get("usage").map(|u| {
            let input = u.get("input_tokens").and_then(Value::as_u64).unwrap_or(0);
            let output = u.get("output_tokens").and_then(Value::as_u64).unwrap_or(0);
            TokenUsage::from_parts(input, output)
        });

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
