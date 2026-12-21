use aura_agents::AgentOrchestrator;
use aura_audio::VoiceEngine;
use aura_automation::ComputerUseEngine;
use aura_companion::CompanionGateway;
use aura_core::{
    collect_platform_info, AssistantMode, AuraSettings, DesktopNotification, RuntimeSnapshot,
    SettingsStore, ShortcutRegistrationStatus,
};
use aura_mcp::McpEcosystemManager;
use aura_memory::MemoryEngine;
use aura_providers::{KeyringCredentialStore, ModelHub};
use aura_vision::VisionEngine;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

pub struct AppState {
    store: SettingsStore,
    settings: Mutex<AuraSettings>,
    assistant_mode: Mutex<AssistantMode>,
    shortcuts: Mutex<Vec<ShortcutRegistrationStatus>>,
    notifications: Mutex<Vec<DesktopNotification>>,
    last_orb_saved_pos: Mutex<Option<(f64, f64)>>,
    suppress_orb_move_until: Mutex<Option<std::time::Instant>>,
    model_hub: Arc<ModelHub>,
    voice_engine: Arc<VoiceEngine>,
    vision_engine: Arc<VisionEngine>,
    computer_use: Arc<ComputerUseEngine>,
    companion_gateway: Arc<CompanionGateway>,
    agent_orchestrator: Arc<AgentOrchestrator>,
    memory_engine: Arc<MemoryEngine>,
    mcp_ecosystem: Arc<McpEcosystemManager>,
    pub is_quitting: AtomicBool,
    has_shutdown: AtomicBool,
}

impl AppState {
    pub fn new(store: SettingsStore, settings: AuraSettings) -> Self {
        let config_dir = store
            .path()
            .parent()
            .map(std::path::Path::to_path_buf)
            .unwrap_or_else(|| std::env::temp_dir().join("aura-assistant"));
        let model_hub = Arc::new(ModelHub::new(Arc::new(KeyringCredentialStore)));
        let voice_engine = Arc::new(VoiceEngine::new(Arc::clone(&model_hub)));
        voice_engine.set_global_mic_disabled(settings.voice.global_mic_disabled);
        let vision_engine = Arc::new(VisionEngine::new(Arc::clone(&model_hub)));
        let computer_use = Arc::new(ComputerUseEngine::new(Arc::clone(&vision_engine)));
        let companion_gateway = Arc::new(CompanionGateway::new(
            &config_dir,
            Arc::clone(&vision_engine),
            &settings.companion,
        ));
        let agent_orchestrator = Arc::new(AgentOrchestrator::new(
            Arc::clone(&model_hub),
            Arc::clone(&vision_engine),
            &settings.agents,
        ));
        let memory_engine = Arc::new(
            MemoryEngine::open(config_dir.join("memory.sqlite3")).unwrap_or_else(|err| {
                tracing::warn!("Falling back to in-memory SQLite memory store: {err}");
                MemoryEngine::open_in_memory().expect("in-memory sqlite")
            }),
        );
        let mcp_ecosystem = Arc::new(McpEcosystemManager::new(
            Arc::new(KeyringCredentialStore),
            &config_dir.join("plugins"),
            &settings.mcp,
        ));
        Self {
            store,
            settings: Mutex::new(settings),
            assistant_mode: Mutex::new(AssistantMode::Idle),
            shortcuts: Mutex::new(Vec::new()),
            notifications: Mutex::new(Vec::new()),
            last_orb_saved_pos: Mutex::new(None),
            suppress_orb_move_until: Mutex::new(None),
            model_hub,
            voice_engine,
            vision_engine,
            computer_use,
            companion_gateway,
            agent_orchestrator,
            memory_engine,
            mcp_ecosystem,
            is_quitting: AtomicBool::new(false),
            has_shutdown: AtomicBool::new(false),
        }
    }

    /// Idempotently stops all active media, networking, automation, agent, and MCP
    /// subsystems and checkpoints the local SQLite memory store before exit.
    pub fn shutdown_all(&self) {
        if self.has_shutdown.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = self.voice_engine.stop_session();
        let settings = self.settings();
        let _ = self.vision_engine.stop_all_capture(&settings);
        let noop_task: aura_automation::TaskEventCallback = Arc::new(|_| {});
        let _ = self.computer_use.cancel_task(&noop_task);
        let noop_comp: aura_companion::CompanionEventCallback = Arc::new(|_| {});
        let _ = self.companion_gateway.stop_gateway(&noop_comp);
        let noop_agent: aura_agents::AgentEventCallback = Arc::new(|_| {});
        let _ = self
            .agent_orchestrator
            .stop_all("Application shutting down", &noop_agent);
        self.mcp_ecosystem.shutdown_all_blocking();
        self.memory_engine.checkpoint();
    }

    pub fn model_hub(&self) -> Arc<ModelHub> {
        Arc::clone(&self.model_hub)
    }

    pub fn voice_engine(&self) -> Arc<VoiceEngine> {
        Arc::clone(&self.voice_engine)
    }

    pub fn vision_engine(&self) -> Arc<VisionEngine> {
        Arc::clone(&self.vision_engine)
    }

    pub fn computer_use(&self) -> Arc<ComputerUseEngine> {
        Arc::clone(&self.computer_use)
    }

    pub fn companion_gateway(&self) -> Arc<CompanionGateway> {
        Arc::clone(&self.companion_gateway)
    }

