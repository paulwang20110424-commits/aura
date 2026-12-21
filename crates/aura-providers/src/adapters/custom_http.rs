use super::{apply_custom_headers, join_url, sanitize_error_body, DeltaCallback, ProviderAdapter};
use crate::types::{
    now_unix_ms, ConnectionTestResult, InferenceRequest, InferenceResponse, MessageRole,
    ProviderError, StreamChunk,
};
use async_trait::async_trait;
use aura_core::ProviderProfile;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_TYPE};
use serde_json::{json, Value};
use std::str::FromStr;
use std::time::Instant;

pub struct CustomHttpAdapter;

/// Extracts a nested string using a dot-separated path with optional array
/// indices (e.g. `choices.0.message.content` or `output.text`).
pub fn extract_json_path(value: &Value, path: &str) -> Option<String> {
    let mut current = value;
    for segment in path.split('.').map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(idx) = segment.parse::<usize>() {
            current = current.as_array()?.get(idx)?;
        } else {
            current = current.as_object()?.get(segment)?;
        }
    }
    match current {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

fn build_headers(profile: &ProviderProfile, api_key: Option<&str>) -> Result<HeaderMap, ProviderError> {
    let mut headers = HeaderMap::new();
    headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

    if let Some(key) = api_key.map(str::trim).filter(|k| !k.is_empty()) {
        let header_name_str = profile
            .options
            .get("auth_header_name")
            .and_then(Value::as_str)
            .unwrap_or("Authorization");
        let prefix = profile
            .options
            .get("auth_prefix")
            .and_then(Value::as_str)
            .unwrap_or("Bearer ");
        let name = HeaderName::from_str(header_name_str.trim())
            .map_err(|e| ProviderError::Config(format!("Invalid auth_header_name: {e}")))?;
        let val = HeaderValue::from_str(&format!("{prefix}{key}"))
            .map_err(|e| ProviderError::Config(format!("Invalid auth header value: {e}")))?;
        headers.insert(name, val);
    }

    apply_custom_headers(&mut headers, profile)?;
    Ok(headers)
}

#[async_trait]
impl ProviderAdapter for CustomHttpAdapter {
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
                    message: "Invalid custom auth headers".to_string(),
                    error_detail: Some(err.to_string()),
                    discovered_models: Vec::new(),
                    tested_at_ms: now_unix_ms(),
                };
            }
        };

        let health_path = profile
            .options
            .get("health_path")
            .and_then(Value::as_str)
            .unwrap_or("health");
        let url = join_url(&profile.base_url, health_path);

        match client.get(&url).headers(headers).send().await {
            Ok(resp) => {
                let status = resp.status();
                let latency_ms = started.elapsed().as_millis() as u64;
                let body = resp.text().await.unwrap_or_default();
                if status.is_success() {
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: true,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Custom HTTP endpoint reachable (HTTP {}).", status.as_u16()),
                        error_detail: None,
                        discovered_models: Vec::new(),
                        tested_at_ms: now_unix_ms(),
                    }
                } else {
                    ConnectionTestResult {
                        provider_id: profile.id.clone(),
                        ok: false,
                        status_code: Some(status.as_u16()),
                        latency_ms,
                        message: format!("Health probe returned HTTP {}", status.as_u16()),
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
        let endpoint_path = profile
            .options
            .get("custom_endpoint_path")
            .and_then(Value::as_str)
            .unwrap_or("generate");
        let text_path = profile
            .options
            .get("response_text_path")
            .and_then(Value::as_str)
            .unwrap_or("text");

        let prompt = request
            .messages
            .iter()
            .filter(|m| m.role == MessageRole::User)
            .last()
            .map(|m| m.content.as_str())
            .unwrap_or("");

        let payload = json!({
            "model": model,
            "prompt": prompt,
            "messages": request.messages,
        });

        let url = join_url(&profile.base_url, endpoint_path);
        let resp = client
            .post(&url)
            .headers(headers)
            .json(&payload)
            .send()
            .await
            .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;

        let status = resp.status();
        let body = resp
            .text()
            .await
            .map_err(|err| ProviderError::Network(sanitize_error_body(&err.to_string(), api_key)))?;
        if !status.is_success() {
            return Err(ProviderError::Http {
                status: status.as_u16(),
                message: sanitize_error_body(&body, api_key),
            });
        }

        let json: Value = serde_json::from_str(&body)
            .map_err(|err| ProviderError::ResponseParse(err.to_string()))?;
        let text = extract_json_path(&json, text_path).ok_or_else(|| {
            ProviderError::ResponseParse(format!(
                "Could not extract response text at JSON path '{text_path}'."
            ))
        })?;

        if let Some(cb) = on_delta {
            cb(StreamChunk {
                request_id: request.request_id.clone(),
                provider_id: profile.id.clone(),
                model: model.to_string(),
                delta_text: text.clone(),
                delta_reasoning: None,
                done: true,
                usage: None,
            });
        }

        Ok(InferenceResponse {
            request_id: request.request_id.clone(),
            provider_id: profile.id.clone(),
            model: model.to_string(),
            category: request.category,
            text,
            reasoning_text: None,
            usage: None,
            latency_ms: started.elapsed().as_millis() as u64,
            used_fallback: false,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_nested_dot_path_with_array_index() {
        let sample = json!({
            "choices": [{ "message": { "content": "Hello from custom API" } }],
            "output": { "text": "Direct text" }
        });
        assert_eq!(
            extract_json_path(&sample, "choices.0.message.content").as_deref(),
            Some("Hello from custom API")
        );
        assert_eq!(
            extract_json_path(&sample, "output.text").as_deref(),
            Some("Direct text")
        );
        assert!(extract_json_path(&sample, "missing.path").is_none());
    }
}
