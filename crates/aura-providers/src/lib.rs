//! `aura-providers` — Universal Model Hub runtime for Project AURA.
//!
//! Design goals:
//! - Keep API keys strictly inside native OS credential storage (`keyring`).
//! - Block SSRF, DNS rebinding to metadata/internal IPs, redirect hijacking,
//!   and CRLF/forbidden headers before any outbound request is constructed.
//! - Never assume generic OpenAI-compatible or custom HTTP endpoints support
//!   every capability; route requests through `CapabilityRegistry`.
//! - Track per-provider and per-category token usage and error diagnostics.

pub mod adapters;
pub mod capabilities;
pub mod credentials;
pub mod router;
pub mod security;
pub mod types;

pub use capabilities::CapabilityRegistry;
pub use credentials::{mask_api_key, CredentialError, CredentialStore, KeyringCredentialStore, MemoryCredentialStore};
pub use router::{ModelHub, ResolvedRoute};
pub use security::{
    build_safe_http_client, redact_secrets, validate_and_resolve_endpoint, validate_custom_headers,
    validate_endpoint_url_syntax, validate_ip_address, SecurityError, ValidatedEndpoint,
};
pub use types::{
    ChatMessage, ConnectionTestResult, ImageAttachment, InferenceRequest, InferenceResponse,
    MessageRole, ProviderError, ProviderRuntimeStatus, ProviderUsageRecord, StreamChunk,
    TokenUsage, UsageLedger, UsageSummary,
};
