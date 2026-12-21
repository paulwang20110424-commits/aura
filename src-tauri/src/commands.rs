use crate::state::AppState;
use crate::{
    autostart, platform, shortcuts, windows, EVENT_AGENTS_STATE, EVENT_COMPANION_STATE,
    EVENT_INFERENCE_DELTA, EVENT_MCP_CHANGED, EVENT_MEMORY_CHANGED, EVENT_NOTIFICATIONS_CHANGED,
    EVENT_PROVIDERS_CHANGED, EVENT_SETTINGS_CHANGED, EVENT_TASK_STATE, EVENT_VISION_STATE,
    EVENT_VOICE_STATE,
};
use aura_agents::{
    AgentControlCenterSnapshot, AgentEventCallback, AgentTaskRecord, InterruptionCommand,
};
use aura_audio::{AudioDeviceInfo, VoiceSnapshot, VoiceState};
use aura_automation::{
    ApprovalDecision, DesktopEnvironmentStatus, TaskEventCallback, TaskSnapshot,
};
use aura_companion::{CompanionEventCallback, CompanionSnapshot, PairingOffer};
use aura_core::{
    normalize_provider_base_url, validate_shortcut_bindings, validate_website_url,
    AgentPreferences, AssistantMode, AuraSettings, AutomationPreferences, CategoryRoute,
    CompanionPreferences, DesktopNotification, McpPluginPreferences, McpServerConfig,
    MemoryPreferences, ModelCategory, ModelRoutingConfig, NotificationSeverity, OrbPositionPreset,
    OrbSize, PluginPermission, ProviderProfile, RuntimeSnapshot, ShortcutConfig,
    ShortcutRegistrationStatus, VisionPreferences, VoicePreferences,
};
use aura_mcp::{McpEcosystemSnapshot, McpEventCallback, PluginManifest};
use aura_memory::{
    MemoryContextSelection, MemoryExportBundle, MemoryImportReport, MemoryKind, MemoryRecord,
    MemorySaveInput, MemorySaveOutcome, MemorySnapshot, MemoryUpdateInput, RetrievedMemory,
};
use aura_providers::adapters::DeltaCallback;
use aura_providers::{
    validate_custom_headers, validate_endpoint_url_syntax, ChatMessage, ConnectionTestResult,
    InferenceRequest, InferenceResponse, MessageRole, ProviderRuntimeStatus, UsageSummary,
};
use aura_vision::{
    CameraDeviceInfo, CapturedFrame, ScreenRegion, VisionAnalyzeRequest, VisionSnapshot,
};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AuraSettings {
    state.settings()
}

#[tauri::command]
pub fn get_settings_path(state: State<'_, AppState>) -> String {
    state.settings_path()
}

#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AuraSettings,
) -> Result<AuraSettings, String> {
    let previous = state.settings();
    let saved = state.save_settings(settings)?;

    if previous.window.show_in_dock != saved.window.show_in_dock {
        platform::apply_dock_visibility(&app, saved.window.show_in_dock);
    }
    if previous.window.orb_always_on_top != saved.window.orb_always_on_top {
        let _ = windows::set_orb_always_on_top(&app, saved.window.orb_always_on_top);
    }
    if previous.window.orb_enabled != saved.window.orb_enabled {
        let _ = windows::set_orb_visibility(&app, saved.window.orb_enabled);
    }
    if previous.window.main_always_on_top != saved.window.main_always_on_top {
        let _ = windows::set_main_always_on_top(&app, saved.window.main_always_on_top);
    }
    if previous.window.orb_size != saved.window.orb_size
        || previous.window.orb_position_preset != saved.window.orb_position_preset
    {
        windows::apply_orb_layout(&app, &saved.window);
    }
    if previous.voice.global_mic_disabled != saved.voice.global_mic_disabled {
        let vs = state
            .voice_engine()
            .set_global_mic_disabled(saved.voice.global_mic_disabled);
        let _ = app.emit(EVENT_VOICE_STATE, &vs);
    }
    if previous.window.launch_at_login != saved.window.launch_at_login {
        let _ = autostart::set_enabled(&app, saved.window.launch_at_login);
    }
    if previous.shortcuts != saved.shortcuts
        || previous.automation.emergency_stop_shortcut != saved.automation.emergency_stop_shortcut
    {
        let statuses = shortcuts::register_configured_shortcuts(
            &app,
            &saved.shortcuts,
            Some(&saved.automation.emergency_stop_shortcut),
        );
        state.set_shortcut_statuses(statuses);
    }

    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    windows::emit_runtime_snapshot(&app);
    Ok(saved)
}

#[tauri::command]
pub fn reset_settings(app: AppHandle, state: State<'_, AppState>) -> Result<AuraSettings, String> {
    let defaults = state.reset_settings()?;
    platform::apply_dock_visibility(&app, defaults.window.show_in_dock);
    let _ = autostart::set_enabled(&app, defaults.window.launch_at_login);
    let _ = windows::set_orb_always_on_top(&app, defaults.window.orb_always_on_top);
    let _ = windows::set_orb_visibility(&app, defaults.window.orb_enabled);
    let _ = windows::set_main_always_on_top(&app, defaults.window.main_always_on_top);
    windows::apply_orb_layout(&app, &defaults.window);
    let vs = state
        .voice_engine()
        .set_global_mic_disabled(defaults.voice.global_mic_disabled);
    let _ = app.emit(EVENT_VOICE_STATE, &vs);
    let statuses = shortcuts::register_configured_shortcuts(
        &app,
        &defaults.shortcuts,
        Some(&defaults.automation.emergency_stop_shortcut),
    );
    state.set_shortcut_statuses(statuses);

    let _ = app.emit(EVENT_SETTINGS_CHANGED, &defaults);
    windows::emit_runtime_snapshot(&app);
    Ok(defaults)
}

#[tauri::command]
pub fn get_runtime_snapshot(app: AppHandle) -> RuntimeSnapshot {
    windows::build_runtime_snapshot(&app)
}

#[tauri::command]
pub fn set_assistant_mode(
    app: AppHandle,
    state: State<'_, AppState>,
    mode: AssistantMode,
) -> RuntimeSnapshot {
    state.set_assistant_mode(mode);
    let snapshot = windows::build_runtime_snapshot(&app);
    windows::emit_runtime_snapshot(&app);
    snapshot
}