    pub fn agent_orchestrator(&self) -> Arc<AgentOrchestrator> {
        Arc::clone(&self.agent_orchestrator)
    }

    pub fn memory_engine(&self) -> Arc<MemoryEngine> {
        Arc::clone(&self.memory_engine)
    }

    pub fn mcp_ecosystem(&self) -> Arc<McpEcosystemManager> {
        Arc::clone(&self.mcp_ecosystem)
    }

    pub fn settings(&self) -> AuraSettings {
        self.settings
            .lock()
            .expect("settings mutex poisoned")
            .clone()
    }

    pub fn save_settings(&self, next: AuraSettings) -> Result<AuraSettings, String> {
        self.store
            .save(&next)
            .map_err(|err| format!("Failed to persist settings: {err}"))?;
        let mut guard = self.settings.lock().expect("settings mutex poisoned");
        *guard = next.clone();
        Ok(next)
    }

    pub fn reset_settings(&self) -> Result<AuraSettings, String> {
        let defaults = self
            .store
            .reset()
            .map_err(|err| format!("Failed to reset settings: {err}"))?;
        let mut guard = self.settings.lock().expect("settings mutex poisoned");
        *guard = defaults.clone();
        Ok(defaults)
    }

    pub fn settings_path(&self) -> String {
        self.store.path().display().to_string()
    }

    pub fn assistant_mode(&self) -> AssistantMode {
        *self
            .assistant_mode
            .lock()
            .expect("assistant_mode mutex poisoned")
    }

    pub fn set_assistant_mode(&self, mode: AssistantMode) -> AssistantMode {
        let mut guard = self
            .assistant_mode
            .lock()
            .expect("assistant_mode mutex poisoned");
        *guard = mode;
        mode
    }

    pub fn shortcut_statuses(&self) -> Vec<ShortcutRegistrationStatus> {
        self.shortcuts
            .lock()
            .expect("shortcuts mutex poisoned")
            .clone()
    }

    pub fn set_shortcut_statuses(&self, statuses: Vec<ShortcutRegistrationStatus>) {
        let mut guard = self.shortcuts.lock().expect("shortcuts mutex poisoned");
        *guard = statuses;
    }

    pub fn list_notifications(&self) -> Vec<DesktopNotification> {
        self.notifications
            .lock()
            .expect("notifications mutex poisoned")
            .clone()
    }

    pub fn push_notification(&self, notification: DesktopNotification) -> Vec<DesktopNotification> {
        let mut guard = self
            .notifications
            .lock()
            .expect("notifications mutex poisoned");
        guard.retain(|n| n.id != notification.id);
        guard.insert(0, notification);
        if guard.len() > 50 {
            guard.truncate(50);
        }
        guard.clone()
    }

    pub fn dismiss_notification(&self, id: &str) -> Vec<DesktopNotification> {
        let mut guard = self
            .notifications
            .lock()
            .expect("notifications mutex poisoned");
        for item in guard.iter_mut() {
            if item.id == id {
                item.dismissed = true;
            }
        }
        guard.clone()
    }

    pub fn clear_notifications(&self) -> Vec<DesktopNotification> {
        let mut guard = self
            .notifications
            .lock()
            .expect("notifications mutex poisoned");
        guard.clear();
        Vec::new()
    }

    /// Suppresses the next programmatic `WindowEvent::Moved` burst so applying a
    /// corner preset or window resize does not overwrite `orb_position_preset` to `Custom`.
    pub fn mark_programmatic_orb_move(&self, x: f64, y: f64) {
        if let Ok(mut until) = self.suppress_orb_move_until.lock() {
            *until = Some(std::time::Instant::now() + std::time::Duration::from_millis(400));
        }
        if let Ok(mut last) = self.last_orb_saved_pos.lock() {
            *last = Some((x, y));
        }
    }

    /// Persists dragged orb coordinates only when moved by at least 4 logical pixels
    /// to avoid disk churn during smooth dragging.
    pub fn record_orb_position_if_moved(&self, x: f64, y: f64) -> Option<AuraSettings> {
        if !x.is_finite() || !y.is_finite() {
            return None;
        }
        if let Ok(until_guard) = self.suppress_orb_move_until.lock() {
            if let Some(until) = *until_guard {
                if std::time::Instant::now() < until {
                    return None;
                }
            }
        }
        {
            let mut last = self
                .last_orb_saved_pos
                .lock()
                .expect("last_orb_saved_pos mutex poisoned");
            if let Some((lx, ly)) = *last {
                if (lx - x).abs() < 4.0 && (ly - y).abs() < 4.0 {
                    return None;
                }
            }
            *last = Some((x, y));
        }
        let mut next = self.settings();
        next.window.orb_position_preset = aura_core::OrbPositionPreset::Custom;
        next.window.orb_x = Some(x.round());
        next.window.orb_y = Some(y.round());
        self.save_settings(next).ok()
    }

    pub fn snapshot(
        &self,
        main_visible: bool,
        main_maximized: bool,
        main_minimized: bool,
        orb_visible: bool,
        orb_always_on_top: bool,
        autostart_enabled: bool,
    ) -> RuntimeSnapshot {
        RuntimeSnapshot {
            assistant_mode: self.assistant_mode(),
            main_visible,
            main_maximized,
            main_minimized,
            orb_visible,
            orb_always_on_top,
            autostart_enabled,
            shortcuts: self.shortcut_statuses(),
            settings_path: self.settings_path(),
            platform: collect_platform_info(),
        }
    }
}
