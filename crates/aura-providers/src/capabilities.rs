use crate::types::ProviderError;
use aura_core::{CapabilitySource, ModelCategory, ProviderCapabilities, ProviderKind, ProviderProfile};

/// Central capability registry preventing AURA from assuming every
/// OpenAI-compatible or custom HTTP endpoint supports vision, audio, or embeddings.
#[derive(Debug, Default)]
pub struct CapabilityRegistry;

impl CapabilityRegistry {
    pub fn defaults_for(kind: ProviderKind) -> ProviderCapabilities {
        ProviderCapabilities::default_for_kind(kind)
    }

    pub fn ensure_category_supported(
        profile: &ProviderProfile,
        category: ModelCategory,
    ) -> Result<(), ProviderError> {
        if profile.capabilities.supports_category(category) {
            Ok(())
        } else {
            Err(ProviderError::UnsupportedCapability {
                provider: profile.name.clone(),
                capability: category.label().to_string(),
            })
        }
    }

    pub fn ensure_streaming_supported(profile: &ProviderProfile) -> bool {
        profile.streaming.enabled && profile.capabilities.supports_streaming
    }

    pub fn ensure_vision_input_supported(
        profile: &ProviderProfile,
    ) -> Result<(), ProviderError> {
        if profile.capabilities.supports_vision_input
            || profile.capabilities.supports_category(ModelCategory::Vision)
        {
            Ok(())
        } else {
            Err(ProviderError::UnsupportedCapability {
                provider: profile.name.clone(),
                capability: "Vision input (images)".to_string(),
            })
        }
    }

    /// Merges newly probed capabilities without silently stripping explicit
    /// user-configured category overrides.
    pub fn merge_probed_categories(
        existing: &ProviderCapabilities,
        probed: &[ModelCategory],
    ) -> ProviderCapabilities {
        if existing.source == CapabilitySource::UserConfigured {
            return existing.clone();
        }
        let mut merged = existing.supported_categories.clone();
        for cat in probed {
            if !merged.contains(cat) {
                merged.push(*cat);
            }
        }
        ProviderCapabilities {
            supported_categories: merged,
            source: CapabilitySource::Probed,
            ..existing.clone()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use aura_core::StreamingConfig;
    use std::collections::BTreeMap;

    #[test]
    fn rejects_vision_on_conservative_openai_compatible_profile() {
        let profile = ProviderProfile {
            id: "generic".into(),
            name: "Generic Endpoint".into(),
            kind: ProviderKind::OpenaiCompatible,
            website_url: None,
            base_url: "https://example.com/v1".into(),
            default_model: "chat-model".into(),
            category_models: BTreeMap::new(),
            custom_headers: vec![],
            timeout_ms: 30_000,
            streaming: StreamingConfig::default(),
            options: BTreeMap::new(),
            capabilities: ProviderCapabilities::default_for_kind(ProviderKind::OpenaiCompatible),
            auto_connect: true,
            enabled: true,
        };
        assert!(CapabilityRegistry::ensure_category_supported(&profile, ModelCategory::GeneralText).is_ok());
        assert!(matches!(
            CapabilityRegistry::ensure_category_supported(&profile, ModelCategory::Vision),
            Err(ProviderError::UnsupportedCapability { .. })
        ));
    }
}