#[tauri::command]
pub fn window_minimize(app: AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window(windows::MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main window unavailable.".to_string())?;
    main.minimize().map_err(|e| e.to_string())?;
    windows::emit_runtime_snapshot(&app);
    Ok(())
}

#[tauri::command]
pub fn window_toggle_maximize(app: AppHandle) -> Result<bool, String> {
    let main = app
        .get_webview_window(windows::MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main window unavailable.".to_string())?;
    let is_max = main.is_maximized().unwrap_or(false);
    if is_max {
        main.unmaximize().map_err(|e| e.to_string())?;
    } else {
        main.maximize().map_err(|e| e.to_string())?;
    }
    let next = !is_max;
    windows::emit_runtime_snapshot(&app);
    Ok(next)
}

#[tauri::command]
pub fn window_restore(app: AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window(windows::MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main window unavailable.".to_string())?;
    main.unmaximize().map_err(|e| e.to_string())?;
    main.unminimize().map_err(|e| e.to_string())?;
    main.show().map_err(|e| e.to_string())?;
    main.set_focus().map_err(|e| e.to_string())?;
    windows::emit_runtime_snapshot(&app);
    Ok(())
}

#[tauri::command]
pub fn window_close(app: AppHandle) -> Result<(), String> {
    let main = app
        .get_webview_window(windows::MAIN_WINDOW_LABEL)
        .ok_or_else(|| "Main window unavailable.".to_string())?;
    main.close().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    windows::show_main_window(&app);
}

#[tauri::command]
pub fn toggle_orb(app: AppHandle) -> Result<bool, String> {
    windows::toggle_orb_window(&app)
}

#[tauri::command]
pub fn set_orb_visible(app: AppHandle, visible: bool) -> Result<bool, String> {
    windows::set_orb_visibility(&app, visible)
}

#[tauri::command]
pub fn set_orb_always_on_top(app: AppHandle, pinned: bool) -> Result<bool, String> {
    windows::set_orb_always_on_top(&app, pinned)
}

#[tauri::command]
pub fn update_shortcuts(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcuts_config: ShortcutConfig,
) -> Result<Vec<ShortcutRegistrationStatus>, String> {
    let current = state.settings().shortcuts;
    let quick_voice = if shortcuts_config.quick_voice.trim().is_empty() {
        current.quick_voice.clone()
    } else {
        shortcuts_config.quick_voice.clone()
    };
    let quick_screenshot = if shortcuts_config.quick_screenshot.trim().is_empty() {
        current.quick_screenshot.clone()
    } else {
        shortcuts_config.quick_screenshot.clone()
    };
    let toggle_mic = if shortcuts_config.toggle_mic.trim().is_empty() {
        current.toggle_mic.clone()
    } else {
        shortcuts_config.toggle_mic.clone()
    };
    let pairs = [
        ("toggle_orb", shortcuts_config.toggle_orb.as_str()),
        ("toggle_main", shortcuts_config.toggle_main.as_str()),
        ("quick_voice", quick_voice.as_str()),
        ("quick_screenshot", quick_screenshot.as_str()),
        ("toggle_mic", toggle_mic.as_str()),
    ];
    let norm = validate_shortcut_bindings(&pairs).map_err(|e| e.to_string())?;
    let normalized = ShortcutConfig {
        toggle_orb: norm[0].1.clone(),
        toggle_main: norm[1].1.clone(),
        quick_voice: norm[2].1.clone(),
        quick_screenshot: norm[3].1.clone(),
        toggle_mic: norm[4].1.clone(),
    };

    let previous = current;
    let emergency_stop = state.settings().automation.emergency_stop_shortcut;
    let statuses = shortcuts::register_configured_shortcuts(&app, &normalized, Some(&emergency_stop));

    if statuses.iter().any(|s| !s.registered && s.id != "emergency_stop") {
        // Restore previous bindings if the new pair failed to register.
        let rollback = shortcuts::register_configured_shortcuts(&app, &previous, Some(&emergency_stop));
        state.set_shortcut_statuses(rollback);
        windows::emit_runtime_snapshot(&app);
        let detail = statuses
            .iter()
            .filter_map(|s| s.error.as_deref())
            .collect::<Vec<_>>()
            .join("; ");
        return Err(format!("Failed to register global shortcuts: {detail}"));
    }

    let mut next = state.settings();
    next.shortcuts = normalized;
    let saved = state.save_settings(next)?;
    state.set_shortcut_statuses(statuses.clone());
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    windows::emit_runtime_snapshot(&app);
    Ok(statuses)
}

#[tauri::command]
pub fn set_launch_at_login(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, String> {
    let actual = autostart::set_enabled(&app, enabled)?;
    let mut next = state.settings();
    next.window.launch_at_login = actual;
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    windows::emit_runtime_snapshot(&app);
    Ok(actual)
}

#[tauri::command]
pub fn quit_application(app: AppHandle, state: State<'_, AppState>) {
    state
        .is_quitting
        .store(true, std::sync::atomic::Ordering::SeqCst);
    state.shutdown_all();
    app.exit(0);
}

#[tauri::command]
pub fn list_providers_status(state: State<'_, AppState>) -> Vec<ProviderRuntimeStatus> {
    let settings = state.settings();
    state.model_hub().list_statuses(&settings)
}

#[tauri::command]
pub fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_website_url(&url)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "URL cannot be empty.".to_string())?;

    #[cfg(target_os = "macos")]
    let spawn_result = std::process::Command::new("open").arg(&safe_url).spawn();

    #[cfg(target_os = "windows")]
    let spawn_result = std::process::Command::new("cmd")
        .args(["/C", "start", "", &safe_url])
        .spawn();

    #[cfg(target_os = "linux")]
    let spawn_result = std::process::Command::new("xdg-open").arg(&safe_url).spawn();

    spawn_result
        .map(|_| ())
        .map_err(|e| format!("Failed to open browser: {e}"))
}

fn promote_connected_provider_if_needed(
    state: &AppState,
    connected_id: &str,
    discovered_models: &[String],
) -> Option<AuraSettings> {
    let mut settings = state.settings();
    let hub = state.model_hub();
    let mut changed = false;

    if let Some(provider) = settings.providers.iter_mut().find(|p| p.id == connected_id) {
        if matches!(
            provider.default_model.trim(),
            "local-model" | "custom-model"
        ) && !discovered_models.is_empty()
        {
            provider.default_model = discovered_models[0].clone();
            changed = true;
        }
    }

    let current_active_ok = !settings.active_provider_id.is_empty()
        && hub
            .last_test(&settings.active_provider_id)
            .map(|r| r.ok)
            .unwrap_or(false);

    let connected_profile = settings
        .providers
        .iter()
        .find(|p| p.id == connected_id && p.enabled)
        .cloned();

    if let Some(profile) = connected_profile {
        if !current_active_ok {
            settings.active_provider_id = connected_id.to_string();
            changed = true;
        }

        for cat in [
            ModelCategory::GeneralText,
            ModelCategory::Reasoning,
            ModelCategory::Vision,
        ] {
            if !profile.capabilities.supports_category(cat) {
                continue;
            }
            let route_ok = settings
                .model_routing
                .routes
                .get(&cat)
                .map(|r| {
                    !r.provider_id.is_empty()
                        && hub.last_test(&r.provider_id).map(|t| t.ok).unwrap_or(false)
                })
                .unwrap_or(false);
            if !route_ok {
                let target_model = profile.model_for_category(cat).to_string();
                let needs_update = settings
                    .model_routing
                    .routes
                    .get(&cat)
                    .map(|r| r.provider_id != connected_id || r.model != target_model)
                    .unwrap_or(true);
                if needs_update {
                    let (fb_id, fb_model) = settings
                        .model_routing
                        .routes
                        .get(&cat)
                        .map(|r| (r.fallback_provider_id.clone(), r.fallback_model.clone()))
                        .unwrap_or((None, None));
                    let clear_fb = fb_id.as_deref() == Some(connected_id);
                    settings.model_routing.routes.insert(
                        cat,
                        CategoryRoute {
                            provider_id: connected_id.to_string(),
                            model: target_model,
                            fallback_provider_id: if clear_fb { None } else { fb_id },
                            fallback_model: if clear_fb { None } else { fb_model },
                        },
                    );
                    changed = true;
                }
            }
        }
    }

    if changed {
        state.save_settings(settings).ok()
    } else {
        None
    }
}

#[tauri::command]
pub async fn upsert_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    mut profile: ProviderProfile,
    api_key: Option<String>,
) -> Result<Vec<ProviderRuntimeStatus>, String> {
    profile.base_url = normalize_provider_base_url(&profile.base_url, profile.kind);
    profile.website_url = match profile.website_url.as_deref() {
        Some(url) => validate_website_url(url).map_err(|e| e.to_string())?,
        None => None,
    };

    profile.validate().map_err(|e| e.to_string())?;
    validate_custom_headers(&profile.custom_headers).map_err(|e| e.to_string())?;
    validate_endpoint_url_syntax(&profile.base_url, profile.kind, profile.allow_private_lan())
        .map_err(|e| e.to_string())?;

    let mut next = state.settings();
    if let Some(existing) = next.providers.iter_mut().find(|p| p.id == profile.id) {
        *existing = profile.clone();
    } else {
        next.providers.push(profile.clone());
    }

    let saved = state.save_settings(next)?;
    let hub = state.model_hub();

    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() {
            hub.credentials()
                .set_api_key(&profile.id, trimmed)
                .map_err(|e| e.to_string())?;
        }
    }

    hub.forget_provider_cache(&profile.id);
    let statuses = hub.list_statuses(&saved);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    let _ = app.emit(EVENT_PROVIDERS_CHANGED, &statuses);

    // Automatically connect immediately after saving when eligible.
    if hub.is_provider_ready_for_auto_connect(&profile) {
        let result = hub.test_provider(&profile).await;
        if result.ok {
            if let Some(updated) =
                promote_connected_provider_if_needed(&state, &profile.id, &result.discovered_models)
            {
                let _ = app.emit(EVENT_SETTINGS_CHANGED, &updated);
            }
        }
        let fresh_settings = state.settings();
        let fresh_statuses = hub.list_statuses(&fresh_settings);
        let _ = app.emit(EVENT_PROVIDERS_CHANGED, &fresh_statuses);
        return Ok(fresh_statuses);
    }

    Ok(statuses)
}

