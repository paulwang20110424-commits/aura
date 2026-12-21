import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  type AssistantMode,
  type AgentControlCenterSnapshot,
  type AgentPreferences,
  type AudioDeviceInfo,
  type AuraSettings,
  type AutomationPreferences,
  type ApprovalDecision,
  type CameraDeviceInfo,
  type CompanionPreferences,
  type CompanionSnapshot,
  type DesktopEnvironmentStatus,
  type DesktopNotification,
  type InterruptionCommand,
  type McpEcosystemSnapshot,
  type McpServerConfig,
  type MemoryKind,
  type MemoryPreferences,
  type MemorySaveInput,
  type MemorySnapshot,
  type MemoryUpdateInput,
  type ModelRoutingConfig,
  type NavSectionId,
  type OrbPositionPreset,
  type OrbSize,
  type PluginManifest,
  type PluginPermission,
  type ProviderProfile,
  type ProviderRuntimeStatus,
  type RuntimeSnapshot,
  type ShortcutConfig,
  type TaskSnapshot,
  type UsageSummary,
  type VisionPreferences,
  type VisionSnapshot,
  type VoicePreferences,
  type VoiceSnapshot,
} from '@/types/aura';
import { auraIpc, isTauriRuntime } from '@/lib/ipc';
import { applyTheme, watchSystemColorScheme } from '@/lib/theme';
import { Sidebar } from '@/components/shell/Sidebar';
import { TitleBar } from '@/components/shell/TitleBar';
import { CommandPalette } from '@/components/shell/CommandPalette';
import { ShortcutsModal } from '@/components/shell/ShortcutsModal';
import { QuitDialog } from '@/components/shell/QuitDialog';
import { HomeView } from '@/features/home/HomeView';
import { AssistantView } from '@/features/assistant/AssistantView';
import { LiveVoiceView } from '@/features/voice/LiveVoiceView';
import { VisionView } from '@/features/vision/VisionView';
import { ComputerControlView } from '@/features/computer-control/ComputerControlView';
import { TasksView } from '@/features/tasks/TasksView';
import { AgentsView } from '@/features/agents/AgentsView';
import { MemoryView } from '@/features/memory/MemoryView';
import { ModelProvidersView } from '@/features/providers/ModelProvidersView';
import { McpPluginsView } from '@/features/mcp/McpPluginsView';
import { SettingsView } from '@/features/settings/SettingsView';

const SHORTCUT_SECTION_MAP: Record<string, NavSectionId> = {
  '1': 'home',
  '2': 'assistant',
  '3': 'voice',
  '4': 'vision',
  '5': 'computer-control',
  '6': 'tasks',
  '7': 'agents',
  '8': 'memory',
  '9': 'providers',
  ',': 'settings',
};

const INITIAL_SNAPSHOT: RuntimeSnapshot = {
  assistant_mode: 'idle',
  main_visible: true,
  main_maximized: false,
  main_minimized: false,
  orb_visible: true,
  orb_always_on_top: true,
  autostart_enabled: false,
  shortcuts: [],
  settings_path: '',
  platform: {
    os: 'macos',
    arch: 'x86_64',
    session_type: 'loading',
    supports_dock_policy: true,
    supports_tray_template: true,
    supports_global_shortcuts: true,
    supports_always_on_top_orb: true,
    notes: [],
  },
};

const EMPTY_USAGE: UsageSummary = {
  total_requests: 0,
  total_errors: 0,
  total_prompt_tokens: 0,
  total_completion_tokens: 0,
  total_tokens: 0,
  records: [],
};

const EMPTY_VOICE_SNAPSHOT: VoiceSnapshot = {
  state: 'idle',
  active: false,
  muted: false,
  push_to_talk_active: false,
  pipeline_active: 'auto',
  active_generation_id: 0,
  input_level: 0,
  output_level: 0,
  noise_floor: 0,
  waveform: Array.from({ length: 32 }, () => 0),
  selected_device_name: null,
  reconnect_attempt: 0,
  last_error: null,
  latency: {
    vad_to_stt_ms: null,
    stt_ms: null,
    llm_ttft_ms: null,
    tts_first_audio_ms: null,
    barge_in_stop_ms: null,
    end_to_end_ms: null,
  },
  transcripts: [],
};

const EMPTY_VISION_SNAPSHOT: VisionSnapshot = {
  camera_active: false,
  screen_capture_active: false,
  active_camera_id: null,
  active_camera_name: null,
  camera_disconnected: false,
  frames_captured: 0,
  frames_skipped_unchanged: 0,
  frames_sent_to_ai: 0,
  latest_frame: null,
  permissions: {
    camera: 'unknown',
    screen_recording: 'unknown',
    platform_guidance: [],
  },
  data_locality: { mode: 'unconfigured' },
  last_error: null,
};

const EMPTY_TASK_SNAPSHOT: TaskSnapshot = {
  task_id: null,
  goal: null,
  status: 'idle',
  current_phase: 'observe',
  current_app: null,
  current_operation: null,
  progress_percent: 0,
  steps_completed: 0,
  steps_total: 0,
  emergency_stop_active: false,
  pending_approval: null,
  steps: [],
  logs: [],
  latest_screenshot: null,
  last_error: null,
  updated_at_ms: 0,
};

