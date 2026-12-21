use crate::adapters::{adapter_for, DeltaCallback};
use crate::capabilities::CapabilityRegistry;
use crate::credentials::CredentialStore;
use crate::security::{
    build_safe_http_client, validate_and_resolve_endpoint, validate_custom_headers,
};
use crate::types::{
    now_unix_ms, ConnectionTestResult, InferenceRequest, InferenceResponse, ProviderError,
    ProviderRuntimeStatus, UsageLedger, UsageSummary,
};
use aura_core::{AuraSettings, ModelCategory, ProviderKind, ProviderProfile};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone)]
pub struct ResolvedRoute {
    pub primary: ProviderProfile,
    pub primary_model: String,
    pub fallback: Option<(ProviderProfile, String)>,
}

/// Central runtime coordinator for provider credentials, SSRF validation,
/// capability checks, category-based routing, and token usage tracking.
pub struct ModelHub {
    credentials: Arc<dyn CredentialStore>,
    usage: UsageLedger,
    last_tests: Mutex<HashMap<String, ConnectionTestResult>>,
}

impl ModelHub {
    pub fn new(credentials: Arc<dyn CredentialStore>) -> Self {
        Self {
            credentials,
            usage: UsageLedger::default(),
            last_tests: Mutex::new(HashMap::new()),
        }
    }

    pub fn credentials(&self) -> &Arc<dyn CredentialStore> {
        &self.credentials
    }

    pub fn usage_summary(&self) -> UsageSummary {
        self.usage.summary()
    }

    pub fn reset_usage(&self) {
        self.usage.reset();
    }

    pub fn list_statuses(&self, settings: &AuraSettings) -> Vec<ProviderRuntimeStatus> {
        let tests = self.last_tests.lock().expect("last_tests mutex");
        settings
            .providers
            .iter()
            .map(|profile| ProviderRuntimeStatus {
                profile: profile.clone(),
                has_api_key: self.credentials.has_api_key(&profile.id),
                api_key_hint: self.credentials.api_key_hint(&profile.id),
                credential_backend: self.credentials.backend_name().to_string(),
                last_test: tests.get(&profile.id).cloned(),
            })
            .collect()
    }

    pub fn forget_provider_cache(&self, provider_id: &str) {
        self.last_tests
            .lock()
            .expect("last_tests mutex")
            .remove(provider_id);
    }

    pub fn last_test(&self, provider_id: &str) -> Option<ConnectionTestResult> {
        self.last_tests
            .lock()
            .expect("last_tests mutex")
            .get(provider_id)
            .cloned()
    }

    /// Returns true when a provider is enabled, opted into auto-connect, and
    /// either requires no API key (Ollama / loopback) or already has a key stored.
    pub fn is_provider_ready_for_auto_connect(&self, profile: &ProviderProfile) -> bool {
        if !profile.enabled || !profile.auto_connect {
            return false;
        }
        if profile.kind == ProviderKind::Ollama || self.credentials.has_api_key(&profile.id) {
            return true;
        }
        let lower = profile.base_url.trim().to_ascii_lowercase();
        let after_scheme = lower
            .strip_prefix("https://")
            .or_else(|| lower.strip_prefix("http://"))
            .unwrap_or(&lower);
        let authority = after_scheme
            .split(['/', '?', '#'])
            .next()
            .unwrap_or("");
        let host = if let Some(stripped) = authority.strip_prefix('[') {
            stripped.split(']').next().unwrap_or("")
        } else {
            authority.split(':').next().unwrap_or("")
        };
        matches!(host, "127.0.0.1" | "localhost" | "::1") || host.ends_with(".localhost")
    }