pub async fn run_auto_connect_all(app: &AppHandle) -> Vec<ProviderRuntimeStatus> {
    let state = app.state::<AppState>();
    let settings = state.settings();
    let hub = state.model_hub();

    let candidates: Vec<ProviderProfile> = settings
        .providers
        .iter()
        .filter(|p| hub.is_provider_ready_for_auto_connect(p))
        .cloned()
        .collect();

    let mut handles = Vec::with_capacity(candidates.len());
    for profile in candidates {
        let hub_clone = Arc::clone(&hub);
        handles.push(tauri::async_runtime::spawn(async move {
            let result = hub_clone.test_provider(&profile).await;
            (profile.id, result)
        }));
    }

    let mut succeeded: Vec<(String, ConnectionTestResult)> = Vec::new();
    for handle in handles {
        if let Ok((id, res)) = handle.await {
            if res.ok {
                succeeded.push((id, res));
            }
        }
    }

    if !succeeded.is_empty() {
        let active_id = settings.active_provider_id.clone();
        let preferred_idx = succeeded
            .iter()
            .position(|(id, _)| id == &active_id)
            .unwrap_or(0);
        let (pref_id, pref_res) = &succeeded[preferred_idx];
        if let Some(updated) =
            promote_connected_provider_if_needed(&state, pref_id, &pref_res.discovered_models)
        {
            let _ = app.emit(EVENT_SETTINGS_CHANGED, &updated);
        }
    }

    let fresh_settings = state.settings();
    let statuses = hub.list_statuses(&fresh_settings);
    let _ = app.emit(EVENT_PROVIDERS_CHANGED, &statuses);
    statuses
}

#[tauri::command]
pub async fn auto_connect_providers(app: AppHandle) -> Result<Vec<ProviderRuntimeStatus>, String> {
    Ok(run_auto_connect_all(&app).await)
}

