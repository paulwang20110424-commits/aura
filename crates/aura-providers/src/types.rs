use crate::credentials::CredentialError;
use crate::security::SecurityError;
use aura_core::{ModelCategory, ProviderProfile};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use thiserror::Error;

pub fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

#[derive(Debug, Error)]
pub enum ProviderError {
    #[error("Provider '{0}' was not found.")]
    NotFound(String),
    #[error("Provider '{0}' is disabled.")]
    Disabled(String),
    #[error("No route or active provider configured for category '{0}'.")]
    NoRoute(String),
    #[error("Provider '{provider}' does not declare support for '{capability}'.")]
    UnsupportedCapability { provider: String, capability: String },
    #[error("Missing API key in OS secure storage for provider '{0}'.")]
    MissingApiKey(String),
    #[error("Security policy rejected endpoint: {0}")]
    Security(#[from] SecurityError),
    #[error("Credential storage error: {0}")]
    Credential(#[from] CredentialError),
    #[error("HTTP error ({status}): {message}")]
    Http { status: u16, message: String },
    #[error("Network/timeout error: {0}")]
    Network(String),
    #[error("Failed to parse provider response: {0}")]
    ResponseParse(String),
    #[error("Configuration error: {0}")]
    Config(String),
}

impl ProviderError {
    pub fn is_retryable_for_fallback(&self) -> bool {
        match self {
            Self::Network(_) => true,
            Self::Http { status, .. } => *status == 429 || *status >= 500,
            _ => false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MessageRole {
    System,
    User,
    Assistant,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ImageAttachment {
    pub id: String,
    pub mime_type: String,
    pub data_base64: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: MessageRole,
    pub content: String,
    #[serde(default)]
    pub images: Vec<ImageAttachment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InferenceRequest {
    pub request_id: String,
    pub category: ModelCategory,
    #[serde(default)]
    pub provider_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    pub messages: Vec<ChatMessage>,
    #[serde(default)]
    pub stream: Option<bool>,
    #[serde(default)]
    pub temperature: Option<f32>,
    #[serde(default)]
    pub max_tokens: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
}

impl TokenUsage {
    pub fn from_parts(prompt: u64, completion: u64) -> Self {
        Self {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: prompt + completion,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InferenceResponse {
    pub request_id: String,
    pub provider_id: String,
    pub model: String,
    pub category: ModelCategory,
    pub text: String,
    pub reasoning_text: Option<String>,
    pub usage: Option<TokenUsage>,
    pub latency_ms: u64,
    pub used_fallback: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StreamChunk {
    pub request_id: String,
    pub provider_id: String,
    pub model: String,
    pub delta_text: String,
    pub delta_reasoning: Option<String>,
    pub done: bool,
    pub usage: Option<TokenUsage>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConnectionTestResult {
    pub provider_id: String,
    pub ok: bool,
    pub status_code: Option<u16>,
    pub latency_ms: u64,
    pub message: String,
    pub error_detail: Option<String>,
    pub discovered_models: Vec<String>,
    pub tested_at_ms: u64,
}

/// Safe frontend projection of a provider profile. Strictly omits raw secrets.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderRuntimeStatus {
    pub profile: ProviderProfile,
    pub has_api_key: bool,
    pub api_key_hint: Option<String>,
    pub credential_backend: String,
    pub last_test: Option<ConnectionTestResult>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ProviderUsageRecord {
    pub provider_id: String,
    pub model: String,
    pub category: String,
    pub requests: u64,
    pub errors: u64,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
    pub total_tokens: u64,
    pub total_latency_ms: u64,
    pub last_error: Option<String>,
    pub last_used_ms: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UsageSummary {
    pub total_requests: u64,
    pub total_errors: u64,
    pub total_prompt_tokens: u64,
    pub total_completion_tokens: u64,
    pub total_tokens: u64,
    pub records: Vec<ProviderUsageRecord>,
}

#[derive(Debug, Default)]
pub struct UsageLedger {
    records: Mutex<BTreeMap<String, ProviderUsageRecord>>,
}

impl UsageLedger {
    pub fn record_success(
        &self,
        provider_id: &str,
        model: &str,
        category: ModelCategory,
        usage: Option<&TokenUsage>,
        latency_ms: u64,
    ) {
        let key = format!("{provider_id}::{model}::{}", category.as_str());
        let mut map = self.records.lock().expect("usage ledger mutex");
        let entry = map.entry(key).or_insert_with(|| ProviderUsageRecord {
            provider_id: provider_id.to_string(),
            model: model.to_string(),
            category: category.as_str().to_string(),
            ..Default::default()
        });
        entry.requests += 1;
        entry.total_latency_ms += latency_ms;
        entry.last_used_ms = now_unix_ms();
        if let Some(u) = usage {
            entry.prompt_tokens += u.prompt_tokens;
            entry.completion_tokens += u.completion_tokens;
            entry.total_tokens += u.total_tokens;
        }
    }

    pub fn record_error(
        &self,
        provider_id: &str,
        model: &str,
        category: ModelCategory,
        error_msg: &str,
        latency_ms: u64,
    ) {
        let key = format!("{provider_id}::{model}::{}", category.as_str());
        let mut map = self.records.lock().expect("usage ledger mutex");
        let entry = map.entry(key).or_insert_with(|| ProviderUsageRecord {
            provider_id: provider_id.to_string(),
            model: model.to_string(),
            category: category.as_str().to_string(),
            ..Default::default()
        });
        entry.requests += 1;
        entry.errors += 1;
        entry.total_latency_ms += latency_ms;
        entry.last_error = Some(error_msg.to_string());
        entry.last_used_ms = now_unix_ms();
    }

    pub fn summary(&self) -> UsageSummary {
        let map = self.records.lock().expect("usage ledger mutex");
        let mut summary = UsageSummary::default();
        for rec in map.values() {
            summary.total_requests += rec.requests;
            summary.total_errors += rec.errors;
            summary.total_prompt_tokens += rec.prompt_tokens;
            summary.total_completion_tokens += rec.completion_tokens;
            summary.total_tokens += rec.total_tokens;
            summary.records.push(rec.clone());
        }
        summary
    }

    pub fn reset(&self) {
        self.records.lock().expect("usage ledger mutex").clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usage_ledger_aggregates_and_resets() {
        let ledger = UsageLedger::default();
        let u = TokenUsage::from_parts(120, 45);
        ledger.record_success("openai", "gpt-4.1", ModelCategory::GeneralText, Some(&u), 350);
        ledger.record_error("openai", "gpt-4.1", ModelCategory::GeneralText, "429 rate limit", 120);
        let summary = ledger.summary();
        assert_eq!(summary.total_requests, 2);
        assert_eq!(summary.total_errors, 1);
        assert_eq!(summary.total_tokens, 165);
        ledger.reset();
        assert_eq!(ledger.summary().total_requests, 0);
    }
}
