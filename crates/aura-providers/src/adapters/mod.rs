pub mod anthropic;
pub mod custom_http;
pub mod gemini;
pub mod ollama;
pub mod openai;

use crate::security::redact_secrets;
use crate::types::{
    ConnectionTestResult, InferenceRequest, InferenceResponse, ProviderError, StreamChunk,
};
use async_trait::async_trait;
use aura_core::{ProviderKind, ProviderProfile};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use std::str::FromStr;

pub type DeltaCallback = Box<dyn Fn(StreamChunk) + Send + Sync>;

#[async_trait]
pub trait ProviderAdapter: Send + Sync {
    async fn test_connection(
        &self,
        client: &reqwest::Client,
        profile: &ProviderProfile,
        api_key: Option<&str>,
    ) -> ConnectionTestResult;

    async fn complete(
        &self,
        client: &reqwest::Client,
        profile: &ProviderProfile,
        model: &str,
        api_key: Option<&str>,
        request: &InferenceRequest,
        on_delta: Option<&DeltaCallback>,
    ) -> Result<InferenceResponse, ProviderError>;
}

pub fn adapter_for(kind: ProviderKind) -> Box<dyn ProviderAdapter> {
    match kind {
        ProviderKind::Openai | ProviderKind::OpenaiCompatible => {
            Box::new(openai::OpenAiAdapter)
        }
        ProviderKind::Anthropic => Box::new(anthropic::AnthropicAdapter),
        ProviderKind::Gemini => Box::new(gemini::GeminiAdapter),
        ProviderKind::Ollama => Box::new(ollama::OllamaAdapter),
        ProviderKind::CustomHttp => Box::new(custom_http::CustomHttpAdapter),
    }
}

pub(crate) fn join_url(base: &str, path: &str) -> String {
    let trimmed_base = base.trim_end_matches('/');
    let trimmed_path = path.trim_start_matches('/');
    format!("{trimmed_base}/{trimmed_path}")
}

pub(crate) fn apply_custom_headers(
    headers: &mut HeaderMap,
    profile: &ProviderProfile,
) -> Result<(), ProviderError> {
    for h in &profile.custom_headers {
        let name = HeaderName::from_str(h.name.trim())
            .map_err(|e| ProviderError::Config(format!("Invalid header name '{}': {e}", h.name)))?;
        let value = HeaderValue::from_str(h.value.trim())
            .map_err(|e| ProviderError::Config(format!("Invalid header value for '{}': {e}", h.name)))?;
        headers.insert(name, value);
    }
    Ok(())
}

pub(crate) fn sanitize_error_body(raw: &str, api_key: Option<&str>) -> String {
    let truncated = if raw.len() > 500 {
        format!("{}…", &raw[..500])
    } else {
        raw.to_string()
    };
    match api_key {
        Some(key) if !key.is_empty() => redact_secrets(&truncated, &[key]),
        _ => redact_secrets(&truncated, &[]),
    }
}