const EMPTY_COMPANION_SNAPSHOT: CompanionSnapshot = {
  gateway_running: false,
  listen_host: '127.0.0.1',
  listen_port: 48443,
  cert_sha256: '',
  active_pairing: null,
  devices: [],
  active_camera_device_id: null,
  last_error: null,
};

const EMPTY_AGENT_CENTER: AgentControlCenterSnapshot = {
  max_parallel_tasks: 2,
  running_count: 0,
  pending_count: 0,
  completed_count: 0,
  failed_count: 0,
  tasks: [],
  specialists: [],
  activity: [],
};

const EMPTY_MEMORY_SNAPSHOT: MemorySnapshot = {
  db_path: '',
  schema_version: 2,
  total_count: 0,
  counts_by_kind: {},
  memories: [],
  local_only: true,
  enabled: true,
};

const EMPTY_MCP_SNAPSHOT: McpEcosystemSnapshot = {
  servers: [],
  tools: [],
  plugins: [],
  pending_approvals: [],
  logs: [],
  require_approval_for_sensitive: true,
};

export function MainApp() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('home');
  const [settings, setSettings] = useState<AuraSettings>(DEFAULT_SETTINGS);
  const [snapshot, setSnapshot] = useState<RuntimeSnapshot>(INITIAL_SNAPSHOT);
  const [providerStatuses, setProviderStatuses] = useState<ProviderRuntimeStatus[]>([]);
  const [usageSummary, setUsageSummary] = useState<UsageSummary>(EMPTY_USAGE);
  const [voiceSnapshot, setVoiceSnapshot] = useState<VoiceSnapshot>(EMPTY_VOICE_SNAPSHOT);
  const [audioDevices, setAudioDevices] = useState<AudioDeviceInfo[]>([]);
  const [visionSnapshot, setVisionSnapshot] = useState<VisionSnapshot>(EMPTY_VISION_SNAPSHOT);
  const [cameraDevices, setCameraDevices] = useState<CameraDeviceInfo[]>([]);
  const [taskSnapshot, setTaskSnapshot] = useState<TaskSnapshot>(EMPTY_TASK_SNAPSHOT);
  const [desktopEnv, setDesktopEnv] = useState<DesktopEnvironmentStatus | null>(null);
  const [companionSnapshot, setCompanionSnapshot] = useState<CompanionSnapshot>(
    EMPTY_COMPANION_SNAPSHOT,
  );
  const [agentCenter, setAgentCenter] = useState<AgentControlCenterSnapshot>(EMPTY_AGENT_CENTER);
  const [memorySnapshot, setMemorySnapshot] = useState<MemorySnapshot>(EMPTY_MEMORY_SNAPSHOT);
  const [mcpSnapshot, setMcpSnapshot] = useState<McpEcosystemSnapshot>(EMPTY_MCP_SNAPSHOT);
  const [notifications, setNotifications] = useState<DesktopNotification[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quitDialogOpen, setQuitDialogOpen] = useState(false);
  const isTauri = isTauriRuntime();
  const isMac = snapshot.platform.os === 'macos';

  const refreshModelHub = useCallback(async () => {
    try {
      const [statuses, usage] = await Promise.all([
        auraIpc.listProvidersStatus(),
        auraIpc.getUsageSummary(),
      ]);
      setProviderStatuses(statuses);
      setUsageSummary(usage);
    } catch (err) {
      console.error('Failed to refresh Model Hub state:', err);
    }
  }, []);

  const refreshAudioDevices = useCallback(async () => {
    try {
      const devices = await auraIpc.listAudioDevices();
      setAudioDevices(devices);
    } catch (err) {
      console.error('Failed to list audio devices:', err);
    }
  }, []);

  const refreshCameraDevices = useCallback(async () => {
    try {
      const devices = await auraIpc.listCameraDevices();
      setCameraDevices(devices);
    } catch (err) {
      console.error('Failed to list camera devices:', err);
    }
  }, []);

  const refreshVision = useCallback(async () => {
    try {
      const vis = await auraIpc.getVisionSnapshot();
      setVisionSnapshot(vis);
    } catch (err) {
      console.error('Failed to refresh vision state:', err);
    }
  }, []);

  const refreshDesktopEnv = useCallback(async () => {
    try {
      const env = await auraIpc.getDesktopEnvironmentStatus();
      setDesktopEnv(env);
    } catch (err) {
      console.error('Failed to inspect desktop environment:', err);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
      auraIpc.listProvidersStatus(),
      auraIpc.getUsageSummary(),
      auraIpc.getVoiceSnapshot(),
      auraIpc.listAudioDevices(),
      auraIpc.getVisionSnapshot(),
      auraIpc.listCameraDevices(),
      auraIpc.getTaskSnapshot(),
      auraIpc.getDesktopEnvironmentStatus(),
      auraIpc.getCompanionSnapshot(),
      auraIpc.getAgentControlCenter(),
      auraIpc.getMemorySnapshot(),
      auraIpc.getMcpEcosystem(),
      auraIpc.listNotifications(),
    ])
      .then(
        ([
          loadedSettings,
          loadedSnapshot,
          statuses,
          usage,
          vs,
          devices,
          vis,
          cams,
          tk,
          env,
          comp,
          agt,
          mem,
          mcp,
          notifs,
        ]) => {
          if (cancelled) return;
          setSettings(loadedSettings);
          setSnapshot(loadedSnapshot);
          setProviderStatuses(statuses);
          setUsageSummary(usage);
          setVoiceSnapshot(vs);
          setAudioDevices(devices);
          setVisionSnapshot(vis);
          setCameraDevices(cams);
          setTaskSnapshot(tk);
          setDesktopEnv(env);
          setCompanionSnapshot(comp);
          setAgentCenter(agt);
          setMemorySnapshot(mem);
          setMcpSnapshot(mcp);
          setNotifications(notifs);
          applyTheme(
            loadedSettings.theme,
            loadedSettings.accent,
            loadedSettings.window.reduce_motion,
          );
        },
      )
      .catch((err) => {
        console.error('Failed to initialize AURA state:', err);
      });

    let unlistenSettings: (() => void) | undefined;
    let unlistenRuntime: (() => void) | undefined;
    let unlistenNav: (() => void) | undefined;
    let unlistenProviders: (() => void) | undefined;
    let unlistenVoice: (() => void) | undefined;
    let unlistenVision: (() => void) | undefined;
    let unlistenTask: (() => void) | undefined;
    let unlistenCompanion: (() => void) | undefined;
    let unlistenAgents: (() => void) | undefined;
    let unlistenMemory: (() => void) | undefined;
    let unlistenMcp: (() => void) | undefined;
    let unlistenNotifs: (() => void) | undefined;

    void auraIpc.listenSettingsChanged((next) => {
      if (!cancelled) setSettings(next);
    }).then((fn) => {
      unlistenSettings = fn;
    });

    void auraIpc.listenRuntimeChanged((next) => {
      if (!cancelled) setSnapshot(next);
    }).then((fn) => {
      unlistenRuntime = fn;
    });

    void auraIpc.listenProvidersChanged((statuses) => {
      if (!cancelled) setProviderStatuses(statuses);
    }).then((fn) => {
      unlistenProviders = fn;
    });

    void auraIpc.listenVoiceState((vs) => {
      if (!cancelled) setVoiceSnapshot(vs);
    }).then((fn) => {
      unlistenVoice = fn;
    });

    void auraIpc.listenVisionState((vis) => {
      if (!cancelled) setVisionSnapshot(vis);
    }).then((fn) => {
      unlistenVision = fn;
    });

    void auraIpc.listenTaskState((tk) => {
      if (!cancelled) setTaskSnapshot(tk);
    }).then((fn) => {
      unlistenTask = fn;
    });

    void auraIpc.listenCompanionState((comp) => {
      if (!cancelled) setCompanionSnapshot(comp);
    }).then((fn) => {
      unlistenCompanion = fn;
    });

    void auraIpc.listenAgentsState((agt) => {
      if (!cancelled) setAgentCenter(agt);
    }).then((fn) => {
      unlistenAgents = fn;
    });

    void auraIpc.listenMemoryChanged((mem) => {
      if (!cancelled) setMemorySnapshot(mem);
    }).then((fn) => {
      unlistenMemory = fn;
    });

    void auraIpc.listenMcpChanged((mcp) => {
      if (!cancelled) setMcpSnapshot(mcp);
    }).then((fn) => {
      unlistenMcp = fn;
    });

    void auraIpc.listenNotificationsChanged((list) => {
      if (!cancelled) setNotifications(list);
    }).then((fn) => {
      unlistenNotifs = fn;
    });

    void auraIpc.listenNavigate((section) => {
      if (!cancelled) setActiveSection(section);
    }).then((fn) => {
      unlistenNav = fn;
    });

    return () => {
      cancelled = true;
      unlistenSettings?.();
      unlistenRuntime?.();
      unlistenNav?.();
      unlistenProviders?.();
      unlistenVoice?.();
      unlistenVision?.();
      unlistenTask?.();
      unlistenCompanion?.();
      unlistenAgents?.();
      unlistenMemory?.();
      unlistenMcp?.();
      unlistenNotifs?.();
    };
  }, []);

  useEffect(() => {
    applyTheme(settings.theme, settings.accent, settings.window.reduce_motion);
  }, [settings.theme, settings.accent, settings.window.reduce_motion]);

  useEffect(() => {
    return watchSystemColorScheme(() => {
      if (settings.theme === 'system') {
        applyTheme('system', settings.accent, settings.window.reduce_motion);
      }
    });
  }, [settings.theme, settings.accent, settings.window.reduce_motion]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const targetEl = event.target as HTMLElement | null;
      const tag = targetEl?.tagName?.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(targetEl?.isContentEditable);

      if (
        event.key === '?' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isEditable
      ) {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }
      if (event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      const target = SHORTCUT_SECTION_MAP[event.key];
      if (target) {
        event.preventDefault();
        setActiveSection(target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateSettings = useCallback(async (next: AuraSettings) => {
    setSettings(next);
    try {
      const saved = await auraIpc.updateSettings(next);
      setSettings(saved);
      const fresh = await auraIpc.getRuntimeSnapshot();
      setSnapshot(fresh);
    } catch (err) {
      console.error('Failed to persist settings:', err);
    }
  }, []);

  const handleResetSettings = useCallback(async () => {
    try {
      const defaults = await auraIpc.resetSettings();
      setSettings(defaults);
      const fresh = await auraIpc.getRuntimeSnapshot();
      setSnapshot(fresh);
      await refreshModelHub();
    } catch (err) {
      console.error('Failed to reset settings:', err);
    }
  }, [refreshModelHub]);

  const handleUpsertProvider = useCallback(
    async (profile: ProviderProfile, apiKey: string | null) => {
      const statuses = await auraIpc.upsertProvider(profile, apiKey);
      setProviderStatuses(statuses);
      const freshSettings = await auraIpc.getSettings();
      setSettings(freshSettings);
    },
    [],
  );

  const handleDeleteProvider = useCallback(async (providerId: string) => {
    const statuses = await auraIpc.deleteProvider(providerId);
    setProviderStatuses(statuses);
    const freshSettings = await auraIpc.getSettings();
    setSettings(freshSettings);
  }, []);

  const handleClearProviderApiKey = useCallback(async (providerId: string) => {
    const statuses = await auraIpc.clearProviderApiKey(providerId);
    setProviderStatuses(statuses);
  }, []);

  const handleTestProvider = useCallback(async (providerId: string) => {
    await auraIpc.testProviderConnection(providerId);
    const statuses = await auraIpc.listProvidersStatus();
    setProviderStatuses(statuses);
  }, []);

  const handleAutoConnectAll = useCallback(async () => {
    const statuses = await auraIpc.autoConnectProviders();
    setProviderStatuses(statuses);
    const freshSettings = await auraIpc.getSettings();
    setSettings(freshSettings);
  }, []);

  const handleUpdateRouting = useCallback(async (routing: ModelRoutingConfig) => {
    const saved = await auraIpc.updateModelRouting(routing);
    setSettings(saved);
  }, []);

  const handleResetUsage = useCallback(async () => {
    const reset = await auraIpc.resetUsageSummary();
    setUsageSummary(reset);
  }, []);

  const handleStartVoice = useCallback(async () => {
    const vs = await auraIpc.startVoiceSession();
    setVoiceSnapshot(vs);
  }, []);

  const handleStopVoice = useCallback(async () => {
    const vs = await auraIpc.stopVoiceSession();
    setVoiceSnapshot(vs);
  }, []);

  const handleSetVoiceMuted = useCallback(async (muted: boolean) => {
    const vs = await auraIpc.setVoiceMuted(muted);
    setVoiceSnapshot(vs);
  }, []);

  const handleInterruptVoice = useCallback(async () => {
    const vs = await auraIpc.interruptVoice();
    setVoiceSnapshot(vs);
  }, []);

  const handlePushToTalk = useCallback(async (active: boolean) => {
    const vs = await auraIpc.pushToTalkSet(active);
    setVoiceSnapshot(vs);
  }, []);

  const handleUpdateVoicePrefs = useCallback(async (voice: VoicePreferences) => {
    const saved = await auraIpc.updateVoicePreferences(voice);
    setSettings(saved);
  }, []);

  const handleStopAllVisionCapture = useCallback(async () => {
    const vis = await auraIpc.stopAllVisionCapture();
    setVisionSnapshot(vis);
  }, []);

  const handleUpdateVisionPrefs = useCallback(async (vision: VisionPreferences) => {
    const saved = await auraIpc.updateVisionPreferences(vision);
    setSettings(saved);
    const vis = await auraIpc.getVisionSnapshot();
    setVisionSnapshot(vis);
  }, []);

  const handleStartTask = useCallback(async (goal: string) => {
    const tk = await auraIpc.startComputerTask(goal);
    setTaskSnapshot(tk);
    setActiveSection('tasks');
  }, []);

  const handlePauseTask = useCallback(async () => {
    const tk = await auraIpc.pauseComputerTask();
    setTaskSnapshot(tk);
  }, []);

  const handleResumeTask = useCallback(async () => {
    const tk = await auraIpc.resumeComputerTask();
    setTaskSnapshot(tk);
  }, []);

  const handleCancelTask = useCallback(async () => {
    const tk = await auraIpc.cancelComputerTask();
    setTaskSnapshot(tk);
  }, []);

  const handleRespondApproval = useCallback(
    async (approvalId: string, decision: ApprovalDecision) => {
      const tk = await auraIpc.respondTaskApproval(approvalId, decision);
      setTaskSnapshot(tk);
    },
    [],
  );

  const handleEmergencyStop = useCallback(async () => {
    const tk = await auraIpc.triggerEmergencyStop('Emergency stop triggered from AURA Studio');
    setTaskSnapshot(tk);
  }, []);

  const handleResetEmergencyStop = useCallback(async () => {
    const tk = await auraIpc.resetEmergencyStop();
    setTaskSnapshot(tk);
  }, []);

  const handleUpdateAutomationPrefs = useCallback(
    async (automation: AutomationPreferences) => {
      const saved = await auraIpc.updateAutomationPreferences(automation);
      setSettings(saved);
    },
    [],
  );

  const handleStartCompanionGateway = useCallback(async () => {
    const snap = await auraIpc.startCompanionGateway();
    setCompanionSnapshot(snap);
  }, []);

  const handleStopCompanionGateway = useCallback(async () => {
    const snap = await auraIpc.stopCompanionGateway();
    setCompanionSnapshot(snap);
  }, []);

  const handleCreatePairingOffer = useCallback(async () => {
    await auraIpc.createCompanionPairingOffer();
    const snap = await auraIpc.getCompanionSnapshot();
    setCompanionSnapshot(snap);
  }, []);

  const handleDisconnectCompanionDevice = useCallback(async (deviceId: string) => {
    const snap = await auraIpc.disconnectCompanionDevice(deviceId);
    setCompanionSnapshot(snap);
  }, []);

  const handleRevokeCompanionDevice = useCallback(async (deviceId: string) => {
    const snap = await auraIpc.revokeCompanionDevice(deviceId);
    setCompanionSnapshot(snap);
  }, []);

  const handleSelectPhoneCamera = useCallback(async (deviceId?: string | null) => {
    const snap = await auraIpc.selectPhoneCamera(deviceId);
    setCompanionSnapshot(snap);
  }, []);

  const handleStopPhoneCamera = useCallback(async () => {
    const snap = await auraIpc.stopPhoneCamera();
    setCompanionSnapshot(snap);
  }, []);

  const handleUpdateCompanionPrefs = useCallback(
    async (companion: CompanionPreferences) => {
      const saved = await auraIpc.updateCompanionPreferences(companion);
      setSettings(saved);
      const snap = await auraIpc.getCompanionSnapshot();
      setCompanionSnapshot(snap);
    },
    [],
  );

  const handleSubmitAgentTask = useCallback(async (goal: string) => {
    await auraIpc.submitAgentTask(goal);
    setAgentCenter(await auraIpc.getAgentControlCenter());
  }, []);

  const handleInterruptAgentTask = useCallback(
    async (taskId: string, command: InterruptionCommand) => {
      const snap = await auraIpc.interruptAgentTask(taskId, command);
      setAgentCenter(snap);
    },
    [],
  );

  const handleVoiceInterruptAgent = useCallback(
    async (taskId: string | null, utterance: string) => {
      const [, snap] = await auraIpc.voiceInterruptAgent(taskId, utterance);
      setAgentCenter(snap);
    },
    [],
  );

  const handleRecoverAgentTask = useCallback(async (taskId: string) => {
    const snap = await auraIpc.recoverAgentTask(taskId);
    setAgentCenter(snap);
  }, []);

  const handleUpdateAgentPrefs = useCallback(async (agents: AgentPreferences) => {
    const saved = await auraIpc.updateAgentPreferences(agents);
    setSettings(saved);
    setAgentCenter(await auraIpc.getAgentControlCenter());
  }, []);

  const handleUpdateMemoryPrefs = useCallback(async (memory: MemoryPreferences) => {
    const saved = await auraIpc.updateMemoryPreferences(memory);
    setSettings(saved);
    setMemorySnapshot(await auraIpc.getMemorySnapshot());
  }, []);

  const handleSearchMemories = useCallback(
    (query: string, kind?: MemoryKind | null) => auraIpc.searchMemories(query, kind),
    [],
  );

  const handleSaveMemory = useCallback(async (input: MemorySaveInput) => {
    const out = await auraIpc.saveMemory(input);
    setMemorySnapshot(await auraIpc.getMemorySnapshot());
    return out;
  }, []);

  const handleUpdateMemory = useCallback(async (input: MemoryUpdateInput) => {
    const rec = await auraIpc.updateMemory(input);
    setMemorySnapshot(await auraIpc.getMemorySnapshot());
    return rec;
  }, []);

  const handleDeleteMemory = useCallback(async (id: string) => {
    await auraIpc.deleteMemory(id);
    setMemorySnapshot(await auraIpc.getMemorySnapshot());
  }, []);

  const handleSummarizeToMemory = useCallback(
    async (kind: MemoryKind, title: string, rawText: string, tags: string[]) => {
      const out = await auraIpc.summarizeToMemory(kind, title, rawText, tags);
      setMemorySnapshot(await auraIpc.getMemorySnapshot());
      return out;
    },
    [],
  );

  const handleImportMemories = useCallback(async (json: string) => {
    const report = await auraIpc.importMemoriesJson(json);
    setMemorySnapshot(await auraIpc.getMemorySnapshot());
    return report;
  }, []);

  const handleUpsertMcpServer = useCallback(
    async (config: McpServerConfig, authToken: string | null) => {
      setMcpSnapshot(await auraIpc.upsertMcpServer(config, authToken));
    },
    [],
  );

  const handleDeleteMcpServer = useCallback(async (serverId: string) => {
    setMcpSnapshot(await auraIpc.deleteMcpServer(serverId));
  }, []);

  const handleConnectMcpServer = useCallback(async (serverId: string) => {
    setMcpSnapshot(await auraIpc.connectMcpServer(serverId));
  }, []);

  const handleDisconnectMcpServer = useCallback(async (serverId: string) => {
    setMcpSnapshot(await auraIpc.disconnectMcpServer(serverId));
  }, []);

  const handleToggleMcpTool = useCallback(
    async (serverId: string, toolName: string, enabled: boolean) => {
      setMcpSnapshot(await auraIpc.setMcpToolEnabled(serverId, toolName, enabled));
    },
    [],
  );

  const handleInstallPlugin = useCallback(async (manifest: PluginManifest) => {
    setMcpSnapshot(await auraIpc.installPluginManifest(manifest));
  }, []);

  const handleTogglePlugin = useCallback(async (pluginId: string, enabled: boolean) => {
    setMcpSnapshot(await auraIpc.setPluginEnabled(pluginId, enabled));
  }, []);

  const handleUpdatePluginPerms = useCallback(
    async (pluginId: string, permissions: PluginPermission[]) => {
      setMcpSnapshot(await auraIpc.updatePluginPermissions(pluginId, permissions));
    },
    [],
  );

  const handleInvokeTool = useCallback(
    async (toolId: string, args: Record<string, unknown>) => {
      const res = await auraIpc.invokeEcosystemTool(toolId, args);
      setMcpSnapshot(await auraIpc.getMcpEcosystem());
      return res;
    },
    [],
  );

  const handleRespondToolApproval = useCallback(
    async (approvalId: string, approve: boolean) => {
      await auraIpc.respondToolApproval(approvalId, approve);
      setMcpSnapshot(await auraIpc.getMcpEcosystem());
    },
    [],
  );

  const handleToggleOrb = useCallback(async () => {
    await auraIpc.toggleOrb();
    const fresh = await auraIpc.getRuntimeSnapshot();
    setSnapshot(fresh);
  }, []);

  const handleSetOrbPinned = useCallback(async (pinned: boolean) => {
    await auraIpc.setOrbAlwaysOnTop(pinned);
    const fresh = await auraIpc.getRuntimeSnapshot();
    setSnapshot(fresh);
  }, []);

  const handleSetMode = useCallback(async (mode: AssistantMode) => {
    const fresh = await auraIpc.setAssistantMode(mode);
    setSnapshot(fresh);
  }, []);

  const handleUpdateShortcuts = useCallback(async (config: ShortcutConfig) => {
    await auraIpc.updateShortcuts(config);
    const [freshSettings, freshSnapshot] = await Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
    ]);
    setSettings(freshSettings);
    setSnapshot(freshSnapshot);
  }, []);

  const handleSetLaunchAtLogin = useCallback(async (enabled: boolean) => {
    await auraIpc.setLaunchAtLogin(enabled);
    const [freshSettings, freshSnapshot] = await Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
    ]);
    setSettings(freshSettings);
    setSnapshot(freshSnapshot);
  }, []);

  const handleSetGlobalMicDisabled = useCallback(async (disabled: boolean) => {
    const vs = await auraIpc.setGlobalMicDisabled(disabled);
    const freshSettings = await auraIpc.getSettings();
    setVoiceSnapshot(vs);
    setSettings(freshSettings);
  }, []);

  const handleSetOrbLayout = useCallback(
    async (
      size: OrbSize,
      preset: OrbPositionPreset,
      x: number | null = null,
      y: number | null = null,
    ) => {
      const saved = await auraIpc.setOrbLayout(size, preset, x, y);
      setSettings(saved);
    },
    [],
  );

  const handleSetMainAlwaysOnTop = useCallback(async (pinned: boolean) => {
    await auraIpc.setMainAlwaysOnTop(pinned);
    const [freshSettings, freshSnapshot] = await Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
    ]);
    setSettings(freshSettings);
    setSnapshot(freshSnapshot);
  }, []);

  const handleHideAssistant = useCallback(async () => {
    await auraIpc.hideAssistant();
    const [freshSettings, freshSnapshot] = await Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
    ]);
    setSettings(freshSettings);
    setSnapshot(freshSnapshot);
  }, []);

  const handleDismissNotification = useCallback(async (id: string) => {
    const list = await auraIpc.dismissNotification(id);
    setNotifications(list);
  }, []);

  const handleClearNotifications = useCallback(async () => {
    const list = await auraIpc.clearNotifications();
    setNotifications(list);
  }, []);

  const handleRequestQuit = useCallback(() => {
    if (settings.window.confirm_on_quit) {
      setQuitDialogOpen(true);
    } else {
      void auraIpc.quitApplication();
    }
  }, [settings.window.confirm_on_quit]);

  const renderSection = () => {
    switch (activeSection) {
      case 'home':
        return (
          <HomeView
            settings={settings}
            snapshot={snapshot}
            providerStatuses={providerStatuses}
            isMac={isMac}
            onNavigate={setActiveSection}
            onToggleOrb={() => void handleToggleOrb()}
            onSetOrbPinned={(pinned) => void handleSetOrbPinned(pinned)}
            onSetMode={(mode) => void handleSetMode(mode)}
            onAutoConnectAll={handleAutoConnectAll}
          />
        );
      case 'assistant':
        return (
          <AssistantView
            settings={settings}
            providerStatuses={providerStatuses}
            isTauri={isTauri}
            onNavigate={setActiveSection}
            onAutoConnectAll={handleAutoConnectAll}
            onUsageUpdated={() => void refreshModelHub()}
          />
        );
      case 'voice':
        return (
          <LiveVoiceView
            settings={settings}
            voiceSnapshot={voiceSnapshot}
            audioDevices={audioDevices}
            isTauri={isTauri}
            onRefreshDevices={() => void refreshAudioDevices()}
            onStart={handleStartVoice}
            onStop={handleStopVoice}
            onSetMuted={handleSetVoiceMuted}
            onInterrupt={handleInterruptVoice}
            onPushToTalk={handlePushToTalk}
            onUpdateVoicePrefs={handleUpdateVoicePrefs}
            onSetGlobalMicDisabled={handleSetGlobalMicDisabled}
          />
        );
      case 'vision':
        return (
          <VisionView
            settings={settings}
            visionSnapshot={visionSnapshot}
            companionSnapshot={companionSnapshot}
            cameraDevices={cameraDevices}
            isTauri={isTauri}
            onRefreshCameras={() => void refreshCameraDevices()}
            onRefreshVision={() => void refreshVision()}
            onStopAllCapture={() => void handleStopAllVisionCapture()}
            onSelectPhoneCamera={handleSelectPhoneCamera}
            onStopPhoneCamera={handleStopPhoneCamera}
            onUpdateVisionPrefs={handleUpdateVisionPrefs}
            onNavigate={setActiveSection}
          />
        );
      case 'computer-control':
        return (
          <ComputerControlView
            settings={settings}
            taskSnapshot={taskSnapshot}
            environment={desktopEnv}
            isMac={isMac}
            isTauri={isTauri}
            onStartTask={handleStartTask}
            onRefreshEnvironment={() => void refreshDesktopEnv()}
            onUpdateSettings={(next) => void handleUpdateSettings(next)}
            onUpdateAutomationPrefs={handleUpdateAutomationPrefs}
            onEmergencyStop={() => void handleEmergencyStop()}
            onResetEmergencyStop={() => void handleResetEmergencyStop()}
            onNavigate={setActiveSection}
          />
        );
      case 'tasks':
        return (
          <TasksView
            taskSnapshot={taskSnapshot}
            isTauri={isTauri}
            onPause={() => void handlePauseTask()}
            onResume={() => void handleResumeTask()}
            onCancel={() => void handleCancelTask()}
            onRespondApproval={handleRespondApproval}
            onEmergencyStop={() => void handleEmergencyStop()}
            onResetEmergencyStop={() => void handleResetEmergencyStop()}
            onNavigate={setActiveSection}
          />
        );
      case 'agents':
        return (
          <AgentsView
            settings={settings}
            agentCenter={agentCenter}
            isTauri={isTauri}
            onSubmitTask={handleSubmitAgentTask}
            onInterruptTask={handleInterruptAgentTask}
            onVoiceInterrupt={handleVoiceInterruptAgent}
            onRecoverTask={handleRecoverAgentTask}
            onUpdateAgentPrefs={handleUpdateAgentPrefs}
          />
        );
      case 'memory':
        return (
          <MemoryView
            settings={settings}
            memorySnapshot={memorySnapshot}
            isTauri={isTauri}
            onUpdateMemoryPrefs={handleUpdateMemoryPrefs}
            onSearchMemories={handleSearchMemories}
            onSaveMemory={handleSaveMemory}
            onUpdateMemory={handleUpdateMemory}
            onDeleteMemory={handleDeleteMemory}
            onSummarizeToMemory={handleSummarizeToMemory}
            onRetrieveContext={(q) => auraIpc.retrieveMemoryContext(q)}
            onExportJson={() => auraIpc.exportMemoriesJson()}
            onImportJson={handleImportMemories}
          />
        );
      case 'providers':
        return (
          <ModelProvidersView
            settings={settings}
            providerStatuses={providerStatuses}
            usageSummary={usageSummary}
            onUpdateSettings={(next) => void handleUpdateSettings(next)}
            onUpsertProvider={handleUpsertProvider}
            onDeleteProvider={handleDeleteProvider}
            onClearProviderApiKey={handleClearProviderApiKey}
            onTestProvider={handleTestProvider}
            onAutoConnectAll={handleAutoConnectAll}
            onUpdateRouting={(routing) => void handleUpdateRouting(routing)}
            onResetUsage={() => void handleResetUsage()}
          />
        );
      case 'mcp':
        return (
          <McpPluginsView
            settings={settings}
            mcpSnapshot={mcpSnapshot}
            isTauri={isTauri}
            onUpsertServer={handleUpsertMcpServer}
            onDeleteServer={handleDeleteMcpServer}
            onConnectServer={handleConnectMcpServer}
            onDisconnectServer={handleDisconnectMcpServer}
            onToggleTool={handleToggleMcpTool}
            onInstallPlugin={handleInstallPlugin}
            onTogglePlugin={handleTogglePlugin}
            onUpdatePluginPermissions={handleUpdatePluginPerms}
            onInvokeTool={handleInvokeTool}
            onRespondApproval={handleRespondToolApproval}
          />
        );
      case 'settings':
        return (
          <SettingsView
            settings={settings}
            snapshot={snapshot}
            companionSnapshot={companionSnapshot}
            isMac={isMac}
            isTauri={isTauri}
            onUpdateSettings={(next) => void handleUpdateSettings(next)}
            onResetSettings={() => void handleResetSettings()}
            onUpdateShortcuts={handleUpdateShortcuts}
            onSetLaunchAtLogin={handleSetLaunchAtLogin}
            onSetGlobalMicDisabled={handleSetGlobalMicDisabled}
            onSetOrbLayout={handleSetOrbLayout}
            onSetMainAlwaysOnTop={handleSetMainAlwaysOnTop}
            onHideAssistant={handleHideAssistant}
            onMinimizeWindow={() => void auraIpc.windowMinimize()}
            onRequestQuit={handleRequestQuit}
            onStartCompanionGateway={handleStartCompanionGateway}
            onStopCompanionGateway={handleStopCompanionGateway}
            onCreatePairingOffer={handleCreatePairingOffer}
            onDisconnectCompanionDevice={handleDisconnectCompanionDevice}
            onRevokeCompanionDevice={handleRevokeCompanionDevice}
            onSelectPhoneCamera={handleSelectPhoneCamera}
            onStopPhoneCamera={handleStopPhoneCamera}
            onUpdateCompanionPrefs={handleUpdateCompanionPrefs}
          />
        );
    }
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-[var(--bg-canvas)] text-[var(--fg-primary)]">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        compact={settings.window.sidebar_compact}
        onToggleCompact={() =>
          void handleUpdateSettings({
            ...settings,
            window: {
              ...settings.window,
              sidebar_compact: !settings.window.sidebar_compact,
            },
          })
        }
        assistantMode={snapshot.assistant_mode}
        isMac={isMac}
        isTauri={isTauri}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TitleBar
          activeSection={activeSection}
          assistantMode={snapshot.assistant_mode}
          orbVisible={snapshot.orb_visible}
          orbShortcut={settings.shortcuts.toggle_orb}
          micActive={voiceSnapshot.active && !voiceSnapshot.muted && !(settings.voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled)}
          micGloballyDisabled={Boolean(settings.voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled)}
          cameraActive={visionSnapshot.camera_active}
          screenCaptureActive={visionSnapshot.screen_capture_active}
          phoneCameraActive={Boolean(companionSnapshot.active_camera_device_id)}
          taskStatus={taskSnapshot.status}
          emergencyStopActive={taskSnapshot.emergency_stop_active}
          notifications={notifications}
          connectedProviderName={
            providerStatuses.find(
              (s) => s.profile.id === settings.active_provider_id && s.last_test?.ok,
            )?.profile.name ??
            providerStatuses.find((s) => s.last_test?.ok)?.profile.name ??
            null
          }
          isMac={isMac}
          isMaximized={snapshot.main_maximized}
          isTauri={isTauri}
          onToggleOrb={() => void handleToggleOrb()}
          onToggleGlobalMic={() =>
            void handleSetGlobalMicDisabled(
              !(settings.voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled),
            )
          }
          onStopVisionCapture={() => void handleStopAllVisionCapture()}
          onStopPhoneCamera={() => void handleStopPhoneCamera()}
          onEmergencyStop={() => void handleEmergencyStop()}
          onHideAssistant={() => void handleHideAssistant()}
          onDismissNotification={(id) => void handleDismissNotification(id)}
          onClearNotifications={() => void handleClearNotifications()}
          onOpenCommandPalette={() => setPaletteOpen(true)}
          onNavigate={setActiveSection}
          onMinimize={() => void auraIpc.windowMinimize()}
          onToggleMaximize={() => void auraIpc.windowToggleMaximize()}
          onClose={() => void auraIpc.windowClose()}
        />

        {!isTauri && (
          <div
            role="note"
            className="flex items-center justify-between gap-3 border-b border-amber-500/25 bg-amber-500/10 px-5 py-1.5 text-[11.5px] text-amber-800 dark:text-amber-200"
          >
            <span>
              <strong>UI Preview Harness:</strong> Running outside the native Tauri 2 desktop shell. Native tray, global shortcuts, autostart, and floating orb window require the compiled desktop binary.
            </span>
          </div>
        )}

        <main className="aura-scroll flex-1 overflow-y-auto px-6 py-6 sm:px-8 sm:py-7">
          <div key={activeSection} className="aura-view-enter">
            {renderSection()}
          </div>
        </main>
      </div>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        settings={settings}
        isMac={isMac}
        onNavigate={setActiveSection}
        onAutoConnectAll={() => void handleAutoConnectAll()}
        onToggleOrb={() => void handleToggleOrb()}
        onToggleGlobalMic={() =>
          void handleSetGlobalMicDisabled(
            !(settings.voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled),
          )
        }
        onSetTheme={(theme) => void handleUpdateSettings({ ...settings, theme })}
        onSelectProvider={(id) =>
          void handleUpdateSettings({
            ...settings,
            active_provider_id: id,
            providers: settings.providers.map((p) =>
              p.id === id ? { ...p, enabled: true } : p,
            ),
          })
        }
        onQuickTask={(goal) => void handleStartTask(goal)}
        onQuickScreenshot={() => {
          void auraIpc.quickScreenshotAnalysis('Briefly describe what is on my screen.');
        }}
        onShowShortcuts={() => setShortcutsOpen(true)}
      />

      <ShortcutsModal
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        settings={settings}
        isMac={isMac}
      />

      <QuitDialog
        open={quitDialogOpen}
        onOpenChange={setQuitDialogOpen}
        onConfirmQuit={() => void auraIpc.quitApplication()}
      />
    </div>
  );
}