#[tauri::command]
pub fn delete_provider(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<ProviderRuntimeStatus>, String> {
    let mut next = state.settings();
    let before = next.providers.len();
    next.providers.retain(|p| p.id != provider_id);
    if next.providers.len() == before {
        return Err(format!("Provider '{provider_id}' not found."));
    }

    next.model_routing.remove_provider(&provider_id);
    if next.active_provider_id == provider_id {
        next.active_provider_id = next
            .providers
            .iter()
            .find(|p| p.enabled)
            .or_else(|| next.providers.first())
            .map(|p| p.id.clone())
            .unwrap_or_default();
    }

    let saved = state.save_settings(next)?;
    let hub = state.model_hub();
    let _ = hub.credentials().delete_api_key(&provider_id);
    hub.forget_provider_cache(&provider_id);

    let statuses = hub.list_statuses(&saved);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    let _ = app.emit(EVENT_PROVIDERS_CHANGED, &statuses);
    Ok(statuses)
}

#[tauri::command]
pub fn clear_provider_api_key(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<Vec<ProviderRuntimeStatus>, String> {
    let hub = state.model_hub();
    hub.credentials()
        .delete_api_key(&provider_id)
        .map_err(|e| e.to_string())?;
    hub.forget_provider_cache(&provider_id);

    let saved = state.settings();
    let statuses = hub.list_statuses(&saved);
    let _ = app.emit(EVENT_PROVIDERS_CHANGED, &statuses);
    Ok(statuses)
}

#[tauri::command]
pub async fn test_provider_connection(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
) -> Result<ConnectionTestResult, String> {
    let settings = state.settings();
    let profile = settings
        .providers
        .iter()
        .find(|p| p.id == provider_id)
        .cloned()
        .ok_or_else(|| format!("Provider '{provider_id}' not found."))?;

    let hub = state.model_hub();
    let result = hub.test_provider(&profile).await;
    let statuses = hub.list_statuses(&settings);
    let _ = app.emit(EVENT_PROVIDERS_CHANGED, &statuses);
    Ok(result)
}

#[tauri::command]
pub fn update_model_routing(
    app: AppHandle,
    state: State<'_, AppState>,
    routing: ModelRoutingConfig,
) -> Result<AuraSettings, String> {
    let mut next = state.settings();
    routing
        .validate(&next.providers)
        .map_err(|e| e.to_string())?;
    next.model_routing = routing;
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

#[tauri::command]
pub fn get_usage_summary(state: State<'_, AppState>) -> UsageSummary {
    state.model_hub().usage_summary()
}

#[tauri::command]
pub fn reset_usage_summary(state: State<'_, AppState>) -> UsageSummary {
    let hub = state.model_hub();
    hub.reset_usage();
    hub.usage_summary()
}

#[tauri::command]
pub async fn run_assistant_prompt(
    app: AppHandle,
    state: State<'_, AppState>,
    request: InferenceRequest,
) -> Result<InferenceResponse, String> {
    let settings = state.settings();
    let hub = state.model_hub();

    // Inject ONLY relevant bounded memories (never dumps the whole SQLite database).
    let mut enriched_request = request;
    if settings.memory.enabled && settings.memory.auto_retrieve {
        if let Some(last_user) = enriched_request
            .messages
            .iter()
            .rev()
            .find(|m| m.role == MessageRole::User)
            .map(|m| m.content.clone())
        {
            let ctx = state
                .memory_engine()
                .select_context(&last_user, &settings.memory);
            if !ctx.items.is_empty() && !ctx.formatted_prompt_block.is_empty() {
                enriched_request.messages.insert(
                    0,
                    ChatMessage {
                        role: MessageRole::System,
                        content: ctx.formatted_prompt_block,
                        images: Vec::new(),
                    },
                );
            }
        }
    }

    let app_for_stream = app.clone();
    let callback: DeltaCallback = Box::new(move |chunk| {
        let _ = app_for_stream.emit(EVENT_INFERENCE_DELTA, &chunk);
    });

    hub.execute_completion(&settings, &enriched_request, Some(&callback))
        .await
        .map_err(|err| err.to_string())
}

fn sync_orb_mode_from_voice(app: &AppHandle, state: VoiceState) {
    let mapped = match state {
        VoiceState::Idle => AssistantMode::Idle,
        VoiceState::Listening | VoiceState::Interrupted => AssistantMode::Listening,
        VoiceState::Processing | VoiceState::Reconnecting => AssistantMode::Thinking,
        VoiceState::Speaking => AssistantMode::Speaking,
        VoiceState::Error => AssistantMode::Paused,
    };
    app.state::<AppState>().set_assistant_mode(mapped);
    windows::emit_runtime_snapshot(app);
}

#[tauri::command]
pub fn list_audio_devices(state: State<'_, AppState>) -> Vec<AudioDeviceInfo> {
    state.voice_engine().list_microphones()
}

#[tauri::command]
pub fn get_voice_snapshot(state: State<'_, AppState>) -> VoiceSnapshot {
    state.voice_engine().snapshot()
}

#[tauri::command]
pub fn open_system_privacy_settings(pane: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        let uri = match pane.as_str() {
            "accessibility" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility"
            }
            "screen_recording" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"
            }
            "automation" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Automation"
            }
            "microphone" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"
            }
            "camera" => {
                "x-apple.systempreferences:com.apple.preference.security?Privacy_Camera"
            }
            _ => return Err(format!("Unknown privacy pane '{pane}'.")),
        };
        std::process::Command::new("/usr/bin/open")
            .arg(uri)
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Failed to open System Settings: {e}"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = pane;
        Err("Direct privacy pane shortcut is currently supported on macOS; open your OS Settings manually.".to_string())
    }
}