    /// Resolves which provider & model should handle a request for a given
    /// category, respecting explicit overrides and the capability registry.
    pub fn resolve_route(
        &self,
        settings: &AuraSettings,
        category: ModelCategory,
        explicit_provider_id: Option<&str>,
        explicit_model: Option<&str>,
    ) -> Result<ResolvedRoute, ProviderError> {
        let (target_id, routed_model, fallback_pair) = if let Some(pid) = explicit_provider_id {
            (pid.to_string(), explicit_model.map(String::from), None)
        } else if let Some(route) = settings.model_routing.routes.get(&category) {
            let model = explicit_model
                .map(String::from)
                .unwrap_or_else(|| route.model.clone());
            let fb = route
                .fallback_provider_id
                .as_ref()
                .filter(|id| !id.trim().is_empty())
                .and_then(|fb_id| {
                    let fb_profile = settings.providers.iter().find(|p| &p.id == fb_id)?.clone();
                    if !fb_profile.enabled
                        || !fb_profile.capabilities.supports_category(category)
                    {
                        return None;
                    }
                    let fb_model = route
                        .fallback_model
                        .clone()
                        .filter(|m| !m.trim().is_empty())
                        .unwrap_or_else(|| fb_profile.model_for_category(category).to_string());
                    Some((fb_profile, fb_model))
                });
            (route.provider_id.clone(), Some(model), fb)
        } else {
            (
                settings.active_provider_id.clone(),
                explicit_model.map(String::from),
                None,
            )
        };

        let primary = settings
            .providers
            .iter()
            .find(|p| p.id == target_id)
            .cloned()
            .ok_or_else(|| ProviderError::NotFound(target_id.clone()))?;

        if !primary.enabled {
            return Err(ProviderError::Disabled(primary.name.clone()));
        }

        CapabilityRegistry::ensure_category_supported(&primary, category)?;

        let primary_model = routed_model
            .filter(|m| !m.trim().is_empty())
            .unwrap_or_else(|| primary.model_for_category(category).to_string());

        Ok(ResolvedRoute {
            primary,
            primary_model,
            fallback: fallback_pair,
        })
    }

    /// Runs SSRF + header checks and probes the provider endpoint live using
    /// credentials fetched strictly inside Rust.
    pub async fn test_provider(&self, profile: &ProviderProfile) -> ConnectionTestResult {
        if let Err(err) = validate_custom_headers(&profile.custom_headers) {
            let result = ConnectionTestResult {
                provider_id: profile.id.clone(),
                ok: false,
                status_code: None,
                latency_ms: 0,
                message: "Header policy check failed".to_string(),
                error_detail: Some(err.to_string()),
                discovered_models: Vec::new(),
                tested_at_ms: now_unix_ms(),
            };
            self.last_tests
                .lock()
                .expect("last_tests mutex")
                .insert(profile.id.clone(), result.clone());
            return result;
        }

        if let Err(err) =
            validate_and_resolve_endpoint(&profile.base_url, profile.kind, profile.allow_private_lan())
                .await
        {
            let result = ConnectionTestResult {
                provider_id: profile.id.clone(),
                ok: false,
                status_code: None,
                latency_ms: 0,
                message: "Endpoint blocked by security policy".to_string(),
                error_detail: Some(err.to_string()),
                discovered_models: Vec::new(),
                tested_at_ms: now_unix_ms(),
            };
            self.last_tests
                .lock()
                .expect("last_tests mutex")
                .insert(profile.id.clone(), result.clone());
            return result;
        }

        let client = match build_safe_http_client(profile.timeout_ms) {
            Ok(c) => c,
            Err(err) => {
                return ConnectionTestResult {
                    provider_id: profile.id.clone(),
                    ok: false,
                    status_code: None,
                    latency_ms: 0,
                    message: "HTTP client initialization failed".to_string(),
                    error_detail: Some(err.to_string()),
                    discovered_models: Vec::new(),
                    tested_at_ms: now_unix_ms(),
                };
            }
        };

        let api_key = self.credentials.get_api_key(&profile.id).ok().flatten();
        let adapter = adapter_for(profile.kind);
        let result = adapter
            .test_connection(&client, profile, api_key.as_deref())
            .await;

        self.last_tests
            .lock()
            .expect("last_tests mutex")
            .insert(profile.id.clone(), result.clone());
        result
    }

