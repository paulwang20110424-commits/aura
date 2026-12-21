use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use thiserror::Error;

pub const DEFAULT_PROVIDER_TIMEOUT_MS: u64 = 30_000;
pub const MIN_PROVIDER_TIMEOUT_MS: u64 = 1_000;
pub const MAX_PROVIDER_TIMEOUT_MS: u64 = 300_000;

fn default_timeout_ms() -> u64 {
    DEFAULT_PROVIDER_TIMEOUT_MS
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum ProviderConfigError {
    #[error("Provider id cannot be empty.")]
    EmptyId,
    #[error("Provider display name cannot be empty.")]
    EmptyName,
    #[error("Provider base URL cannot be empty.")]
    EmptyBaseUrl,
    #[error("Official website URL must be a valid http:// or https:// URL without credentials or whitespace: {0}")]
    InvalidWebsiteUrl(String),
    #[error("Provider default model cannot be empty.")]
    EmptyModel,
    #[error("Duplicate provider id: {0}")]
    DuplicateId(String),
    #[error("Timeout must be between {MIN_PROVIDER_TIMEOUT_MS}ms and {MAX_PROVIDER_TIMEOUT_MS}ms (got {0}ms).")]
    InvalidTimeout(u64),
    #[error("Custom header name cannot be empty or contain control characters: {0}")]
    InvalidHeaderName(String),
    #[error("Custom header '{0}' is forbidden for security reasons.")]
    ForbiddenHeader(String),
    #[error("Custom header value for '{0}' contains invalid CR/LF control characters.")]
    InvalidHeaderValue(String),
    #[error("Route for category '{category}' references unknown provider '{provider_id}'.")]
    UnknownRouteProvider {
        category: String,
        provider_id: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    Openai,
    Anthropic,
    Gemini,
    Ollama,
    OpenaiCompatible,
    CustomHttp,
}

impl ProviderKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Openai => "OpenAI",
            Self::Anthropic => "Anthropic",
            Self::Gemini => "Google Gemini",
            Self::Ollama => "Ollama (Local)",
            Self::OpenaiCompatible => "OpenAI-Compatible",
            Self::CustomHttp => "Custom HTTP API",
        }
    }
}

/// Seven distinct task categories supported by the AURA Model Hub router.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ModelCategory {
    GeneralText,
    Reasoning,
    Vision,
    RealtimeAudio,
    SpeechToText,
    TextToSpeech,
    Embeddings,
}