#[tauri::command]
pub async fn start_voice_session(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<VoiceSnapshot, String> {
    let settings = state.settings();
    let app_cb = app.clone();
    let on_snapshot: Arc<dyn Fn(VoiceSnapshot) + Send + Sync> = Arc::new(move |snap| {
        sync_orb_mode_from_voice(&app_cb, snap.state);
        let _ = app_cb.emit(EVENT_VOICE_STATE, &snap);
    });

    let snap = state
        .voice_engine()
        .start_session(settings, on_snapshot)
        .map_err(|e| e.to_string())?;
    sync_orb_mode_from_voice(&app, snap.state);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    Ok(snap)
}

#[tauri::command]
pub fn stop_voice_session(app: AppHandle, state: State<'_, AppState>) -> VoiceSnapshot {
    let snap = state.voice_engine().stop_session();
    sync_orb_mode_from_voice(&app, snap.state);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    snap
}

#[tauri::command]
pub fn set_voice_muted(
    app: AppHandle,
    state: State<'_, AppState>,
    muted: bool,
) -> VoiceSnapshot {
    let snap = state.voice_engine().set_muted(muted);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    snap
}

#[tauri::command]
pub fn interrupt_voice(app: AppHandle, state: State<'_, AppState>) -> VoiceSnapshot {
    let (snap, _stop_ms) = state.voice_engine().trigger_barge_in();
    sync_orb_mode_from_voice(&app, snap.state);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    snap
}

#[tauri::command]
pub fn push_to_talk_set(
    app: AppHandle,
    state: State<'_, AppState>,
    active: bool,
) -> VoiceSnapshot {
    let snap = state.voice_engine().set_push_to_talk(active);
    sync_orb_mode_from_voice(&app, snap.state);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    snap
}

#[tauri::command]
pub fn update_voice_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    voice: VoicePreferences,
) -> Result<AuraSettings, String> {
    voice.validate()?;
    let mut next = state.settings();
    let previous_mic_disabled = next.voice.global_mic_disabled;
    next.voice = voice;
    let saved = state.save_settings(next)?;
    if previous_mic_disabled != saved.voice.global_mic_disabled {
        let vs = state
            .voice_engine()
            .set_global_mic_disabled(saved.voice.global_mic_disabled);
        let _ = app.emit(EVENT_VOICE_STATE, &vs);
    }
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

#[tauri::command]
pub fn list_camera_devices(state: State<'_, AppState>) -> Vec<CameraDeviceInfo> {
    let mut cams = state.vision_engine().list_cameras();
    cams.extend(state.companion_gateway().list_companion_cameras());
    cams
}

#[tauri::command]
pub fn get_vision_snapshot(state: State<'_, AppState>) -> VisionSnapshot {
    let settings = state.settings();
    state.vision_engine().snapshot(&settings)
}

#[tauri::command]
pub fn set_camera_active(
    app: AppHandle,
    state: State<'_, AppState>,
    active: bool,
    device_id: Option<String>,
    device_name: Option<String>,
) -> VisionSnapshot {
    let settings = state.settings();
    let snap = state
        .vision_engine()
        .set_camera_active(active, device_id, device_name, &settings);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    snap
}

#[tauri::command]
pub fn report_camera_disconnected(
    app: AppHandle,
    state: State<'_, AppState>,
    reason: String,
) -> VisionSnapshot {
    let settings = state.settings();
    let snap = state
        .vision_engine()
        .report_camera_disconnected(reason, &settings);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    snap
}

#[tauri::command]
pub fn submit_camera_frame(
    app: AppHandle,
    state: State<'_, AppState>,
    data_base64: String,
    source: String,
    label: Option<String>,
    force: bool,
) -> Result<(Option<CapturedFrame>, VisionSnapshot), String> {
    let settings = state.settings();
    let result = state
        .vision_engine()
        .ingest_frame(&data_base64, &source, label, &settings.vision, force, &settings)
        .map_err(|e| e.to_string())?;
    let _ = app.emit(EVENT_VISION_STATE, &result.1);
    Ok(result)
}

#[tauri::command]
pub async fn capture_screen_frame(
    app: AppHandle,
    state: State<'_, AppState>,
    region: Option<ScreenRegion>,
) -> Result<(CapturedFrame, VisionSnapshot), String> {
    let settings = state.settings();
    let engine = state.vision_engine();
    let res = engine
        .capture_authorized_screen(&settings.vision, region, &settings)
        .await
        .map_err(|e| e.to_string());
    let snap = engine.snapshot(&settings);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    res
}

#[tauri::command]
pub fn stop_all_vision_capture(app: AppHandle, state: State<'_, AppState>) -> VisionSnapshot {
    let settings = state.settings();
    let snap = state.vision_engine().stop_all_capture(&settings);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    snap
}

#[tauri::command]
pub async fn analyze_vision(
    app: AppHandle,
    state: State<'_, AppState>,
    request: VisionAnalyzeRequest,
) -> Result<InferenceResponse, String> {
    let settings = state.settings();
    let engine = state.vision_engine();
    let app_for_stream = app.clone();
    let callback: DeltaCallback = Box::new(move |chunk| {
        let _ = app_for_stream.emit(EVENT_INFERENCE_DELTA, &chunk);
    });
    let resp = engine
        .analyze(&settings, &request, Some(&callback))
        .await
        .map_err(|e| e.to_string())?;
    let snap = engine.snapshot(&settings);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    Ok(resp)
}

#[tauri::command]
pub fn update_vision_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    vision: VisionPreferences,
) -> Result<AuraSettings, String> {
    vision.validate()?;
    let mut next = state.settings();
    next.vision = vision;
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    let snap = state.vision_engine().snapshot(&saved);
    let _ = app.emit(EVENT_VISION_STATE, &snap);
    Ok(saved)
}

fn task_event_cb(app: &AppHandle) -> TaskEventCallback {
    let handle = app.clone();
    Arc::new(move |snap| {
        let _ = handle.emit(EVENT_TASK_STATE, snap);
        let state = handle.state::<AppState>();
        let settings = state.settings();
        if settings.companion.allow_task_notifications {
            state.companion_gateway().broadcast_task_notification(snap);
        }
        if settings.notifications.enabled {
            let (should_notify, title, severity) = match snap.status {
                aura_automation::TaskStatus::Completed
                    if settings.notifications.notify_task_complete =>
                {
                    (true, "Task Completed", NotificationSeverity::Success)
                }
                aura_automation::TaskStatus::Failed
                    if settings.notifications.notify_task_failed =>
                {
                    (true, "Task Failed", NotificationSeverity::Error)
                }
                aura_automation::TaskStatus::AwaitingApproval
                    if settings.notifications.notify_approval_required =>
                {
                    (true, "Approval Required", NotificationSeverity::Warning)
                }
                _ => (false, "", NotificationSeverity::Info),
            };
            if should_notify {
                let ts = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                let body = snap
                    .current_operation
                    .clone()
                    .or_else(|| snap.goal.clone())
                    .unwrap_or_else(|| title.to_string());
                let list = state.push_notification(DesktopNotification {
                    id: format!("task-{}-{:?}", snap.task_id.clone().unwrap_or_default(), snap.status),
                    title: title.to_string(),
                    body,
                    severity,
                    source: "computer_use".to_string(),
                    action_section: Some("tasks".to_string()),
                    persistent: settings.notifications.persist_until_dismissed,
                    dismissed: false,
                    created_at_ms: ts,
                });
                let _ = handle.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
            }
        }
    })
}

#[tauri::command]
pub fn get_task_snapshot(state: State<'_, AppState>) -> TaskSnapshot {
    state.computer_use().snapshot()
}

#[tauri::command]
pub async fn get_desktop_environment_status(
    state: State<'_, AppState>,
) -> Result<DesktopEnvironmentStatus, String> {
    Ok(state.computer_use().environment_status().await)
}