    pub async fn execute_completion(
        &self,
        settings: &AuraSettings,
        request: &InferenceRequest,
        on_delta: Option<&DeltaCallback>,
    ) -> Result<InferenceResponse, ProviderError> {
        let route = self.resolve_route(
            settings,
            request.category,
            request.provider_id.as_deref(),
            request.model.as_deref(),
        )?;

        let has_images = request.messages.iter().any(|m| !m.images.is_empty());
        if has_images {
            CapabilityRegistry::ensure_vision_input_supported(&route.primary)?;
        }

        match self
            .call_single(&route.primary, &route.primary_model, request, on_delta)
            .await
        {
            Ok(resp) => Ok(resp),
            Err(primary_err) => {
                if primary_err.is_retryable_for_fallback() {
                    if let Some((fb_profile, fb_model)) = route.fallback {
                        let mut fb_resp = self
                            .call_single(&fb_profile, &fb_model, request, on_delta)
                            .await?;
                        fb_resp.used_fallback = true;
                        return Ok(fb_resp);
                    }
                }
                Err(primary_err)
            }
        }
    }

    async fn call_single(
        &self,
        profile: &ProviderProfile,
        model: &str,
        request: &InferenceRequest,
        on_delta: Option<&DeltaCallback>,
    ) -> Result<InferenceResponse, ProviderError> {
        validate_custom_headers(&profile.custom_headers)?;
        validate_and_resolve_endpoint(&profile.base_url, profile.kind, profile.allow_private_lan())
            .await?;
        let client = build_safe_http_client(profile.timeout_ms)?;
        let api_key = self.credentials.get_api_key(&profile.id)?;
        let adapter = adapter_for(profile.kind);

        match adapter
            .complete(&client, profile, model, api_key.as_deref(), request, on_delta)
            .await
        {
            Ok(resp) => {
                self.usage.record_success(
                    &profile.id,
                    model,
                    request.category,
                    resp.usage.as_ref(),
                    resp.latency_ms,
                );
                Ok(resp)
            }
            Err(err) => {
                self.usage.record_error(
                    &profile.id,
                    model,
                    request.category,
                    &err.to_string(),
                    0,
                );
                Err(err)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::credentials::MemoryCredentialStore;
    use aura_core::CategoryRoute;

    #[test]
    fn resolves_category_route_and_fallback() {
        let mut settings = AuraSettings::default();
        // Enable OpenAI as fallback for Reasoning
        if let Some(openai) = settings.providers.iter_mut().find(|p| p.id == "openai") {
            openai.enabled = true;
        }
        settings.model_routing.routes.insert(
            ModelCategory::Reasoning,
            CategoryRoute {
                provider_id: "ollama-local".to_string(),
                model: "deepseek-r1:7b".to_string(),
                fallback_provider_id: Some("openai".to_string()),
                fallback_model: Some("o4-mini".to_string()),
            },
        );

        let hub = ModelHub::new(Arc::new(MemoryCredentialStore::default()));
        let route = hub
            .resolve_route(&settings, ModelCategory::Reasoning, None, None)
            .expect("resolve");
        assert_eq!(route.primary.id, "ollama-local");
        assert_eq!(route.primary_model, "deepseek-r1:7b");
        let (fb, fb_model) = route.fallback.expect("fallback");
        assert_eq!(fb.id, "openai");
        assert_eq!(fb_model, "o4-mini");
    }

    #[test]
    fn rejects_route_when_provider_lacks_capability() {
        let mut settings = AuraSettings::default();
        if let Some(custom) = settings.providers.iter_mut().find(|p| p.id == "custom-openai") {
            custom.enabled = true;
        }
        let hub = ModelHub::new(Arc::new(MemoryCredentialStore::default()));
        let err = hub
            .resolve_route(
                &settings,
                ModelCategory::Vision,
                Some("custom-openai"),
                None,
            )
            .unwrap_err();
        assert!(matches!(err, ProviderError::UnsupportedCapability { .. }));
    }
}