impl ModelCategory {
    pub const fn all() -> [ModelCategory; 7] {
        [
            Self::GeneralText,
            Self::Reasoning,
            Self::Vision,
            Self::RealtimeAudio,
            Self::SpeechToText,
            Self::TextToSpeech,
            Self::Embeddings,
        ]
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::GeneralText => "general_text",
            Self::Reasoning => "reasoning",
            Self::Vision => "vision",
            Self::RealtimeAudio => "realtime_audio",
            Self::SpeechToText => "speech_to_text",
            Self::TextToSpeech => "text_to_speech",
            Self::Embeddings => "embeddings",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::GeneralText => "General Text",
            Self::Reasoning => "Reasoning",
            Self::Vision => "Vision",
            Self::RealtimeAudio => "Real-Time Audio",
            Self::SpeechToText => "Speech-to-Text",
            Self::TextToSpeech => "Text-to-Speech",
            Self::Embeddings => "Embeddings",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum StreamingProtocol {
    #[default]
    Sse,
    Ndjson,
    None,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StreamingConfig {
    pub enabled: bool,
    pub protocol: StreamingProtocol,
}

impl Default for StreamingConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            protocol: StreamingProtocol::Sse,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum CapabilitySource {
    #[default]
    Preset,
    UserConfigured,
    Probed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCapabilities {
    pub supported_categories: Vec<ModelCategory>,
    pub supports_streaming: bool,
    pub supports_tool_calling: bool,
    pub supports_json_mode: bool,
    pub supports_vision_input: bool,
    pub supports_system_prompt: bool,
    pub supports_usage_reporting: bool,
    pub source: CapabilitySource,
}

impl Default for ProviderCapabilities {
    fn default() -> Self {
        Self::default_for_kind(ProviderKind::OpenaiCompatible)
    }
}

impl ProviderCapabilities {
    /// Returns conservative, truthful capability defaults per provider kind.
    /// Generic `OpenaiCompatible` and `CustomHttp` endpoints never assume
    /// vision, audio, STT/TTS, or embeddings unless the user configures them
    /// or probing verifies support.
    pub fn default_for_kind(kind: ProviderKind) -> Self {
        match kind {
            ProviderKind::Openai => Self {
                supported_categories: vec![
                    ModelCategory::GeneralText,
                    ModelCategory::Reasoning,
                    ModelCategory::Vision,
                    ModelCategory::RealtimeAudio,
                    ModelCategory::SpeechToText,
                    ModelCategory::TextToSpeech,
                    ModelCategory::Embeddings,
                ],
                supports_streaming: true,
                supports_tool_calling: true,
                supports_json_mode: true,
                supports_vision_input: true,
                supports_system_prompt: true,
                supports_usage_reporting: true,
                source: CapabilitySource::Preset,
            },
            ProviderKind::Anthropic => Self {
                supported_categories: vec![
                    ModelCategory::GeneralText,
                    ModelCategory::Reasoning,
                    ModelCategory::Vision,
                ],
                supports_streaming: true,
                supports_tool_calling: true,
                supports_json_mode: false,
                supports_vision_input: true,
                supports_system_prompt: true,
                supports_usage_reporting: true,
                source: CapabilitySource::Preset,
            },
            ProviderKind::Gemini => Self {
                supported_categories: vec![
                    ModelCategory::GeneralText,
                    ModelCategory::Reasoning,
                    ModelCategory::Vision,
                    ModelCategory::RealtimeAudio,
                    ModelCategory::Embeddings,
                ],
                supports_streaming: true,
                supports_tool_calling: true,
                supports_json_mode: true,
                supports_vision_input: true,
                supports_system_prompt: true,
                supports_usage_reporting: true,
                source: CapabilitySource::Preset,
            },
            ProviderKind::Ollama => Self {
                supported_categories: vec![
                    ModelCategory::GeneralText,
                    ModelCategory::Reasoning,
                    ModelCategory::Vision,
                    ModelCategory::Embeddings,
                ],
                supports_streaming: true,
                supports_tool_calling: true,
                supports_json_mode: true,
                supports_vision_input: false,
                supports_system_prompt: true,
                supports_usage_reporting: true,
                source: CapabilitySource::Preset,
            },
            ProviderKind::OpenaiCompatible => Self {
                supported_categories: vec![ModelCategory::GeneralText],
                supports_streaming: true,
                supports_tool_calling: false,
                supports_json_mode: false,
                supports_vision_input: false,
                supports_system_prompt: true,
                supports_usage_reporting: false,
                source: CapabilitySource::Preset,
            },
            ProviderKind::CustomHttp => Self {
                supported_categories: vec![ModelCategory::GeneralText],
                supports_streaming: false,
                supports_tool_calling: false,
                supports_json_mode: false,
                supports_vision_input: false,
                supports_system_prompt: true,
                supports_usage_reporting: false,
                source: CapabilitySource::Preset,
            },
        }
    }

    pub fn supports_category(&self, category: ModelCategory) -> bool {
        self.supported_categories.contains(&category)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderHeader {
    pub name: String,
    pub value: String,
}

const FORBIDDEN_HEADER_NAMES: &[&str] = &[
    "host",
    "content-length",
    "transfer-encoding",
    "connection",
    "proxy-authorization",
    "authorization",
    "x-api-key",
    "x-goog-api-key",
];

pub fn validate_provider_headers(headers: &[ProviderHeader]) -> Result<(), ProviderConfigError> {
    for header in headers {
        let name = header.name.trim();
        if name.is_empty()
            || name
                .chars()
                .any(|c| c.is_control() || c.is_whitespace() || c == ':')
        {
            return Err(ProviderConfigError::InvalidHeaderName(name.to_string()));
        }
        let lower = name.to_ascii_lowercase();
        if FORBIDDEN_HEADER_NAMES.contains(&lower.as_str()) {
            return Err(ProviderConfigError::ForbiddenHeader(name.to_string()));
        }
        if header.value.contains('\r') || header.value.contains('\n') {
            return Err(ProviderConfigError::InvalidHeaderValue(name.to_string()));
        }
    }
    Ok(())
}

/// Validates an optional official provider website / console URL.
/// Returns `Ok(None)` when empty/whitespace, rejecting non-HTTP(S) schemes,
/// embedded credentials, control characters, whitespace, and shell metacharacters.
pub fn validate_website_url(raw: &str) -> Result<Option<String>, ProviderConfigError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }

    let lower = trimmed.to_ascii_lowercase();
    let rest = if lower.starts_with("https://") {
        &trimmed[8..]
    } else if lower.starts_with("http://") {
        &trimmed[7..]
    } else {
        return Err(ProviderConfigError::InvalidWebsiteUrl(trimmed.to_string()));
    };

    if trimmed.chars().any(|c| {
        c.is_control()
            || c.is_whitespace()
            || matches!(c, '<' | '>' | '"' | '\'' | '`' | '\\' | ';' | '|' | '&' | '$')
    }) {
        return Err(ProviderConfigError::InvalidWebsiteUrl(trimmed.to_string()));
    }

    let authority_end = rest
        .find(|c| matches!(c, '/' | '?' | '#'))
        .unwrap_or(rest.len());
    let authority = &rest[..authority_end];
    if authority.is_empty() || authority.contains('@') {
        return Err(ProviderConfigError::InvalidWebsiteUrl(trimmed.to_string()));
    }

    Ok(Some(trimmed.to_string()))
}

/// Normalizes a provider API request base URL by trimming whitespace and
/// trailing slashes. For OpenAI and OpenAI-compatible endpoints, strips common
/// pasted endpoint suffixes such as `/chat/completions`, `/completions`, or `/models`.
pub fn normalize_provider_base_url(raw: &str, kind: ProviderKind) -> String {
    let mut normalized = raw.trim().trim_end_matches('/').to_string();
    if matches!(kind, ProviderKind::Openai | ProviderKind::OpenaiCompatible) {
        let lower = normalized.to_ascii_lowercase();
        for suffix in ["/chat/completions", "/completions", "/models"] {
            if lower.ends_with(suffix) {
                let new_len = normalized.len() - suffix.len();
                normalized.truncate(new_len);
                normalized = normalized.trim_end_matches('/').to_string();
                break;
            }
        }
    }
    normalized
}

/// Non-secret model provider metadata stored in `settings.json`.
/// API keys are strictly forbidden here and reside exclusively in OS secure
/// storage via `aura_providers::credentials::CredentialStore`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProviderProfile {
    pub id: String,
    pub name: String,
    pub kind: ProviderKind,
    #[serde(default)]
    pub website_url: Option<String>,
    pub base_url: String,
    pub default_model: String,
    #[serde(default)]
    pub category_models: BTreeMap<ModelCategory, String>,
    #[serde(default)]
    pub custom_headers: Vec<ProviderHeader>,
    #[serde(default = "default_timeout_ms")]
    pub timeout_ms: u64,
    #[serde(default)]
    pub streaming: StreamingConfig,
    #[serde(default)]
    pub options: BTreeMap<String, serde_json::Value>,
    #[serde(default)]
    pub capabilities: ProviderCapabilities,
    #[serde(default = "default_true")]
    pub auto_connect: bool,
    pub enabled: bool,
}

impl ProviderProfile {
    pub fn allow_private_lan(&self) -> bool {
        self.options
            .get("allow_private_lan")
            .and_then(|v| v.as_bool())
            .unwrap_or(false)
    }

    pub fn model_for_category(&self, category: ModelCategory) -> &str {
        self.category_models
            .get(&category)
            .map(String::as_str)
            .filter(|m| !m.trim().is_empty())
            .unwrap_or(&self.default_model)
    }

    pub fn validate(&self) -> Result<(), ProviderConfigError> {
        if self.id.trim().is_empty() {
            return Err(ProviderConfigError::EmptyId);
        }
        if self.name.trim().is_empty() {
            return Err(ProviderConfigError::EmptyName);
        }
        if let Some(ref url) = self.website_url {
            validate_website_url(url)?;
        }
        if self.base_url.trim().is_empty() {
            return Err(ProviderConfigError::EmptyBaseUrl);
        }
        if self.default_model.trim().is_empty() {
            return Err(ProviderConfigError::EmptyModel);
        }
        if !(MIN_PROVIDER_TIMEOUT_MS..=MAX_PROVIDER_TIMEOUT_MS).contains(&self.timeout_ms) {
            return Err(ProviderConfigError::InvalidTimeout(self.timeout_ms));
        }
        validate_provider_headers(&self.custom_headers)?;
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CategoryRoute {
    pub provider_id: String,
    pub model: String,
    #[serde(default)]
    pub fallback_provider_id: Option<String>,
    #[serde(default)]
    pub fallback_model: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct ModelRoutingConfig {
    #[serde(default)]
    pub routes: BTreeMap<ModelCategory, CategoryRoute>,
}

impl ModelRoutingConfig {
    pub fn default_local() -> Self {
        let mut routes = BTreeMap::new();
        routes.insert(
            ModelCategory::GeneralText,
            CategoryRoute {
                provider_id: "ollama-local".to_string(),
                model: "qwen3:4b".to_string(),
                fallback_provider_id: None,
                fallback_model: None,
            },
        );
        routes.insert(
            ModelCategory::Reasoning,
            CategoryRoute {
                provider_id: "ollama-local".to_string(),
                model: "deepseek-r1:7b".to_string(),
                fallback_provider_id: None,
                fallback_model: None,
            },
        );
        routes.insert(
            ModelCategory::Vision,
            CategoryRoute {
                provider_id: "ollama-local".to_string(),
                model: "llava:latest".to_string(),
                fallback_provider_id: None,
                fallback_model: None,
            },
        );
        routes.insert(
            ModelCategory::Embeddings,
            CategoryRoute {
                provider_id: "ollama-local".to_string(),
                model: "nomic-embed-text".to_string(),
                fallback_provider_id: None,
                fallback_model: None,
            },
        );
        Self { routes }
    }

    pub fn validate(&self, providers: &[ProviderProfile]) -> Result<(), ProviderConfigError> {
        let ids: BTreeSet<&str> = providers.iter().map(|p| p.id.as_str()).collect();
        for (category, route) in &self.routes {
            if !route.provider_id.is_empty() && !ids.contains(route.provider_id.as_str()) {
                return Err(ProviderConfigError::UnknownRouteProvider {
                    category: category.as_str().to_string(),
                    provider_id: route.provider_id.clone(),
                });
            }
            if let Some(fb) = &route.fallback_provider_id {
                if !fb.is_empty() && !ids.contains(fb.as_str()) {
                    return Err(ProviderConfigError::UnknownRouteProvider {
                        category: category.as_str().to_string(),
                        provider_id: fb.clone(),
                    });
                }
            }
        }
        Ok(())
    }

    pub fn remove_provider(&mut self, provider_id: &str) {
        self.routes.retain(|_, route| route.provider_id != provider_id);
        for route in self.routes.values_mut() {
            if route.fallback_provider_id.as_deref() == Some(provider_id) {
                route.fallback_provider_id = None;
                route.fallback_model = None;
            }
        }
    }
}

pub fn validate_providers(providers: &[ProviderProfile]) -> Result<(), ProviderConfigError> {
    let mut seen = BTreeSet::new();
    for p in providers {
        p.validate()?;
        if !seen.insert(p.id.as_str()) {
            return Err(ProviderConfigError::DuplicateId(p.id.clone()));
        }
    }
    Ok(())
}

pub fn default_providers() -> Vec<ProviderProfile> {
    let mut ollama_models = BTreeMap::new();
    ollama_models.insert(ModelCategory::GeneralText, "qwen3:4b".to_string());
    ollama_models.insert(ModelCategory::Reasoning, "deepseek-r1:7b".to_string());
    ollama_models.insert(ModelCategory::Vision, "llava:latest".to_string());
    ollama_models.insert(ModelCategory::Embeddings, "nomic-embed-text".to_string());

    let mut openai_models = BTreeMap::new();
    openai_models.insert(ModelCategory::GeneralText, "gpt-4.1".to_string());
    openai_models.insert(ModelCategory::Reasoning, "o4-mini".to_string());
    openai_models.insert(ModelCategory::Vision, "gpt-4.1".to_string());
    openai_models.insert(ModelCategory::RealtimeAudio, "gpt-4o-realtime-preview".to_string());
    openai_models.insert(ModelCategory::SpeechToText, "whisper-1".to_string());
    openai_models.insert(ModelCategory::TextToSpeech, "gpt-4o-mini-tts".to_string());
    openai_models.insert(ModelCategory::Embeddings, "text-embedding-3-small".to_string());

    let mut anthropic_models = BTreeMap::new();
    anthropic_models.insert(ModelCategory::GeneralText, "claude-sonnet-4-20250514".to_string());
    anthropic_models.insert(ModelCategory::Reasoning, "claude-sonnet-4-20250514".to_string());
    anthropic_models.insert(ModelCategory::Vision, "claude-sonnet-4-20250514".to_string());

    let mut anthropic_options = BTreeMap::new();
    anthropic_options.insert(
        "anthropic_version".to_string(),
        serde_json::Value::String("2023-06-01".to_string()),
    );

    let mut gemini_models = BTreeMap::new();
    gemini_models.insert(ModelCategory::GeneralText, "gemini-2.5-pro".to_string());
    gemini_models.insert(ModelCategory::Reasoning, "gemini-2.5-pro".to_string());
    gemini_models.insert(ModelCategory::Vision, "gemini-2.5-pro".to_string());
    gemini_models.insert(ModelCategory::Embeddings, "text-embedding-004".to_string());

    vec![
        ProviderProfile {
            id: "ollama-local".to_string(),
            name: "Ollama (Local)".to_string(),
            kind: ProviderKind::Ollama,
            website_url: Some("https://ollama.com".to_string()),
            base_url: "http://127.0.0.1:11434".to_string(),
            default_model: "qwen3:4b".to_string(),
            category_models: ollama_models,
            custom_headers: Vec::new(),
            timeout_ms: 60_000,
            streaming: StreamingConfig {
                enabled: true,
                protocol: StreamingProtocol::Ndjson,
            },
            options: BTreeMap::new(),
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::Ollama),
            auto_connect: true,
            enabled: true,
        },
        ProviderProfile {
            id: "openai".to_string(),
            name: "OpenAI".to_string(),
            kind: ProviderKind::Openai,
            website_url: Some("https://platform.openai.com".to_string()),
            base_url: "https://api.openai.com/v1".to_string(),
            default_model: "gpt-4.1".to_string(),
            category_models: openai_models,
            custom_headers: Vec::new(),
            timeout_ms: DEFAULT_PROVIDER_TIMEOUT_MS,
            streaming: StreamingConfig {
                enabled: true,
                protocol: StreamingProtocol::Sse,
            },
            options: BTreeMap::new(),
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::Openai),
            auto_connect: true,
            enabled: false,
        },
        ProviderProfile {
            id: "anthropic".to_string(),
            name: "Anthropic".to_string(),
            kind: ProviderKind::Anthropic,
            website_url: Some("https://console.anthropic.com".to_string()),
            base_url: "https://api.anthropic.com/v1".to_string(),
            default_model: "claude-sonnet-4-20250514".to_string(),
            category_models: anthropic_models,
            custom_headers: Vec::new(),
            timeout_ms: DEFAULT_PROVIDER_TIMEOUT_MS,
            streaming: StreamingConfig {
                enabled: true,
                protocol: StreamingProtocol::Sse,
            },
            options: anthropic_options,
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::Anthropic),
            auto_connect: true,
            enabled: false,
        },
        ProviderProfile {
            id: "gemini".to_string(),
            name: "Google Gemini".to_string(),
            kind: ProviderKind::Gemini,
            website_url: Some("https://aistudio.google.com".to_string()),
            base_url: "https://generativelanguage.googleapis.com/v1beta".to_string(),
            default_model: "gemini-2.5-pro".to_string(),
            category_models: gemini_models,
            custom_headers: Vec::new(),
            timeout_ms: DEFAULT_PROVIDER_TIMEOUT_MS,
            streaming: StreamingConfig {
                enabled: true,
                protocol: StreamingProtocol::Sse,
            },
            options: BTreeMap::new(),
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::Gemini),
            auto_connect: true,
            enabled: false,
        },
        ProviderProfile {
            id: "custom-openai".to_string(),
            name: "Custom OpenAI-Compatible".to_string(),
            kind: ProviderKind::OpenaiCompatible,
            website_url: None,
            base_url: "http://127.0.0.1:8080/v1".to_string(),
            default_model: "local-model".to_string(),
            category_models: BTreeMap::new(),
            custom_headers: Vec::new(),
            timeout_ms: DEFAULT_PROVIDER_TIMEOUT_MS,
            streaming: StreamingConfig {
                enabled: true,
                protocol: StreamingProtocol::Sse,
            },
            options: BTreeMap::new(),
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::OpenaiCompatible),
            auto_connect: true,
            enabled: false,
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conservative_defaults_for_generic_providers() {
        let caps = ProviderCapabilities::default_for_kind(ProviderKind::OpenaiCompatible);
        assert_eq!(caps.supported_categories, vec![ModelCategory::GeneralText]);
        assert!(!caps.supports_vision_input);
        assert!(!caps.supports_tool_calling);

        let custom = ProviderCapabilities::default_for_kind(ProviderKind::CustomHttp);
        assert_eq!(custom.supported_categories, vec![ModelCategory::GeneralText]);
        assert!(!custom.supports_streaming);
    }

    #[test]
    fn rejects_forbidden_and_crlf_headers() {
        assert!(validate_provider_headers(&[ProviderHeader {
            name: "X-Custom-Tenant".into(),
            value: "team-a".into(),
        }])
        .is_ok());

        assert!(matches!(
            validate_provider_headers(&[ProviderHeader {
                name: "Host".into(),
                value: "evil.internal".into(),
            }]),
            Err(ProviderConfigError::ForbiddenHeader(_))
        ));

        assert!(matches!(
            validate_provider_headers(&[ProviderHeader {
                name: "Authorization".into(),
                value: "Bearer leaked".into(),
            }]),
            Err(ProviderConfigError::ForbiddenHeader(_))
        ));

        assert!(matches!(
            validate_provider_headers(&[ProviderHeader {
                name: "X-Test".into(),
                value: "ok\r\nInjected: bad".into(),
            }]),
            Err(ProviderConfigError::InvalidHeaderValue(_))
        ));
    }

    #[test]
    fn all_seven_categories_present() {
        assert_eq!(ModelCategory::all().len(), 7);
    }

    #[test]
    fn validates_website_url_and_blocks_unsafe_schemes() {
        assert_eq!(
            validate_website_url("  https://deepseek.com/platform  ").unwrap(),
            Some("https://deepseek.com/platform".to_string())
        );
        assert_eq!(validate_website_url("   ").unwrap(), None);
        assert!(matches!(
            validate_website_url("javascript:alert(1)"),
            Err(ProviderConfigError::InvalidWebsiteUrl(_))
        ));
        assert!(matches!(
            validate_website_url("file:///etc/passwd"),
            Err(ProviderConfigError::InvalidWebsiteUrl(_))
        ));
        assert!(matches!(
            validate_website_url("https://user:pass@example.com"),
            Err(ProviderConfigError::InvalidWebsiteUrl(_))
        ));
        assert!(matches!(
            validate_website_url("https://example.com/a b"),
            Err(ProviderConfigError::InvalidWebsiteUrl(_))
        ));
        assert!(matches!(
            validate_website_url("https://example.com/\nfoo"),
            Err(ProviderConfigError::InvalidWebsiteUrl(_))
        ));
    }

    #[test]
    fn normalizes_openai_chat_completions_suffix() {
        assert_eq!(
            normalize_provider_base_url(
                " https://api.deepseek.com/v1/chat/completions/ ",
                ProviderKind::OpenaiCompatible
            ),
            "https://api.deepseek.com/v1"
        );
        assert_eq!(
            normalize_provider_base_url(
                "https://api.openai.com/v1/models",
                ProviderKind::Openai
            ),
            "https://api.openai.com/v1"
        );
        assert_eq!(
            normalize_provider_base_url(
                "https://example.com/custom/chat/completions///",
                ProviderKind::CustomHttp
            ),
            "https://example.com/custom/chat/completions"
        );
    }

    #[test]
    fn deserializes_legacy_provider_profile_with_defaults() {
        let legacy = serde_json::json!({
            "id": "legacy-openai",
            "name": "Legacy OpenAI",
            "kind": "openai_compatible",
            "base_url": "https://api.example.com/v1",
            "default_model": "gpt-4o-mini",
            "enabled": true
        });
        let profile: ProviderProfile =
            serde_json::from_value(legacy).expect("deserialize legacy profile");
        assert_eq!(profile.website_url, None);
        assert!(profile.auto_connect);
    }
}