#[tauri::command]
pub async fn start_computer_task(
    app: AppHandle,
    state: State<'_, AppState>,
    goal: String,
) -> Result<TaskSnapshot, String> {
    let settings = state.settings();
    state
        .computer_use()
        .start_task(goal, settings, task_event_cb(&app))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pause_computer_task(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<TaskSnapshot, String> {
    let cb = task_event_cb(&app);
    state
        .computer_use()
        .pause_task(&cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resume_computer_task(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<TaskSnapshot, String> {
    let cb = task_event_cb(&app);
    state
        .computer_use()
        .resume_task(&cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn cancel_computer_task(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<TaskSnapshot, String> {
    let cb = task_event_cb(&app);
    state
        .computer_use()
        .cancel_task(&cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn respond_task_approval(
    app: AppHandle,
    state: State<'_, AppState>,
    approval_id: String,
    decision: ApprovalDecision,
) -> Result<TaskSnapshot, String> {
    let cb = task_event_cb(&app);
    state
        .computer_use()
        .respond_approval(&approval_id, decision, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn trigger_emergency_stop(
    app: AppHandle,
    state: State<'_, AppState>,
    reason: Option<String>,
) -> TaskSnapshot {
    let cb = task_event_cb(&app);
    let msg = reason
        .as_deref()
        .unwrap_or("Triggered manually from AURA interface");
    let agent_cb = agent_event_cb(&app);
    let _ = state.agent_orchestrator().stop_all(msg, &agent_cb);
    state.computer_use().trigger_emergency_stop(msg, &cb)
}

#[tauri::command]
pub fn reset_emergency_stop(app: AppHandle, state: State<'_, AppState>) -> TaskSnapshot {
    let cb = task_event_cb(&app);
    state.computer_use().reset_emergency_stop(&cb)
}

#[tauri::command]
pub fn update_automation_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    automation: AutomationPreferences,
) -> Result<AuraSettings, String> {
    automation.validate()?;
    let mut next = state.settings();
    let prev_stop = next.automation.emergency_stop_shortcut.clone();
    next.automation = automation;
    let saved = state.save_settings(next)?;
    if prev_stop != saved.automation.emergency_stop_shortcut {
        let statuses = shortcuts::register_configured_shortcuts(
            &app,
            &saved.shortcuts,
            Some(&saved.automation.emergency_stop_shortcut),
        );
        state.set_shortcut_statuses(statuses);
        windows::emit_runtime_snapshot(&app);
    }
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

fn companion_event_cb(app: &AppHandle) -> CompanionEventCallback {
    let handle = app.clone();
    Arc::new(move |snap| {
        let _ = handle.emit(EVENT_COMPANION_STATE, snap);
    })
}

#[tauri::command]
pub fn get_companion_snapshot(state: State<'_, AppState>) -> CompanionSnapshot {
    state.companion_gateway().snapshot()
}

#[tauri::command]
pub async fn start_companion_gateway(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CompanionSnapshot, String> {
    let settings = state.settings();
    state
        .companion_gateway()
        .start_gateway(settings.companion.clone(), settings, companion_event_cb(&app))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_companion_gateway(app: AppHandle, state: State<'_, AppState>) -> CompanionSnapshot {
    let cb = companion_event_cb(&app);
    state.companion_gateway().stop_gateway(&cb)
}

#[tauri::command]
pub fn create_companion_pairing_offer(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PairingOffer, String> {
    let settings = state.settings();
    let cb = companion_event_cb(&app);
    state
        .companion_gateway()
        .create_pairing_offer(&settings.companion, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn disconnect_companion_device(
    app: AppHandle,
    state: State<'_, AppState>,
    device_id: String,
) -> Result<CompanionSnapshot, String> {
    let cb = companion_event_cb(&app);
    state
        .companion_gateway()
        .disconnect_device(&device_id, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn revoke_companion_device(
    app: AppHandle,
    state: State<'_, AppState>,
    device_id: String,
) -> Result<CompanionSnapshot, String> {
    let cb = companion_event_cb(&app);
    state
        .companion_gateway()
        .revoke_device(&device_id, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn select_phone_camera(
    app: AppHandle,
    state: State<'_, AppState>,
    device_id: Option<String>,
) -> Result<CompanionSnapshot, String> {
    let cb = companion_event_cb(&app);
    let snap = state
        .companion_gateway()
        .select_phone_camera(device_id.as_deref(), &cb)
        .map_err(|e| e.to_string())?;
    let settings = state.settings();
    let vis_snap = state.vision_engine().snapshot(&settings);
    let _ = app.emit(EVENT_VISION_STATE, &vis_snap);
    Ok(snap)
}

#[tauri::command]
pub fn stop_phone_camera(app: AppHandle, state: State<'_, AppState>) -> CompanionSnapshot {
    let cb = companion_event_cb(&app);
    state.companion_gateway().stop_phone_camera(&cb)
}

#[tauri::command]
pub fn update_companion_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    companion: CompanionPreferences,
) -> Result<AuraSettings, String> {
    companion.validate()?;
    let mut next = state.settings();
    let prev_bw = next.companion.max_bandwidth_kbps;
    next.companion = companion;
    let saved = state.save_settings(next)?;
    if prev_bw != saved.companion.max_bandwidth_kbps {
        let cb = companion_event_cb(&app);
        state
            .companion_gateway()
            .update_bandwidth_limit(saved.companion.max_bandwidth_kbps, &cb);
    }
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

fn agent_event_cb(app: &AppHandle) -> AgentEventCallback {
    let handle = app.clone();
    Arc::new(move |snap| {
        let _ = handle.emit(EVENT_AGENTS_STATE, snap);
        let state = handle.state::<AppState>();
        let prefs = state.settings().notifications;
        if prefs.enabled {
            if let Some(latest) = snap.tasks.first() {
                let (should_notify, title, severity) = match latest.status {
                    aura_agents::AgentTaskStatus::Completed if prefs.notify_task_complete => {
                        (true, "Agent Task Completed", NotificationSeverity::Success)
                    }
                    aura_agents::AgentTaskStatus::Failed if prefs.notify_task_failed => {
                        (true, "Agent Task Failed", NotificationSeverity::Error)
                    }
                    _ => (false, "", NotificationSeverity::Info),
                };
                if should_notify {
                    let ts = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let list = state.push_notification(DesktopNotification {
                        id: format!("agent-{}-{:?}", latest.id, latest.status),
                        title: title.to_string(),
                        body: latest.goal.clone(),
                        severity,
                        source: "agents".to_string(),
                        action_section: Some("agents".to_string()),
                        persistent: prefs.persist_until_dismissed,
                        dismissed: false,
                        created_at_ms: ts,
                    });
                    let _ = handle.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
                }
            }
        }
    })
}

#[tauri::command]
pub fn get_agent_control_center(state: State<'_, AppState>) -> AgentControlCenterSnapshot {
    state.agent_orchestrator().snapshot()
}

#[tauri::command]
pub async fn submit_agent_task(
    app: AppHandle,
    state: State<'_, AppState>,
    goal: String,
) -> Result<AgentTaskRecord, String> {
    let settings = state.settings();
    state
        .agent_orchestrator()
        .submit_task(goal, settings, agent_event_cb(&app))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn interrupt_agent_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
    command: InterruptionCommand,
) -> Result<AgentControlCenterSnapshot, String> {
    let settings = state.settings();
    let cb = agent_event_cb(&app);
    state
        .agent_orchestrator()
        .interrupt_task(&task_id, command, settings, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn voice_interrupt_agent(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: Option<String>,
    utterance: String,
) -> Result<(InterruptionCommand, AgentControlCenterSnapshot), String> {
    let settings = state.settings();
    let cb = agent_event_cb(&app);
    state
        .agent_orchestrator()
        .handle_voice_interruption(task_id.as_deref(), &utterance, settings, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn recover_agent_task(
    app: AppHandle,
    state: State<'_, AppState>,
    task_id: String,
) -> Result<AgentControlCenterSnapshot, String> {
    let settings = state.settings();
    state
        .agent_orchestrator()
        .recover_task(&task_id, settings, agent_event_cb(&app))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_agent_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    agents: AgentPreferences,
) -> Result<AuraSettings, String> {
    agents.validate()?;
    let mut next = state.settings();
    next.agents = agents.clone();
    let saved = state.save_settings(next)?;
    let cb = agent_event_cb(&app);
    state.agent_orchestrator().update_preferences(agents, &cb);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

#[tauri::command]
pub fn get_memory_snapshot(state: State<'_, AppState>) -> MemorySnapshot {
    let settings = state.settings();
    state.memory_engine().snapshot(&settings.memory)
}

#[tauri::command]
pub fn search_memories(
    state: State<'_, AppState>,
    query: String,
    kind: Option<MemoryKind>,
    limit: Option<usize>,
) -> Result<Vec<RetrievedMemory>, String> {
    let settings = state.settings();
    state
        .memory_engine()
        .search(&query, kind, limit.unwrap_or(25), &settings.memory)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_memory(
    app: AppHandle,
    state: State<'_, AppState>,
    input: MemorySaveInput,
) -> Result<MemorySaveOutcome, String> {
    let settings = state.settings();
    let outcome = state
        .memory_engine()
        .save_memory(input, &settings.memory)
        .map_err(|e| e.to_string())?;
    let snap = state.memory_engine().snapshot(&settings.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(outcome)
}

#[tauri::command]
pub fn update_memory(
    app: AppHandle,
    state: State<'_, AppState>,
    input: MemoryUpdateInput,
) -> Result<MemoryRecord, String> {
    let settings = state.settings();
    let record = state
        .memory_engine()
        .update_memory(input, &settings.memory)
        .map_err(|e| e.to_string())?;
    let snap = state.memory_engine().snapshot(&settings.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(record)
}

#[tauri::command]
pub fn delete_memory(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, String> {
    let settings = state.settings();
    let deleted = state
        .memory_engine()
        .delete_memory(&id)
        .map_err(|e| e.to_string())?;
    let snap = state.memory_engine().snapshot(&settings.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(deleted)
}

#[tauri::command]
pub fn summarize_to_memory(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: MemoryKind,
    title: String,
    raw_text: String,
    tags: Vec<String>,
) -> Result<MemorySaveOutcome, String> {
    let settings = state.settings();
    let outcome = state
        .memory_engine()
        .summarize_and_save(kind, title, raw_text, tags, &settings.memory)
        .map_err(|e| e.to_string())?;
    let snap = state.memory_engine().snapshot(&settings.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(outcome)
}

#[tauri::command]
pub fn retrieve_memory_context(
    state: State<'_, AppState>,
    query: String,
) -> MemoryContextSelection {
    let settings = state.settings();
    state.memory_engine().select_context(&query, &settings.memory)
}

#[tauri::command]
pub fn export_memories_json(state: State<'_, AppState>) -> Result<String, String> {
    let bundle = state
        .memory_engine()
        .export_bundle()
        .map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&bundle).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_memories_json(
    app: AppHandle,
    state: State<'_, AppState>,
    json: String,
) -> Result<MemoryImportReport, String> {
    let settings = state.settings();
    let bundle: MemoryExportBundle = serde_json::from_str(&json)
        .map_err(|e| format!("Invalid memory export JSON: {e}"))?;
    let report = state
        .memory_engine()
        .import_bundle(bundle, &settings.memory)
        .map_err(|e| e.to_string())?;
    let snap = state.memory_engine().snapshot(&settings.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(report)
}

#[tauri::command]
pub fn update_memory_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    memory: MemoryPreferences,
) -> Result<AuraSettings, String> {
    memory.validate()?;
    let mut next = state.settings();
    next.memory = memory;
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    let snap = state.memory_engine().snapshot(&saved.memory);
    let _ = app.emit(EVENT_MEMORY_CHANGED, &snap);
    Ok(saved)
}

fn mcp_event_cb(app: &AppHandle) -> McpEventCallback {
    let handle = app.clone();
    Arc::new(move |snap| {
        let _ = handle.emit(EVENT_MCP_CHANGED, snap);
    })
}

#[tauri::command]
pub fn get_mcp_ecosystem(state: State<'_, AppState>) -> McpEcosystemSnapshot {
    state.mcp_ecosystem().snapshot()
}

#[tauri::command]
pub fn upsert_mcp_server(
    app: AppHandle,
    state: State<'_, AppState>,
    config: McpServerConfig,
    auth_token: Option<String>,
) -> Result<McpEcosystemSnapshot, String> {
    config.validate()?;
    let cb = mcp_event_cb(&app);
    let snap = state
        .mcp_ecosystem()
        .upsert_server(config.clone(), auth_token, &cb)
        .map_err(|e| e.to_string())?;
    let mut next = state.settings();
    if let Some(pos) = next.mcp.servers.iter().position(|s| s.id == config.id) {
        next.mcp.servers[pos] = config;
    } else {
        next.mcp.servers.push(config);
    }
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(snap)
}

#[tauri::command]
pub async fn delete_mcp_server(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: String,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    let snap = state
        .mcp_ecosystem()
        .delete_server(&server_id, &cb)
        .await
        .map_err(|e| e.to_string())?;
    let mut next = state.settings();
    next.mcp.servers.retain(|s| s.id != server_id);
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(snap)
}

#[tauri::command]
pub async fn connect_mcp_server(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: String,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    state
        .mcp_ecosystem()
        .connect_server(&server_id, &cb)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn disconnect_mcp_server(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: String,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    state.mcp_ecosystem().disconnect_server(&server_id, &cb).await;
    Ok(state.mcp_ecosystem().snapshot())
}

#[tauri::command]
pub fn set_mcp_tool_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    server_id: String,
    tool_name: String,
    enabled: bool,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    let snap = state
        .mcp_ecosystem()
        .set_tool_enabled(&server_id, &tool_name, enabled, &cb)
        .map_err(|e| e.to_string())?;
    let mut next = state.settings();
    if let Some(srv) = next.mcp.servers.iter_mut().find(|s| s.id == server_id) {
        if enabled {
            srv.disabled_tools.retain(|t| t != &tool_name);
        } else if !srv.disabled_tools.iter().any(|t| t == &tool_name) {
            srv.disabled_tools.push(tool_name);
        }
    }
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(snap)
}

#[tauri::command]
pub fn install_plugin_manifest(
    app: AppHandle,
    state: State<'_, AppState>,
    manifest: PluginManifest,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    state
        .mcp_ecosystem()
        .install_plugin_manifest(manifest, &cb)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_plugin_enabled(
    app: AppHandle,
    state: State<'_, AppState>,
    plugin_id: String,
    enabled: bool,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    let snap = state
        .mcp_ecosystem()
        .set_plugin_enabled(&plugin_id, enabled, &cb);
    let mut next = state.settings();
    if enabled {
        next.mcp.disabled_plugin_ids.retain(|id| id != &plugin_id);
    } else if !next.mcp.disabled_plugin_ids.iter().any(|id| id == &plugin_id) {
        next.mcp.disabled_plugin_ids.push(plugin_id);
    }
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(snap)
}

#[tauri::command]
pub fn update_plugin_permissions(
    app: AppHandle,
    state: State<'_, AppState>,
    plugin_id: String,
    permissions: Vec<PluginPermission>,
) -> Result<McpEcosystemSnapshot, String> {
    let cb = mcp_event_cb(&app);
    let snap = state
        .mcp_ecosystem()
        .update_plugin_permissions(&plugin_id, permissions.clone(), &cb);
    let mut next = state.settings();
    next.mcp
        .granted_plugin_permissions
        .insert(plugin_id, permissions);
    let saved = state.save_settings(next)?;
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(snap)
}

#[tauri::command]
pub async fn invoke_ecosystem_tool(
    app: AppHandle,
    state: State<'_, AppState>,
    tool_id: String,
    args: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let cb = mcp_event_cb(&app);
    state
        .mcp_ecosystem()
        .invoke_tool(&tool_id, args, false, &cb)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn respond_tool_approval(
    app: AppHandle,
    state: State<'_, AppState>,
    approval_id: String,
    approve: bool,
) -> Result<Option<serde_json::Value>, String> {
    let cb = mcp_event_cb(&app);
    state
        .mcp_ecosystem()
        .respond_approval(&approval_id, approve, &cb)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_mcp_preferences(
    app: AppHandle,
    state: State<'_, AppState>,
    mcp: McpPluginPreferences,
) -> Result<AuraSettings, String> {
    mcp.validate()?;
    let mut next = state.settings();
    next.mcp = mcp.clone();
    let saved = state.save_settings(next)?;
    let cb = mcp_event_cb(&app);
    state.mcp_ecosystem().update_preferences(mcp, &cb);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    Ok(saved)
}

#[tauri::command]
pub fn set_global_mic_disabled(
    app: AppHandle,
    state: State<'_, AppState>,
    disabled: bool,
) -> Result<VoiceSnapshot, String> {
    let mut next = state.settings();
    next.voice.global_mic_disabled = disabled;
    let saved = state.save_settings(next)?;
    let snap = state.voice_engine().set_global_mic_disabled(disabled);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    let _ = app.emit(EVENT_VOICE_STATE, &snap);
    Ok(snap)
}

#[tauri::command]
pub fn set_orb_layout(
    app: AppHandle,
    state: State<'_, AppState>,
    size: OrbSize,
    preset: OrbPositionPreset,
    x: Option<f64>,
    y: Option<f64>,
) -> Result<AuraSettings, String> {
    let mut next = state.settings();
    next.window.orb_size = size;
    next.window.orb_position_preset = preset;
    next.window.orb_x = x;
    next.window.orb_y = y;
    let saved = state.save_settings(next)?;
    windows::apply_orb_layout(&app, &saved.window);
    let _ = app.emit(EVENT_SETTINGS_CHANGED, &saved);
    windows::emit_runtime_snapshot(&app);
    Ok(saved)
}

#[tauri::command]
pub fn set_main_always_on_top(app: AppHandle, pinned: bool) -> Result<bool, String> {
    windows::set_main_always_on_top(&app, pinned)
}

#[tauri::command]
pub fn hide_assistant(app: AppHandle) -> Result<(), String> {
    windows::hide_assistant(&app);
    Ok(())
}

#[tauri::command]
pub async fn quick_screenshot_analysis(
    app: AppHandle,
    state: State<'_, AppState>,
    prompt: Option<String>,
) -> Result<DesktopNotification, String> {
    let settings = state.settings();
    let engine = state.vision_engine();
    let (frame, snap) = engine
        .capture_authorized_screen(&settings.vision, None, &settings)
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit(EVENT_VISION_STATE, &snap);

    let question = prompt.unwrap_or_else(|| "Briefly describe what is on my screen.".to_string());
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let summary = match engine
        .analyze(
            &settings,
            &VisionAnalyzeRequest {
                request_id: format!("quick-shot-{ts}"),
                task_kind: aura_vision::VisionTaskKind::SceneUnderstanding,
                prompt: question,
                provider_id: None,
                model: None,
                images: vec![aura_providers::ImageAttachment {
                    id: frame.id,
                    mime_type: frame.mime_type,
                    data_base64: frame.data_base64,
                    label: frame.label,
                    width: Some(frame.width),
                    height: Some(frame.height),
                }],
                include_live_frame: false,
                stream: Some(false),
            },
            None,
        )
        .await
    {
        Ok(resp) => resp.text,
        Err(err) => format!("Screenshot captured. Vision analysis unavailable: {err}"),
    };
    let notif = DesktopNotification {
        id: format!("quick-shot-{ts}"),
        title: "Quick Screenshot Analysis".to_string(),
        body: summary.chars().take(240).collect(),
        severity: NotificationSeverity::Info,
        source: "vision".to_string(),
        action_section: Some("vision".to_string()),
        persistent: settings.notifications.persist_until_dismissed,
        dismissed: false,
        created_at_ms: ts,
    };
    if settings.notifications.enabled {
        let list = state.push_notification(notif.clone());
        let _ = app.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
    }
    Ok(notif)
}

#[tauri::command]
pub fn list_notifications(state: State<'_, AppState>) -> Vec<DesktopNotification> {
    state.list_notifications()
}

#[tauri::command]
pub fn dismiss_notification(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Vec<DesktopNotification> {
    let list = state.dismiss_notification(&id);
    let _ = app.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
    list
}

#[tauri::command]
pub fn clear_notifications(app: AppHandle, state: State<'_, AppState>) -> Vec<DesktopNotification> {
    let list = state.clear_notifications();
    let _ = app.emit(EVENT_NOTIFICATIONS_CHANGED, &list);
    list
}
