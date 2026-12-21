//! `aura-core` — Shared domain logic for Project AURA.
//!
//! Intentionally free of GUI/WebView dependencies so settings persistence,
//! shortcut validation, platform metadata, and runtime state transitions
//! can be unit-tested on every OS and reused by CLI tools or daemons.

pub mod agents;
pub mod automation;
pub mod companion;
pub mod mcp;
pub mod platform;
pub mod presence;
pub mod providers;
pub mod settings;
pub mod shortcuts;
pub mod state;
pub mod vision;
pub mod voice;

pub use agents::{
    AgentPreferences, DEFAULT_MAX_PARALLEL_TASKS, DEFAULT_MAX_RETRIES_PER_STEP,
    DEFAULT_MAX_STEPS_PER_PLAN, KNOWN_SPECIALIST_IDS, MAX_PARALLEL_TASKS, MAX_RETRIES_PER_STEP,
    MAX_STEPS_PER_PLAN, MIN_PARALLEL_TASKS,
};
pub use automation::{
    AutomationPreferences, DEFAULT_EMERGENCY_STOP_SHORTCUT, DEFAULT_MAX_STEPS_PER_TASK,
    MAX_MAX_STEPS_PER_TASK, MIN_MAX_STEPS_PER_TASK,
};
pub use companion::{
    CompanionPreferences, DEFAULT_COMPANION_PORT, DEFAULT_MAX_BANDWIDTH_KBPS,
    DEFAULT_PAIRING_TTL_SECS, DEFAULT_SESSION_TTL_HOURS, MAX_BANDWIDTH_KBPS,
    MAX_PAIRING_TTL_SECS, MAX_SESSION_TTL_HOURS, MIN_BANDWIDTH_KBPS, MIN_COMPANION_PORT,
    MIN_PAIRING_TTL_SECS, MIN_SESSION_TTL_HOURS,
};
pub use mcp::{
    McpAuthKind, McpPluginPreferences, McpServerConfig, McpTransportKind, PluginCategory,
    PluginPermission, DEFAULT_MAX_RESTART_ATTEMPTS, DEFAULT_MCP_TIMEOUT_MS, MAX_MCP_TIMEOUT_MS,
    MIN_MCP_TIMEOUT_MS,
};
pub use platform::{collect_platform_info, PlatformInfo};
pub use presence::{
    DesktopNotification, NotificationPreferences, NotificationSeverity, OrbPositionPreset, OrbSize,
};
pub use providers::{
    default_providers, normalize_provider_base_url, validate_provider_headers, validate_providers,
    validate_website_url, CapabilitySource, CategoryRoute, ModelCategory, ModelRoutingConfig,
    ProviderCapabilities, ProviderConfigError, ProviderHeader, ProviderKind, ProviderProfile,
    StreamingConfig, StreamingProtocol, DEFAULT_PROVIDER_TIMEOUT_MS, MAX_PROVIDER_TIMEOUT_MS,
    MIN_PROVIDER_TIMEOUT_MS,
};
pub use settings::{
    AccentPreset, AuraSettings, MemoryPreferences, SafetyPolicyTier, SettingsError, SettingsStore,
    ShortcutConfig, ThemeMode, WindowPreferences, SETTINGS_SCHEMA_VERSION,
};
pub use shortcuts::{
    validate_shortcut, validate_shortcut_bindings, validate_shortcut_pair, ShortcutError,
};
pub use state::{AssistantMode, RuntimeSnapshot, ShortcutRegistrationStatus};
pub use vision::{ScreenCaptureMode, VisionPreferences};
pub use voice::{ListeningMode, VoicePipelineMode, VoicePreferences};
