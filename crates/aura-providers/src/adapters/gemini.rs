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

pub struct GeminiAdapter;

/// Authenticates strictly via the `x-goog-api-key` header (never in URL query
/// strings where keys leak into proxy/error logs).
fn build_headers(profile: &ProviderProfile, api_key: Option<&str>) -> Result<HeaderMap, ProviderError> {
    let key = api_key
        .map(str::trim)
        .filter(|k| !k.is_empty())
        .ok_or_else(|| ProviderError::MissingApiKey(profile.name.clone()))?;

    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
    headers.insert(
        "x-goog-api-key",
        HeaderValue::from_str(key)
            .map_err(|e| ProviderError::Config(format!("Invalid Gemini API key header: {e}")))?,
    );
    apply_custom_headers(&mut headers, profile)?;
    Ok(headers)
}

#[async_trait]
impl ProviderAdapter for GeminiAdapter {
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
                        .and_then(|v| v.get("models").and_then(Value::as_array).cloned())
                        .map(|arr| {
                            arr.iter()
                                .filter_map(|item| {
                                    item.get("name")
                                        .and_then(Value::as_str)
                                        .map(|n| n.strip_prefix("models/").unwrap_or(n).to_string())
                                })
                                .take(50)
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: true,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Connected to Gemini ({} models).", models.len()),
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
                        message: format!("Gemini returned HTTP {}", status.as_u16()),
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
        let mut contents = Vec::new();
        for m in &request.messages {
            match m.role {
                MessageRole::System => system_parts.push(json!({ "text": m.content })),
                MessageRole::User => {
                    let mut parts: Vec<Value> = m
                        .images
                        .iter()
                        .map(|img| {
                            json!({
                                "inlineData": {
                                    "mimeType": img.mime_type,
                                    "data": img.data_base64
                                }
                            })
                        })
                        .collect();
                    parts.push(json!({ "text": m.content }));
                    contents.push(json!({
                        "role": "user",
                        "parts": parts
                    }));
                }
                MessageRole::Assistant => contents.push(json!({
                    "role": "model",
                    "parts": [{ "text": m.content }]
                })),
            }
        }

        let mut payload = json!({ "contents": contents });
        if !system_parts.is_empty() {
            payload["systemInstruction"] = json!({ "parts": system_parts });
        }
        let mut gen_cfg = serde_json::Map::new();
        if let Some(temp) = request.temperature {
            gen_cfg.insert("temperature".to_string(), json!(temp));
        }
        if let Some(max_tokens) = request.max_tokens {
            gen_cfg.insert("maxOutputTokens".to_string(), json!(max_tokens));
        }
        if !gen_cfg.is_empty() {
            payload["generationConfig"] = Value::Object(gen_cfg);
        }

        let path = if wants_stream {
            format!("models/{model}:streamGenerateContent?alt=sse")
        } else {
            format!("models/{model}:generateContent")
        };
        let url = join_url(&profile.base_url, &path);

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
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let Ok(json) = serde_json::from_str::<Value>(data.trim()) else {
                        continue;
                    };
                    if let Some(u) = parse_gemini_usage(&json) {
                        usage = Some(u);
                    }
                    let chunk_text = extract_gemini_text(&json);
                    if !chunk_text.is_empty() {
                        text.push_str(&chunk_text);
                        if let Some(cb) = on_delta {
                            cb(StreamChunk {
                                request_id: request.request_id.clone(),
                                provider_id: profile.id.clone(),
                                model: model.to_string(),
                                delta_text: chunk_text,
                                delta_reasoning: None,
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
        Ok(InferenceResponse {
            request_id: request.request_id.clone(),
            provider_id: profile.id.clone(),
            model: model.to_string(),
            category: request.category,
            text: extract_gemini_text(&json),
            reasoning_text: None,
            usage: parse_gemini_usage(&json),
            latency_ms: started.elapsed().as_millis() as u64,
            used_fallback: false,
        })
    }
}

fn extract_gemini_text(json: &Value) -> String {
    json.get("candidates")
        .and_then(Value::as_array)
        .and_then(|c| c.first())
        .and_then(|c| c.get("content"))
        .and_then(|c| c.get("parts"))
        .and_then(Value::as_array)
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(Value::as_str))
                .collect::<String>()
        })
        .unwrap_or_default()
}

fn parse_gemini_usage(json: &Value) -> Option<TokenUsage> {
    let meta = json.get("usageMetadata")?;
    let prompt = meta.get("promptTokenCount").and_then(Value::as_u64).unwrap_or(0);
    let completion = meta.get("candidatesTokenCount").and_then(Value::as_u64).unwrap_or(0);
    let total = meta
        .get("totalTokenCount")
        .and_then(Value::as_u64)
        .unwrap_or(prompt + completion);
    Some(TokenUsage {
        prompt_tokens: prompt,
        completion_tokens: completion,
        total_tokens: total,
    })
}
