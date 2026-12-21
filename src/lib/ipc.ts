import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  DEFAULT_AGENT_PREFERENCES,
  DEFAULT_AUTOMATION_PREFERENCES,
  DEFAULT_COMPANION_PREFERENCES,
  DEFAULT_MCP_PREFERENCES,
  DEFAULT_MEMORY_PREFERENCES,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_SETTINGS,
  DEFAULT_VISION_PREFERENCES,
  DEFAULT_VOICE_PREFERENCES,
  type AgentActivityEntry,
  type AgentControlCenterSnapshot,
  type AgentKind,
  type AgentPreferences,
  type AgentSpecialistInfo,
  type AgentTaskRecord,
  type ApprovalDecision,
  type AssistantMode,
  type AudioDeviceInfo,
  type AuraSettings,
  type AutomationPreferences,
  type CameraDeviceInfo,
  type CapturedFrame,
  type CompanionPreferences,
  type CompanionSnapshot,
  type ConnectionTestResult,
  type DataLocality,
  type DesktopEnvironmentStatus,
  type DesktopNotification,
  type ExecutionPlan,
  type HighRiskCategory,
  type InferenceRequest,
  type InferenceResponse,
  type InterruptionCommand,
  type McpEcosystemSnapshot,
  type McpPluginPreferences,
  type McpServerConfig,
  type McpToolInfo,
  type MemoryContextSelection,
  type MemoryImportReport,
  type MemoryKind,
  type MemoryPreferences,
  type MemoryRecord,
  type MemorySaveInput,
  type MemorySaveOutcome,
  type MemorySnapshot,
  type MemoryUpdateInput,
  type ModelRoutingConfig,
  type NavSectionId,
  type NotificationSeverity,
  type OrbPositionPreset,
  type OrbSize,
  type PairingOffer,
  type PlannedStep,
  type PluginManifest,
  type PluginPermission,
  type ProviderProfile,
  type RetrievedMemory,
  type ToolApprovalPrompt,
  type ToolExecutionLogEntry,
  type ProviderRuntimeStatus,
  type RuntimeSnapshot,
  type ScreenRegion,
  type ShortcutConfig,
  type ShortcutRegistrationStatus,
  type StreamChunk,
  type TaskSnapshot,
  type UsageSummary,
  type VisionAnalyzeRequest,
  type VisionPreferences,
  type VisionSnapshot,
  type VoicePreferences,
  type VoiceSnapshot,
} from '@/types/aura';
import {
  normalizeProviderBaseUrlClient,
  validateCustomHeadersClient,
  validateProviderEndpointUrl,
  validateWebsiteUrlClient,
} from '@/features/providers/providerPresets';

export const EVENT_SETTINGS_CHANGED = 'aura://settings-changed';
export const EVENT_RUNTIME_CHANGED = 'aura://runtime-changed';
export const EVENT_NAVIGATE = 'aura://navigate';
export const EVENT_PROVIDERS_CHANGED = 'aura://providers-changed';
export const EVENT_INFERENCE_DELTA = 'aura://inference-delta';
export const EVENT_VOICE_STATE = 'aura://voice-state';
export const EVENT_VISION_STATE = 'aura://vision-state';
export const EVENT_TASK_STATE = 'aura://task-state';
export const EVENT_COMPANION_STATE = 'aura://companion-state';
export const EVENT_AGENTS_STATE = 'aura://agents-state';
export const EVENT_MEMORY_CHANGED = 'aura://memory-changed';
export const EVENT_MCP_CHANGED = 'aura://mcp-changed';
export const EVENT_NOTIFICATIONS_CHANGED = 'aura://notifications-changed';

const PREVIEW_STORAGE_KEY = 'aura.preview.settings.v10';

export type RuntimeKind = 'tauri' | 'preview';

export function isTauriRuntime(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)
  );
}

export function getRuntimeKind(): RuntimeKind {
  return isTauriRuntime() ? 'tauri' : 'preview';
}

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
}

// Ephemeral in-memory map for preview/test sessions only.
// API keys are NEVER written to localStorage, NEVER logged, and NEVER echoed back.
const previewSecretStore = new Map<string, string>();
const previewLastTests = new Map<string, ConnectionTestResult>();
const previewListeners = new Set<() => void>();
const previewProviderListeners = new Set<() => void>();
const previewVoiceListeners = new Set<() => void>();
const previewVisionListeners = new Set<() => void>();
const previewTaskListeners = new Set<() => void>();
const previewCompanionListeners = new Set<() => void>();
const previewAgentListeners = new Set<() => void>();
const previewMemoryListeners = new Set<() => void>();
const previewMcpListeners = new Set<() => void>();
const previewNotificationListeners = new Set<() => void>();

let previewNotifications: DesktopNotification[] = [];
let previewNotifSeq = 1;
let previewShortcutIds: Array<'toggle_orb' | 'toggle_main' | 'quick_voice' | 'quick_screenshot' | 'toggle_mic'> = [
  'toggle_orb',
  'toggle_main',
];

function notifyPreviewNotifications() {
  for (const fn of previewNotificationListeners) fn();
}

function pushPreviewNotification(
  title: string,
  body: string,
  severity: NotificationSeverity,
  source: string,
  action_section: string | null,
): DesktopNotification {
  const settings = readPreviewSettings();
  const notif: DesktopNotification = {
    id: `preview-notif-${previewNotifSeq++}`,
    title,
    body,
    severity,
    source,
    action_section,
    persistent: settings.notifications.persist_until_dismissed,
    dismissed: false,
    created_at_ms: Date.now(),
  };
  previewNotifications = [notif, ...previewNotifications].slice(0, 50);
  notifyPreviewNotifications();
  return notif;
}

// Ephemeral in-memory MCP auth token store (NEVER written to localStorage or logs)
const previewMcpTokens = new Map<string, string>();
let previewPlugins: PluginManifest[] = [];
let previewMcpApprovals = new Map<string, { prompt: ToolApprovalPrompt; args: Record<string, unknown> }>();
let previewMcpLogs: ToolExecutionLogEntry[] = [];
let previewMcpSeq = 1;

const SENSITIVE_TOOL_TOKENS = [
  'delete', 'remove', 'rm', 'destroy', 'write', 'send', 'email', 'message',
  'purchase', 'buy', 'pay', 'shell', 'exec', 'sudo', 'create_calendar',
];

const SENSITIVE_PERMS = new Set<PluginPermission>([
  'write_files',
  'run_subprocess',
  'calendar_write',
  'send_messages',
  'browser_control',
]);

function validateToolArgsClient(
  schema: Record<string, unknown>,
  args: Record<string, unknown>,
): string | null {
  if (schema.type && schema.type !== 'object') {
    return "Root inputSchema 'type' must be 'object'.";
  }
  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const field of required) {
    if (typeof field === 'string' && !(field in args)) {
      return `Missing required argument '${field}'.`;
    }
  }
  const props =
    schema.properties && typeof schema.properties === 'object'
      ? (schema.properties as Record<string, { type?: string }>)
      : {};
  for (const [k, val] of Object.entries(args)) {
    const t = props[k]?.type;
    if (!t) continue;
    const ok =
      (t === 'string' && typeof val === 'string') ||
      (t === 'number' && typeof val === 'number') ||
      (t === 'integer' && Number.isInteger(val)) ||
      (t === 'boolean' && typeof val === 'boolean') ||
      (t === 'array' && Array.isArray(val)) ||
      (t === 'object' && val !== null && typeof val === 'object' && !Array.isArray(val));
    if (!ok) {
      return `Argument '${k}' must be of type '${t}'.`;
    }
  }
  return null;
}

function buildPreviewMcpSnapshot(): McpEcosystemSnapshot {
  const prefs = readPreviewSettings().mcp;
  const servers = prefs.servers.map((cfg) => {
    const tok = previewMcpTokens.get(cfg.id);
    return {
      config: cfg,
      state: 'disconnected' as const,
      has_auth_token: Boolean(tok),
      auth_token_hint: tok ? maskKey(tok) : null,
      tool_count: 0,
      restart_count: 0,
      last_error: null,
      last_connected_ms: null,
    };
  });

  const tools: McpToolInfo[] = [];
  const plugins = previewPlugins.map((manifest) => {
    const enabled = !prefs.disabled_plugin_ids.includes(manifest.id);
    const granted = prefs.granted_plugin_permissions[manifest.id] ?? [];
    for (const decl of manifest.tools) {
      const hasSensPerm = manifest.permissions.some((p) => SENSITIVE_PERMS.has(p));
      const low = `${decl.name} ${decl.description}`.toLowerCase();
      const matchedTok = SENSITIVE_TOOL_TOKENS.find((t) => low.includes(t));
      const sensitive = Boolean(decl.sensitive || hasSensPerm || matchedTok);
      tools.push({
        id: `plugin:${manifest.id}:${decl.name}`,
        source_kind: 'plugin',
        source_id: manifest.id,
        source_name: manifest.name,
        name: decl.name,
        description: decl.description,
        input_schema: decl.input_schema,
        enabled,
        sensitive,
        sensitivity_reason: decl.sensitive
          ? 'Declared sensitive by plugin manifest.'
          : hasSensPerm
            ? 'Plugin declares sensitive permissions.'
            : matchedTok
              ? `Tool appears sensitive ('${matchedTok}').`
              : null,
        required_permissions: manifest.permissions,
      });
    }
    return {
      manifest,
      enabled,
      granted_permissions: granted,
      last_error: null,
    };
  });

  return {
    servers,
    tools,
    plugins,
    pending_approvals: Array.from(previewMcpApprovals.values()).map((v) => v.prompt),
    logs: [...previewMcpLogs].reverse().slice(0, 80),
    require_approval_for_sensitive: prefs.require_approval_for_sensitive,
  };
}

function pushPreviewMcpLog(
  tool_id: string,
  tool_name: string,
  source_id: string,
  status: string,
  summary: string,
) {
  previewMcpLogs.push({
    id: `plog-mcp-${previewMcpSeq++}`,
    tool_id,
    tool_name,
    source_id,
    status,
    duration_ms: 0,
    summary,
    timestamp_ms: Date.now(),
  });
}

function notifyPreviewMcp() {
  for (const fn of previewMcpListeners) fn();
}

let previewMemories: MemoryRecord[] = [];
let previewMemSeq = 1;

const MEM_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'you', 'your', 'our', 'their', 'about',
  'into', 'over', 'then', 'than', 'when', 'what', 'which', 'who', 'how', 'can',
]);

function inspectPreviewMemoryPrivacy(title: string, content: string, source: string): string | null {
  const src = source.toLowerCase();
  if (['camera_frame', 'camera_recording', 'video_stream', 'screen_recording'].some((h) => src.includes(h))) {
    return 'Blocked by privacy guard (camera_recording): raw camera frames and recordings are never saved to memory.';
  }
  const combined = `${title}\n${content}`;
  const lower = combined.toLowerCase();
  if (lower.includes('data:image/') || lower.includes('data:video/') || lower.includes('data:audio/')) {
    return 'Blocked by privacy guard (camera_recording): embedded media or camera blobs are never saved to memory.';
  }
  if (lower.includes('-----begin ') && lower.includes('private key')) {
    return 'Blocked by privacy guard (api_key): private keys are never permitted in memory.';
  }
  if (/\b(sk-[a-z0-9_-]{12,}|aiza[a-z0-9_-]{12,}|ghp_[a-z0-9]{12,}|xoxb-[a-z0-9-]{12,}|akia[a-z0-9]{12,})\b/i.test(combined)) {
    return 'Blocked by privacy guard (api_key): API keys and access tokens must live in OS Keychain, not memory.';
  }
  if (/(password\s*[:=]|password\s+is|my password is|passcode\s*[:=]|api_key\s*=|secret_key\s*=|bearer\s+\S+)/i.test(lower)) {
    return 'Blocked by privacy guard (password): passwords and credentials are never saved to memory.';
  }
  if (/(?:\d[ -]?){13,19}/.test(combined)) {
    return 'Blocked by privacy guard (payment_secret): payment-card-like numbers are blocked from memory.';
  }
  return null;
}

function tokenizeMem(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !MEM_STOPWORDS.has(t))
    .map((t) => t.replace(/(ation|ing|ers|ies|ed|es|s)$/, (m) => (t.length > m.length + 3 ? '' : m)));
}

function trigramSet(text: string): Set<string> {
  const s = new Set<string>();
  for (const tok of tokenizeMem(text)) {
    s.add(tok);
    for (let i = 0; i <= tok.length - 3; i += 1) {
      s.add(tok.slice(i, i + 3));
    }
  }
  return s;
}

function memSimilarity(a: string, b: string): number {
  const sa = trigramSet(a);
  const sb = trigramSet(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const x of sa) {
    if (sb.has(x)) inter += 1;
  }
  return inter / Math.sqrt(sa.size * sb.size);
}

function normMemHash(title: string, content: string): string {
  return `${title.trim().toLowerCase().replace(/\s+/g, ' ')}|${content.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function summarizePreviewText(title: string, raw: string): string {
  const lines = raw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !inspectPreviewMemoryPrivacy(title, l, 'summary'));
  const joined = lines.join(' · ');
  return joined.length > 600 ? `${joined.slice(0, 600)}…` : joined;
}

function buildPreviewMemorySnapshot(): MemorySnapshot {
  const prefs = readPreviewSettings().memory;
  const counts: Record<string, number> = {};
  for (const m of previewMemories) {
    counts[m.kind] = (counts[m.kind] ?? 0) + 1;
  }
  const sorted = [...previewMemories].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at_ms - a.updated_at_ms,
  );
  return {
    db_path: 'in-memory preview (SQLite WAL + FTS5 in Tauri 2 binary)',
    schema_version: 2,
    total_count: sorted.length,
    counts_by_kind: counts,
    memories: sorted,
    local_only: prefs.local_only,
    enabled: prefs.enabled,
  };
}

function notifyPreviewMemory() {
  for (const fn of previewMemoryListeners) fn();
}

function searchPreviewMemories(
  query: string,
  kind: MemoryKind | null | undefined,
  limit = 25,
): RetrievedMemory[] {
  const q = query.trim();
  const qTokens = new Set(tokenizeMem(q));
  const out: RetrievedMemory[] = [];
  for (const rec of previewMemories) {
    if (kind && rec.kind !== kind) continue;
    if (!q) {
      out.push({
        record: rec,
        score: rec.pinned ? 1 : 0.5,
        keyword_score: 0,
        semantic_score: 0,
        match_reason: rec.pinned ? 'Pinned' : 'Recent',
      });
      continue;
    }
    const docText = `${rec.title} ${rec.content} ${rec.tags.join(' ')}`;
    const docTokens = new Set(tokenizeMem(docText));
    let hit = 0;
    for (const t of qTokens) {
      if (docTokens.has(t)) hit += 1;
    }
    const kw = qTokens.size > 0 ? Math.min(1, hit / qTokens.size) : 0;
    const sem = memSimilarity(q, docText);
    const pin = rec.pinned ? 0.12 : 0;
    const combined = Math.min(1, kw * 0.55 + sem * 0.45 + pin);
    if (combined > 0.08) {
      out.push({
        record: rec,
        score: Math.round(combined * 100) / 100,
        keyword_score: Math.round(kw * 100) / 100,
        semantic_score: Math.round(sem * 100) / 100,
        match_reason: kw >= sem && kw > 0.2 ? 'Keyword match' : 'Semantic match',
      });
    }
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, Math.max(1, Math.min(100, limit)));
}

const PREVIEW_SPECIALIST_DEFS: Array<{
  id: string;
  kind: AgentKind;
  name: string;
  description: string;
  model_category: string;
  tools: string[];
}> = [
  {
    id: 'research',
    kind: 'research',
    name: 'Research Agent',
    description: 'Gathers facts, compares options, and synthesizes structured reports.',
    model_category: 'reasoning',
    tools: ['web_search_extract', 'browser_navigate', 'llm_direct', 'report_compile'],
  },
  {
    id: 'browser',
    kind: 'browser',
    name: 'Browser Agent',
    description: 'Navigates public websites and extracts structured page content via Playwright.',
    model_category: 'general_text',
    tools: ['web_search_extract', 'browser_navigate'],
  },
  {
    id: 'computer_use',
    kind: 'computer_use',
    name: 'Computer Use Agent',
    description: 'Executes verified native desktop actions within AURA safety approval gates.',
    model_category: 'general_text',
    tools: ['desktop_control'],
  },
  {
    id: 'vision',
    kind: 'vision',
    name: 'Vision Agent',
    description: 'Interprets screenshots, camera frames, diagrams, and documents.',
    model_category: 'vision',
    tools: ['vision_analyze'],
  },
  {
    id: 'coding',
    kind: 'coding',
    name: 'Coding Agent',
    description: 'Reviews code, diagnoses bugs, plans edits, and drafts patches.',
    model_category: 'reasoning',
    tools: ['code_reason', 'llm_direct', 'report_compile'],
  },
  {
    id: 'file_management',
    kind: 'file_management',
    name: 'File Management Agent',
    description: 'Searches folders, organizes files, and prepares report outputs locally.',
    model_category: 'general_text',
    tools: ['file_manage', 'report_compile'],
  },
];

let previewAgentTasks: AgentTaskRecord[] = [];
let previewAgentActivity: AgentActivityEntry[] = [];
let previewAgentSeq = 1;

function parseVoiceInterruptionClient(utterance: string): InterruptionCommand | null {
  const cleaned = utterance.trim().replace(/[.!?]+$/, '').trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  if (['stop', 'stop it', 'stop now', 'cancel', 'abort', 'halt'].includes(lower)) {
    return { type: 'stop' };
  }
  if (['wait', 'wait a second', 'hold on', 'pause', 'freeze'].includes(lower)) {
    return { type: 'wait' };
  }
  if (['continue', 'resume', 'go on', 'keep going', 'proceed'].includes(lower)) {
    return { type: 'continue' };
  }
  if (['skip', 'skip this step', 'skip step', 'next step'].includes(lower)) {
    return { type: 'skip_step' };
  }
  for (const prefix of [
    'change the target to ',
    'change target to ',
    'retarget to ',
    'switch target to ',
  ]) {
    if (lower.startsWith(prefix)) {
      const target = cleaned.slice(prefix.length).trim();
      if (target) return { type: 'change_target', new_target: target };
    }
  }
  for (const prefix of [
    'do something else: ',
    'do something else, ',
    'do something else ',
    'instead do ',
    'instead, ',
    'instead ',
  ]) {
    if (lower.startsWith(prefix)) {
      const newGoal = cleaned.slice(prefix.length).trim();
      if (newGoal) return { type: 'do_something_else', new_goal: newGoal };
    }
  }
  return null;
}

function buildPreviewAgentPlan(goal: string, prefs: AgentPreferences): ExecutionPlan {
  const trimmed = goal.trim();
  const lower = trimmed.toLowerCase();
  const multiKeywords = [
    'compare',
    'report',
    'research',
    'find information',
    'summarize',
    'organize',
    'folder',
    'audit',
    'refactor',
    'analyze',
    'screenshot',
    'image',
    'open ',
    'browse',
    ' and create ',
    ' and compare ',
    ' and draft ',
  ];
  const isMulti =
    multiKeywords.some((k) => lower.includes(k)) ||
    (trimmed.split(/\s+/).length >= 12 && (lower.includes(',') || lower.includes(' and ')));

  if (!isMulti) {
    return {
      complexity: 'simple',
      summary: 'Direct single-step execution (no specialized agents spawned).',
      specialists_used: [],
      steps: [
        {
          index: 0,
          title: 'Answer directly',
          instruction: trimmed,
          agent: 'direct',
          tool_name: 'llm_direct',
          status: 'running',
          attempts: 1,
          output: null,
          error: null,
          verified: false,
          verification_note:
            'Preview mode: real ModelHub inference runs in the compiled Tauri 2 Rust backend.',
          started_at_ms: Date.now(),
          finished_at_ms: null,
        },
      ],
    };
  }

  const pick = (k: AgentKind): AgentKind =>
    prefs.auto_spawn_specialists && prefs.enabled_specialists.includes(k) ? k : 'direct';

  const steps: PlannedStep[] = [];
  const push = (title: string, instruction: string, agent: AgentKind, tool_name: string) => {
    steps.push({
      index: steps.length,
      title,
      instruction,
      agent,
      tool_name,
      status: steps.length === 0 ? 'running' : 'pending',
      attempts: 0,
      output: null,
      error: null,
      verified: false,
      verification_note: null,
      started_at_ms: steps.length === 0 ? Date.now() : null,
      finished_at_ms: null,
    });
  };

  const wantsResearch =
    lower.includes('research') ||
    lower.includes('find information') ||
    lower.includes('compare') ||
    lower.includes('program');
  const wantsBrowser = lower.includes('http') || lower.includes('browse') || wantsResearch;
  const wantsVision = lower.includes('image') || lower.includes('screenshot') || lower.includes('photo');
  const wantsCoding = lower.includes('code') || lower.includes('audit') || lower.includes('src/');
  const wantsDesktop = lower.includes('open ') || lower.includes('launch ');
  const wantsFiles =
    lower.includes('organize') ||
    lower.includes('downloads') ||
    lower.includes('pdf') ||
    lower.includes('report');

  if (wantsVision) push('Inspect visual context', `Analyze visuals for: ${trimmed}`, pick('vision'), 'vision_analyze');
  if (wantsResearch) push('Discover candidate sources', `Identify authoritative sources for: ${trimmed}`, pick('research'), 'web_search_extract');
  if (wantsBrowser) push('Extract source details', `Extract comparable facts for: ${trimmed}`, pick('browser'), 'browser_navigate');
  if (wantsDesktop) push('Execute desktop action', `Perform verified desktop step for: ${trimmed}`, pick('computer_use'), 'desktop_control');
  if (wantsCoding) push('Inspect code & propose changes', `Review code and draft fixes for: ${trimmed}`, pick('coding'), 'code_reason');
  if (lower.includes('compare')) push('Synthesize structured comparison', `Compare extracted findings for: ${trimmed}`, pick('research'), 'llm_direct');
  if (wantsFiles) push('Prepare files / organize output', `Prepare local deliverable for: ${trimmed}`, pick('file_management'), 'file_manage');
  if (lower.includes('report') || lower.includes('summarize')) {
    push('Compile final report', `Compile structured report for: ${trimmed}`, wantsFiles ? pick('file_management') : pick('research'), 'report_compile');
  }

  const limited = steps.slice(0, Math.max(1, prefs.max_steps_per_plan));
  const specialists_used: AgentKind[] = [];
  for (const s of limited) {
    if (s.agent !== 'direct' && !specialists_used.includes(s.agent)) {
      specialists_used.push(s.agent);
    }
  }
  return {
    complexity: 'multi_step',
    summary:
      specialists_used.length === 0
        ? `${limited.length} step(s) using Direct Assistant (specialists disabled).`
        : `${limited.length} step(s) coordinating ${specialists_used.length} specialized agent(s).`,
    specialists_used,
    steps: limited,
  };
}

function buildPreviewAgentSnapshot(): AgentControlCenterSnapshot {
  const prefs = readPreviewSettings().agents;
  const activeByKind = new Map<AgentKind, number>();
  let running_count = 0;
  let pending_count = 0;
  let completed_count = 0;
  let failed_count = 0;

  for (const t of previewAgentTasks) {
    if (t.status === 'running' || t.status === 'paused' || t.status === 'planning') {
      running_count += 1;
      const cur = t.plan.steps[t.current_step_index];
      if (cur) activeByKind.set(cur.agent, (activeByKind.get(cur.agent) ?? 0) + 1);
    } else if (t.status === 'pending') {
      pending_count += 1;
    } else if (t.status === 'completed') {
      completed_count += 1;
    } else {
      failed_count += 1;
    }
  }

  const specialists: AgentSpecialistInfo[] = PREVIEW_SPECIALIST_DEFS.map((d) => ({
    ...d,
    enabled: prefs.auto_spawn_specialists && prefs.enabled_specialists.includes(d.id),
    active_tasks: activeByKind.get(d.kind) ?? 0,
  }));

  return {
    max_parallel_tasks: prefs.max_parallel_tasks,
    running_count,
    pending_count,
    completed_count,
    failed_count,
    tasks: previewAgentTasks,
    specialists,
    activity: [...previewAgentActivity].reverse().slice(0, 60),
  };
}

function pushPreviewAgentActivity(
  task_id: string | null,
  agent: AgentKind,
  level: string,
  message: string,
) {
  previewAgentActivity.push({
    id: `pact-${Date.now()}-${previewAgentActivity.length}`,
    task_id,
    agent,
    level,
    message,
    timestamp_ms: Date.now(),
  });
}

function notifyPreviewAgents() {
  for (const fn of previewAgentListeners) fn();
}

function randomHexPreview(bytesLen: number): string {
  const bytes = new Uint8Array(bytesLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytesLen; i += 1) bytes[i] = (i * 37 + 13) & 0xff;
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

let previewCompanionSnapshot: CompanionSnapshot = {
  gateway_running: false,
  listen_host: '127.0.0.1',
  listen_port: DEFAULT_COMPANION_PREFERENCES.listen_port,
  cert_sha256: randomHexPreview(32),
  active_pairing: null,
  devices: [],
  active_camera_device_id: null,
  last_error: null,
};

function notifyPreviewCompanion() {
  for (const fn of previewCompanionListeners) fn();
}

let previewTaskSnapshot: TaskSnapshot = {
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
  updated_at_ms: Date.now(),
};

function notifyPreviewTask() {
  previewTaskSnapshot = { ...previewTaskSnapshot, updated_at_ms: Date.now() };
  for (const fn of previewTaskListeners) fn();
}

function detectPreviewHighRisk(goal: string): HighRiskCategory | null {
  const lower = goal.toLowerCase();
  if (/\bdelete\b|\bremove file\b|\brm\b/.test(lower)) return 'delete_files';
  if (/\bsend message\b|\bemail\b|\btext\b/.test(lower)) return 'send_message';
  if (/\bpurchase\b|\bbuy\b|\bcheckout\b|\bpay\b/.test(lower)) return 'make_purchase';
  if (/\bsubmit form\b|\bsubmit\b/.test(lower)) return 'submit_form';
  if (/\bsudo\b|\bprivileged\b|\badmin\b/.test(lower)) return 'privileged_command';
  if (/\bsystem setting\b|\bfirewall\b|\bdefaults write\b/.test(lower)) {
    return 'modify_system_settings';
  }
  return null;
}

function computePreviewLocality(settings: AuraSettings): DataLocality {
  const visionRoute = settings.model_routing.routes.vision;
  const providerId = visionRoute?.provider_id ?? settings.active_provider_id;
  const provider = settings.providers.find((p) => p.id === providerId);
  if (!provider || !provider.enabled) {
    return { mode: 'unconfigured' };
  }
  try {
    const parsed = new URL(provider.base_url);
    const h = parsed.hostname.toLowerCase();
    const isLocal =
      h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]';
    if (isLocal) {
      return {
        mode: 'local_only',
        provider_name: provider.name,
        endpoint: provider.base_url,
      };
    }
    return {
      mode: 'remote_provider',
      provider_name: provider.name,
      host: h,
    };
  } catch {
    return { mode: 'unconfigured' };
  }
}

let previewVisionSnapshot: VisionSnapshot = {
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
    platform_guidance: [
      'Camera & screen capture permissions are requested explicitly when you trigger capture inside the native desktop app.',
    ],
  },
  data_locality: computePreviewLocality(DEFAULT_SETTINGS),
  last_error: null,
};

function notifyPreviewVision() {
  const s = readPreviewSettings();
  previewVisionSnapshot = {
    ...previewVisionSnapshot,
    data_locality: computePreviewLocality(s),
  };
  for (const fn of previewVisionListeners) fn();
}

let previewMode: AssistantMode = 'idle';
let previewMaximized = false;
let previewOrbVisible = true;
let previewOrbPinned = true;
let previewVoiceSnapshot: VoiceSnapshot = {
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

function notifyPreviewVoice() {
  for (const fn of previewVoiceListeners) fn();
}

function normalizePreviewSettings(parsed: Partial<AuraSettings>): AuraSettings {
  return {
    ...structuredClone(DEFAULT_SETTINGS),
    ...parsed,
    window: {
      ...DEFAULT_SETTINGS.window,
      ...(parsed.window ?? {}),
    },
    shortcuts: {
      ...DEFAULT_SETTINGS.shortcuts,
      ...(parsed.shortcuts ?? {}),
    },
    memory: {
      ...DEFAULT_MEMORY_PREFERENCES,
      ...(parsed.memory ?? {}),
    },
    providers: Array.isArray(parsed.providers)
      ? parsed.providers.map((p) => {
          // Ensure legacy or malformed entries never carry secret fields.
          const clean = { ...(p as unknown as Record<string, unknown>) };
          delete clean.api_key;
          delete clean.apiKey;
          return {
            ...(clean as unknown as ProviderProfile),
            website_url: p.website_url ?? null,
            category_models: p.category_models ?? {},
            custom_headers: p.custom_headers ?? [],
            timeout_ms: p.timeout_ms ?? 30000,
            streaming: p.streaming ?? { enabled: true, protocol: 'sse' },
            options: p.options ?? {},
            capabilities: p.capabilities ?? DEFAULT_SETTINGS.providers[4].capabilities,
            auto_connect: p.auto_connect ?? true,
          };
        })
      : structuredClone(DEFAULT_SETTINGS.providers),
    model_routing: parsed.model_routing ?? structuredClone(DEFAULT_SETTINGS.model_routing),
    voice: {
      ...DEFAULT_VOICE_PREFERENCES,
      ...(parsed.voice ?? {}),
    },
    vision: {
      ...DEFAULT_VISION_PREFERENCES,
      ...(parsed.vision ?? {}),
    },
    automation: {
      ...DEFAULT_AUTOMATION_PREFERENCES,
      ...(parsed.automation ?? {}),
    },
    companion: {
      ...DEFAULT_COMPANION_PREFERENCES,
      ...(parsed.companion ?? {}),
    },
    agents: {
      ...DEFAULT_AGENT_PREFERENCES,
      ...(parsed.agents ?? {}),
    },
    mcp: {
      ...DEFAULT_MCP_PREFERENCES,
      ...(parsed.mcp ?? {}),
    },
    notifications: {
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(parsed.notifications ?? {}),
    },
  };
}

function readPreviewSettings(): AuraSettings {
  try {
    const raw = window.localStorage.getItem(PREVIEW_STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    return normalizePreviewSettings(JSON.parse(raw) as Partial<AuraSettings>);
  } catch {
    return structuredClone(DEFAULT_SETTINGS);
  }
}

function writePreviewSettings(next: AuraSettings): AuraSettings {
  try {
    window.localStorage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors in restricted preview sessions
  }
  return next;
}

function buildPreviewProviderStatuses(settings: AuraSettings): ProviderRuntimeStatus[] {
  return settings.providers.map((profile) => {
    const secret = previewSecretStore.get(profile.id);
    return {
      profile,
      has_api_key: Boolean(secret && secret.trim().length > 0),
      api_key_hint: secret ? maskKey(secret) : null,
      credential_backend: 'Preview Memory (OS Keychain in desktop app)',
      last_test: previewLastTests.get(profile.id) ?? null,
    };
  });
}

function buildPreviewSnapshot(settings: AuraSettings): RuntimeSnapshot {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const isMac = /mac/i.test(ua);
  const isWin = /win/i.test(ua);
  return {
    assistant_mode: previewMode,
    main_visible: true,
    main_maximized: previewMaximized,
    main_minimized: false,
    orb_visible: previewOrbVisible,
    orb_always_on_top: previewOrbPinned,
    autostart_enabled: settings.window.launch_at_login,
    shortcuts: previewShortcutIds.map((id) => {
      const meta: Record<string, { label: string; value: string | undefined }> = {
        toggle_orb: { label: 'Toggle Floating Orb', value: settings.shortcuts.toggle_orb },
        toggle_main: { label: 'Toggle AURA Studio', value: settings.shortcuts.toggle_main },
        quick_voice: { label: 'Quick Voice', value: settings.shortcuts.quick_voice ?? 'Alt+Shift+V' },
        quick_screenshot: {
          label: 'Quick Screenshot Analysis',
          value: settings.shortcuts.quick_screenshot ?? 'Alt+Shift+S',
        },
        toggle_mic: {
          label: 'Toggle Microphone Kill Switch',
          value: settings.shortcuts.toggle_mic ?? 'Alt+Shift+M',
        },
      };
      return {
        id,
        label: meta[id].label,
        accelerator: meta[id].value ?? '',
        registered: false,
        error: 'Native global shortcuts require the packaged Tauri desktop shell.',
      };
    }),
    settings_path: 'localStorage (preview harness — not native config dir)',
    platform: {
      os: isMac ? 'macos' : isWin ? 'windows' : 'linux',
      arch: 'x86_64',
      session_type: 'browser-preview',
      supports_dock_policy: isMac,
      supports_tray_template: isMac,
      supports_global_shortcuts: false,
      supports_always_on_top_orb: false,
      notes: [
        'Running outside the Tauri 2 native shell (UI preview/test harness). Build and launch the desktop binary for native tray, OS Keychain, live provider HTTP, global shortcuts, autostart, and floating orb.',
      ],
    },
  };
}

function notifyPreview() {
  for (const fn of previewListeners) fn();
}

function notifyPreviewProviders() {
  for (const fn of previewProviderListeners) fn();
}

export const auraIpc = {
  async getSettings(): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('get_settings');
    }
    return readPreviewSettings();
  },

  async updateSettings(settings: AuraSettings): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_settings', { settings });
    }
    const saved = writePreviewSettings(settings);
    previewOrbVisible = saved.window.orb_enabled;
    previewOrbPinned = saved.window.orb_always_on_top;
    const micDisabled = Boolean(saved.voice.global_mic_disabled);
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      mic_globally_disabled: micDisabled,
      ...(micDisabled
        ? {
            active: false,
            background_standby: false,
            push_to_talk_active: false,
            state: 'idle' as const,
            input_level: 0,
            output_level: 0,
            waveform: Array.from({ length: 32 }, () => 0),
          }
        : {}),
    };
    notifyPreview();
    notifyPreviewProviders();
    notifyPreviewVoice();
    return saved;
  },

  async resetSettings(): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('reset_settings');
    }
    const defaults = writePreviewSettings(structuredClone(DEFAULT_SETTINGS));
    previewSecretStore.clear();
    previewLastTests.clear();
    previewOrbVisible = defaults.window.orb_enabled;
    previewOrbPinned = defaults.window.orb_always_on_top;
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      mic_globally_disabled: Boolean(defaults.voice.global_mic_disabled),
      active: false,
      background_standby: false,
      state: 'idle' as const,
      input_level: 0,
      output_level: 0,
      waveform: Array.from({ length: 32 }, () => 0),
    };
    notifyPreview();
    notifyPreviewProviders();
    notifyPreviewVoice();
    return defaults;
  },

  async getRuntimeSnapshot(): Promise<RuntimeSnapshot> {
    if (isTauriRuntime()) {
      return invoke<RuntimeSnapshot>('get_runtime_snapshot');
    }
    return buildPreviewSnapshot(readPreviewSettings());
  },

  async setAssistantMode(mode: AssistantMode): Promise<RuntimeSnapshot> {
    if (isTauriRuntime()) {
      return invoke<RuntimeSnapshot>('set_assistant_mode', { mode });
    }
    previewMode = mode;
    notifyPreview();
    return buildPreviewSnapshot(readPreviewSettings());
  },

  async windowMinimize(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('window_minimize');
    }
  },

  async windowToggleMaximize(): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('window_toggle_maximize');
    }
    previewMaximized = !previewMaximized;
    notifyPreview();
    return previewMaximized;
  },

  async windowRestore(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('window_restore');
    }
  },

  async windowClose(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('window_close');
    }
  },

  async showMainWindow(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('show_main_window');
    }
  },

  async toggleOrb(): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('toggle_orb');
    }
    previewOrbVisible = !previewOrbVisible;
    notifyPreview();
    return previewOrbVisible;
  },

  async setOrbVisible(visible: boolean): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('set_orb_visible', { visible });
    }
    previewOrbVisible = visible;
    notifyPreview();
    return visible;
  },

  async setOrbAlwaysOnTop(pinned: boolean): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('set_orb_always_on_top', { pinned });
    }
    previewOrbPinned = pinned;
    notifyPreview();
    return pinned;
  },

  async updateShortcuts(
    shortcutsConfig: ShortcutConfig,
  ): Promise<ShortcutRegistrationStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ShortcutRegistrationStatus[]>('update_shortcuts', {
        shortcutsConfig,
      });
    }
    const bindings: Array<{
      id: 'toggle_orb' | 'toggle_main' | 'quick_voice' | 'quick_screenshot' | 'toggle_mic';
      value: string;
    }> = [
      { id: 'toggle_orb', value: shortcutsConfig.toggle_orb.trim() },
      { id: 'toggle_main', value: shortcutsConfig.toggle_main.trim() },
    ];
    if (shortcutsConfig.quick_voice !== undefined) {
      bindings.push({ id: 'quick_voice', value: shortcutsConfig.quick_voice.trim() });
    }
    if (shortcutsConfig.quick_screenshot !== undefined) {
      bindings.push({
        id: 'quick_screenshot',
        value: shortcutsConfig.quick_screenshot.trim(),
      });
    }
    if (shortcutsConfig.toggle_mic !== undefined) {
      bindings.push({ id: 'toggle_mic', value: shortcutsConfig.toggle_mic.trim() });
    }

    const seen = new Set<string>();
    for (const b of bindings) {
      if (!b.value) {
        throw new Error('Shortcuts cannot be empty.');
      }
      if (!b.value.includes('+')) {
        throw new Error('Each shortcut must include a modifier key (e.g. Alt+Space).');
      }
      const key = b.value.toLowerCase();
      if (seen.has(key)) {
        throw new Error('Global shortcuts must be distinct across all bindings.');
      }
      seen.add(key);
    }

    const current = readPreviewSettings();
    current.shortcuts = {
      ...current.shortcuts,
      toggle_orb: shortcutsConfig.toggle_orb.trim(),
      toggle_main: shortcutsConfig.toggle_main.trim(),
      ...(shortcutsConfig.quick_voice !== undefined
        ? { quick_voice: shortcutsConfig.quick_voice.trim() }
        : {}),
      ...(shortcutsConfig.quick_screenshot !== undefined
        ? { quick_screenshot: shortcutsConfig.quick_screenshot.trim() }
        : {}),
      ...(shortcutsConfig.toggle_mic !== undefined
        ? { toggle_mic: shortcutsConfig.toggle_mic.trim() }
        : {}),
    };
    previewShortcutIds = bindings.map((b) => b.id);
    writePreviewSettings(current);
    notifyPreview();
    return buildPreviewSnapshot(current).shortcuts;
  },

  async setLaunchAtLogin(enabled: boolean): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('set_launch_at_login', { enabled });
    }
    const current = readPreviewSettings();
    current.window.launch_at_login = enabled;
    writePreviewSettings(current);
    notifyPreview();
    return enabled;
  },

  async quitApplication(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('quit_application');
    }
  },

  async startWindowDragging(): Promise<void> {
    if (isTauriRuntime()) {
      await getCurrentWindow().startDragging();
    }
  },

  // --- Phase 2: Model Hub IPC ---

  async listProvidersStatus(): Promise<ProviderRuntimeStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ProviderRuntimeStatus[]>('list_providers_status');
    }
    return buildPreviewProviderStatuses(readPreviewSettings());
  },

  async upsertProvider(
    profile: ProviderProfile,
    apiKey?: string | null,
  ): Promise<ProviderRuntimeStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ProviderRuntimeStatus[]>('upsert_provider', {
        profile,
        apiKey: apiKey && apiKey.trim().length > 0 ? apiKey.trim() : null,
      });
    }

    if (!profile.id.trim()) throw new Error('Provider ID cannot be empty.');
    if (!profile.name.trim()) throw new Error('Provider display name cannot be empty.');
    if (!profile.default_model.trim()) throw new Error('Default model cannot be empty.');
    if (profile.timeout_ms < 1000 || profile.timeout_ms > 300000) {
      throw new Error('Timeout must be between 1,000 ms and 300,000 ms.');
    }
    const normalizedBaseUrl = normalizeProviderBaseUrlClient(profile.base_url, profile.kind);
    const cleanedWebsiteUrl = profile.website_url?.trim() ? profile.website_url.trim() : null;
    if (cleanedWebsiteUrl) {
      const siteErr = validateWebsiteUrlClient(cleanedWebsiteUrl);
      if (siteErr) throw new Error(siteErr);
    }
    const allowLan = Boolean(profile.options.allow_private_lan);
    const urlErr = validateProviderEndpointUrl(normalizedBaseUrl, allowLan);
    if (urlErr) throw new Error(urlErr);
    const hdrErr = validateCustomHeadersClient(profile.custom_headers);
    if (hdrErr) throw new Error(hdrErr);

    const settings = readPreviewSettings();
    const cleanedProfile: ProviderProfile = {
      ...profile,
      website_url: cleanedWebsiteUrl,
      base_url: normalizedBaseUrl,
      auto_connect: profile.auto_connect ?? true,
      custom_headers: profile.custom_headers.filter(
        (h) => h.name.trim().length > 0,
      ),
    };
    const idx = settings.providers.findIndex((p) => p.id === cleanedProfile.id);
    if (idx >= 0) {
      settings.providers[idx] = cleanedProfile;
    } else {
      settings.providers.push(cleanedProfile);
    }
    writePreviewSettings(settings);

    if (apiKey && apiKey.trim().length > 0) {
      previewSecretStore.set(cleanedProfile.id, apiKey.trim());
    }
    previewLastTests.delete(cleanedProfile.id);

    const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(
      cleanedProfile.base_url,
    );
    const hasKey = previewSecretStore.has(cleanedProfile.id);
    if (
      cleanedProfile.enabled &&
      cleanedProfile.auto_connect !== false &&
      (cleanedProfile.kind === 'ollama' || hasKey || isLoopback)
    ) {
      await auraIpc.testProviderConnection(cleanedProfile.id);
    }

    notifyPreview();
    notifyPreviewProviders();
    return buildPreviewProviderStatuses(settings);
  },

  async deleteProvider(providerId: string): Promise<ProviderRuntimeStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ProviderRuntimeStatus[]>('delete_provider', { providerId });
    }
    const settings = readPreviewSettings();
    settings.providers = settings.providers.filter((p) => p.id !== providerId);
    for (const [cat, route] of Object.entries(settings.model_routing.routes)) {
      if (!route) continue;
      if (route.provider_id === providerId) {
        delete settings.model_routing.routes[cat as keyof typeof settings.model_routing.routes];
      } else if (route.fallback_provider_id === providerId) {
        route.fallback_provider_id = null;
        route.fallback_model = null;
      }
    }
    if (settings.active_provider_id === providerId) {
      settings.active_provider_id =
        settings.providers.find((p) => p.enabled)?.id ??
        settings.providers[0]?.id ??
        '';
    }
    previewSecretStore.delete(providerId);
    previewLastTests.delete(providerId);
    writePreviewSettings(settings);
    notifyPreview();
    notifyPreviewProviders();
    return buildPreviewProviderStatuses(settings);
  },

  async clearProviderApiKey(providerId: string): Promise<ProviderRuntimeStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ProviderRuntimeStatus[]>('clear_provider_api_key', { providerId });
    }
    previewSecretStore.delete(providerId);
    previewLastTests.delete(providerId);
    notifyPreviewProviders();
    return buildPreviewProviderStatuses(readPreviewSettings());
  },

  async testProviderConnection(providerId: string): Promise<ConnectionTestResult> {
    if (isTauriRuntime()) {
      return invoke<ConnectionTestResult>('test_provider_connection', { providerId });
    }
    const settings = readPreviewSettings();
    const profile = settings.providers.find((p) => p.id === providerId);
    if (!profile) {
      throw new Error(`Provider "${providerId}" not found.`);
    }
    const allowLan = Boolean(profile.options.allow_private_lan);
    const urlErr = validateProviderEndpointUrl(profile.base_url, allowLan);
    const hdrErr = validateCustomHeadersClient(profile.custom_headers);

    const result: ConnectionTestResult = urlErr || hdrErr
      ? {
          provider_id: providerId,
          ok: false,
          status_code: null,
          latency_ms: 0,
          message: 'Blocked by security policy',
          error_detail: urlErr ?? hdrErr,
          discovered_models: [],
          tested_at_ms: Date.now(),
        }
      : {
          provider_id: providerId,
          ok: false,
          status_code: null,
          latency_ms: 0,
          message: 'Native HTTP probe unavailable in UI Preview Harness',
          error_detail:
            'Configuration and SSRF checks passed locally. Live connection tests execute strictly in the compiled Tauri 2 Rust backend to keep API keys out of browser DevTools.',
          discovered_models: [],
          tested_at_ms: Date.now(),
        };

    previewLastTests.set(providerId, result);
    notifyPreviewProviders();
    return result;
  },

  async autoConnectProviders(): Promise<ProviderRuntimeStatus[]> {
    if (isTauriRuntime()) {
      return invoke<ProviderRuntimeStatus[]>('auto_connect_providers');
    }
    const settings = readPreviewSettings();
    for (const p of settings.providers) {
      if (!p.enabled || p.auto_connect === false) continue;
      const isLoopback = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(
        p.base_url,
      );
      if (p.kind === 'ollama' || previewSecretStore.has(p.id) || isLoopback) {
        await auraIpc.testProviderConnection(p.id);
      }
    }
    notifyPreviewProviders();
    return buildPreviewProviderStatuses(readPreviewSettings());
  },

  async openExternalUrl(url: string): Promise<void> {
    const err = validateWebsiteUrlClient(url);
    if (err) throw new Error(err);
    const trimmed = url.trim();
    if (!trimmed) throw new Error('URL cannot be empty.');
    if (isTauriRuntime()) {
      await invoke('open_external_url', { url: trimmed });
      return;
    }
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(trimmed, '_blank', 'noopener,noreferrer');
    }
  },

  async openSystemPrivacySettings(
    pane: 'accessibility' | 'screen_recording' | 'automation' | 'microphone' | 'camera',
  ): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('open_system_privacy_settings', { pane });
    }
  },

  async updateModelRouting(routing: ModelRoutingConfig): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_model_routing', { routing });
    }
    const settings = readPreviewSettings();
    settings.model_routing = routing;
    writePreviewSettings(settings);
    notifyPreview();
    return settings;
  },

  async getUsageSummary(): Promise<UsageSummary> {
    if (isTauriRuntime()) {
      return invoke<UsageSummary>('get_usage_summary');
    }
    return {
      total_requests: 0,
      total_errors: 0,
      total_prompt_tokens: 0,
      total_completion_tokens: 0,
      total_tokens: 0,
      records: [],
    };
  },

  async resetUsageSummary(): Promise<UsageSummary> {
    if (isTauriRuntime()) {
      return invoke<UsageSummary>('reset_usage_summary');
    }
    return {
      total_requests: 0,
      total_errors: 0,
      total_prompt_tokens: 0,
      total_completion_tokens: 0,
      total_tokens: 0,
      records: [],
    };
  },

  async runAssistantPrompt(request: InferenceRequest): Promise<InferenceResponse> {
    if (isTauriRuntime()) {
      return invoke<InferenceResponse>('run_assistant_prompt', { request });
    }
    throw new Error(
      'Live AI inference runs exclusively inside the compiled Tauri 2 Rust backend (aura-providers) so API keys never enter browser DevTools. Build and launch the desktop app to send live prompts.',
    );
  },

  async listenSettingsChanged(cb: (settings: AuraSettings) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AuraSettings>(EVENT_SETTINGS_CHANGED, (event) => cb(event.payload));
    }
    const handler = () => cb(readPreviewSettings());
    previewListeners.add(handler);
    return () => {
      previewListeners.delete(handler);
    };
  },

  async listenRuntimeChanged(cb: (snapshot: RuntimeSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<RuntimeSnapshot>(EVENT_RUNTIME_CHANGED, (event) => cb(event.payload));
    }
    const handler = () => cb(buildPreviewSnapshot(readPreviewSettings()));
    previewListeners.add(handler);
    return () => {
      previewListeners.delete(handler);
    };
  },

  async listenProvidersChanged(
    cb: (statuses: ProviderRuntimeStatus[]) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<ProviderRuntimeStatus[]>(EVENT_PROVIDERS_CHANGED, (event) =>
        cb(event.payload),
      );
    }
    const handler = () => cb(buildPreviewProviderStatuses(readPreviewSettings()));
    previewProviderListeners.add(handler);
    return () => {
      previewProviderListeners.delete(handler);
    };
  },

  async listenInferenceDelta(cb: (chunk: StreamChunk) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<StreamChunk>(EVENT_INFERENCE_DELTA, (event) => cb(event.payload));
    }
    return () => {};
  },

  async listenNavigate(cb: (section: NavSectionId) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<NavSectionId>(EVENT_NAVIGATE, (event) => cb(event.payload));
    }
    return () => {};
  },

  // --- Phase 3: Live Voice Engine IPC ---

  async listAudioDevices(): Promise<AudioDeviceInfo[]> {
    if (isTauriRuntime()) {
      return invoke<AudioDeviceInfo[]>('list_audio_devices');
    }
    return [];
  },

  async getVoiceSnapshot(): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('get_voice_snapshot');
    }
    return previewVoiceSnapshot;
  },

  async startVoiceSession(): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('start_voice_session');
    }
    const settings = readPreviewSettings();
    if (settings.voice.global_mic_disabled || previewVoiceSnapshot.mic_globally_disabled) {
      throw new Error(
        'Microphone listening is globally disabled. Re-enable the microphone switch to capture audio.',
      );
    }
    throw new Error(
      'Native cpal microphone capture and live full-duplex voice sessions require the compiled Tauri 2 desktop app. Prerecorded audio simulation is intentionally disabled.',
    );
  },

  async stopVoiceSession(): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('stop_voice_session');
    }
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      state: 'idle',
      active: false,
      push_to_talk_active: false,
      input_level: 0,
      output_level: 0,
      waveform: Array.from({ length: 32 }, () => 0),
    };
    notifyPreviewVoice();
    return previewVoiceSnapshot;
  },

  async setVoiceMuted(muted: boolean): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('set_voice_muted', { muted });
    }
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      muted,
      input_level: muted ? 0 : previewVoiceSnapshot.input_level,
    };
    notifyPreviewVoice();
    return previewVoiceSnapshot;
  },

  async interruptVoice(): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('interrupt_voice');
    }
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      active_generation_id: previewVoiceSnapshot.active_generation_id + 1,
      output_level: 0,
      state: previewVoiceSnapshot.active ? 'interrupted' : 'idle',
    };
    notifyPreviewVoice();
    return previewVoiceSnapshot;
  },

  async pushToTalkSet(active: boolean): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('push_to_talk_set', { active });
    }
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      push_to_talk_active: active,
    };
    notifyPreviewVoice();
    return previewVoiceSnapshot;
  },

  async updateVoicePreferences(voice: VoicePreferences): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_voice_preferences', { voice });
    }
    if (voice.vad_sensitivity < 0.1 || voice.vad_sensitivity > 0.95) {
      throw new Error('VAD sensitivity must be between 0.10 and 0.95.');
    }
    if (voice.speaking_speed < 0.5 || voice.speaking_speed > 2.0) {
      throw new Error('Speaking speed must be between 0.50× and 2.00×.');
    }
    const current = readPreviewSettings();
    current.voice = voice;
    writePreviewSettings(current);
    notifyPreview();
    return current;
  },

  async listenVoiceState(cb: (snapshot: VoiceSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<VoiceSnapshot>(EVENT_VOICE_STATE, (event) => cb(event.payload));
    }
    const handler = () => cb(previewVoiceSnapshot);
    previewVoiceListeners.add(handler);
    return () => {
      previewVoiceListeners.delete(handler);
    };
  },

  // --- Phase 4: Live Vision Engine IPC ---

  async listCameraDevices(): Promise<CameraDeviceInfo[]> {
    if (isTauriRuntime()) {
      return invoke<CameraDeviceInfo[]>('list_camera_devices');
    }
    return [];
  },

  async getVisionSnapshot(): Promise<VisionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VisionSnapshot>('get_vision_snapshot');
    }
    previewVisionSnapshot = {
      ...previewVisionSnapshot,
      data_locality: computePreviewLocality(readPreviewSettings()),
    };
    return previewVisionSnapshot;
  },

  async setCameraActive(
    active: boolean,
    deviceId?: string | null,
    deviceName?: string | null,
  ): Promise<VisionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VisionSnapshot>('set_camera_active', {
        active,
        deviceId: deviceId ?? null,
        deviceName: deviceName ?? null,
      });
    }
    previewVisionSnapshot = {
      ...previewVisionSnapshot,
      camera_active: active,
      camera_disconnected: false,
      active_camera_id: active ? deviceId ?? null : null,
      active_camera_name: active ? deviceName ?? null : null,
      last_error: null,
    };
    notifyPreviewVision();
    return previewVisionSnapshot;
  },

  async reportCameraDisconnected(reason: string): Promise<VisionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VisionSnapshot>('report_camera_disconnected', { reason });
    }
    previewVisionSnapshot = {
      ...previewVisionSnapshot,
      camera_active: false,
      camera_disconnected: true,
      last_error: reason,
    };
    notifyPreviewVision();
    return previewVisionSnapshot;
  },

  async submitCameraFrame(
    dataBase64: string,
    source: string,
    label?: string | null,
    force = false,
  ): Promise<[CapturedFrame | null, VisionSnapshot]> {
    if (isTauriRuntime()) {
      return invoke<[CapturedFrame | null, VisionSnapshot]>('submit_camera_frame', {
        dataBase64,
        source,
        label: label ?? null,
        force,
      });
    }
    const clean = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const frame: CapturedFrame = {
      id: `pf-${Date.now()}`,
      source,
      label: label ?? null,
      mime_type: 'image/jpeg',
      width: 0,
      height: 0,
      byte_size: Math.round((clean.length * 3) / 4),
      data_base64: clean,
      captured_at_ms: Date.now(),
      change_score: 1,
    };
    previewVisionSnapshot = {
      ...previewVisionSnapshot,
      frames_captured: previewVisionSnapshot.frames_captured + 1,
      latest_frame: frame,
    };
    notifyPreviewVision();
    return [frame, previewVisionSnapshot];
  },

  async captureScreenFrame(
    region?: ScreenRegion | null,
  ): Promise<[CapturedFrame, VisionSnapshot]> {
    if (isTauriRuntime()) {
      return invoke<[CapturedFrame, VisionSnapshot]>('capture_screen_frame', {
        region: region ?? null,
      });
    }
    throw new Error(
      'Native desktop/region screenshot capture runs strictly inside the compiled Tauri 2 Rust backend (crates/aura-vision). Build and launch the desktop app to capture your screen.',
    );
  },

  async stopAllVisionCapture(): Promise<VisionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VisionSnapshot>('stop_all_vision_capture');
    }
    previewVisionSnapshot = {
      ...previewVisionSnapshot,
      camera_active: false,
      screen_capture_active: false,
      active_camera_id: null,
      active_camera_name: null,
    };
    notifyPreviewVision();
    return previewVisionSnapshot;
  },

  async analyzeVision(request: VisionAnalyzeRequest): Promise<InferenceResponse> {
    if (isTauriRuntime()) {
      return invoke<InferenceResponse>('analyze_vision', { request });
    }
    throw new Error(
      'Multimodal vision analysis runs exclusively through the compiled Tauri 2 Rust backend (aura-vision + aura-providers) so API keys stay out of browser DevTools. No fake image descriptions are generated.',
    );
  },

  async updateVisionPreferences(vision: VisionPreferences): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_vision_preferences', { vision });
    }
    if (vision.capture_interval_ms < 500 || vision.capture_interval_ms > 30000) {
      throw new Error('Capture interval must be between 500 ms and 30,000 ms.');
    }
    if (vision.max_dimension_px < 320 || vision.max_dimension_px > 2048) {
      throw new Error('Max resolution must be between 320 px and 2048 px.');
    }
    if (vision.jpeg_quality < 35 || vision.jpeg_quality > 95) {
      throw new Error('JPEG quality must be between 35 and 95.');
    }
    if (vision.change_threshold < 0.01 || vision.change_threshold > 0.4) {
      throw new Error('Change threshold must be between 0.01 and 0.40.');
    }
    const current = readPreviewSettings();
    current.vision = vision;
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewVision();
    return current;
  },

  async listenVisionState(cb: (snapshot: VisionSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<VisionSnapshot>(EVENT_VISION_STATE, (event) => cb(event.payload));
    }
    const handler = () => cb(previewVisionSnapshot);
    previewVisionListeners.add(handler);
    return () => {
      previewVisionListeners.delete(handler);
    };
  },

  // --- Phase 5: Native Computer Use Engine IPC ---

  async getTaskSnapshot(): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('get_task_snapshot');
    }
    return previewTaskSnapshot;
  },

  async getDesktopEnvironmentStatus(): Promise<DesktopEnvironmentStatus> {
    if (isTauriRuntime()) {
      return invoke<DesktopEnvironmentStatus>('get_desktop_environment_status');
    }
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const os = /mac/i.test(ua) ? 'macos' : /win/i.test(ua) ? 'windows' : 'linux';
    return {
      os,
      arch: 'x86_64',
      driver_name: 'UI Preview Harness (native driver inactive)',
      display_server: 'browser-preview',
      accessibility_granted: false,
      screen_recording_granted: false,
      input_control_available: false,
      playwright_available: false,
      playwright_status:
        'Playwright worker runs inside the Tauri 2 Rust backend (scripts/browser-worker.mjs).',
      open_windows: [],
      platform_guidance: [
        'Build and launch the native Tauri 2 desktop binary to grant OS Accessibility / Screen Recording permissions and execute real desktop actions.',
      ],
      limitations: [
        'Preview mode exercises the safety policy, approval gate, pause/resume/cancel, and emergency-stop state machine only. No native apps or files are touched.',
      ],
    };
  },

  async startComputerTask(goal: string): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('start_computer_task', { goal });
    }
    if (previewTaskSnapshot.emergency_stop_active) {
      throw new Error('Emergency stop is active. Reset emergency stop before starting a new task.');
    }
    const cleaned = goal.trim();
    if (!cleaned) {
      throw new Error('Task goal cannot be empty.');
    }
    const settings = readPreviewSettings();
    const highRisk = detectPreviewHighRisk(cleaned);
    const taskId = `preview-task-${Date.now()}`;
    const now = Date.now();

    if (highRisk && settings.safety_policy === 'read_only') {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        task_id: taskId,
        goal: cleaned,
        status: 'failed',
        current_phase: 'plan',
        current_operation: 'Blocked by Read-Only safety policy',
        progress_percent: 0,
        steps_completed: 0,
        steps_total: 1,
        pending_approval: null,
        last_error: `Read-Only policy blocked high-risk action (${highRisk}).`,
        steps: [
          {
            index: 0,
            phase: 'plan',
            description: cleaned,
            action_summary: cleaned,
            risk_level: 'high',
            status: 'blocked',
            verification_result: 'Blocked by Read-Only safety policy.',
            verified: false,
            screenshot_label: null,
            started_at_ms: now,
            finished_at_ms: now,
          },
        ],
        logs: [
          {
            id: `plog-${now}`,
            timestamp_ms: now,
            phase: 'plan',
            level: 'error',
            message: `Blocked high-risk action (${highRisk}) under Read-Only policy.`,
          },
        ],
        updated_at_ms: now,
      };
      notifyPreviewTask();
      if (settings.notifications.enabled && settings.notifications.notify_task_failed) {
        pushPreviewNotification(
          'Task Failed',
          `Blocked high-risk action (${highRisk}) under Read-Only policy.`,
          'error',
          'computer_use',
          'tasks',
        );
      }
      return previewTaskSnapshot;
    }

    if (highRisk) {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        task_id: taskId,
        goal: cleaned,
        status: 'awaiting_approval',
        current_phase: 'act',
        current_app: null,
        current_operation: `Awaiting explicit approval: ${cleaned}`,
        progress_percent: 25,
        steps_completed: 0,
        steps_total: 1,
        last_error: null,
        pending_approval: {
          id: `preview-apr-${now}`,
          task_id: taskId,
          step_index: 0,
          action_summary: cleaned,
          risk_level: 'high',
          category: highRisk,
          reason: `High-risk category (${highRisk.replace(/_/g, ' ')}) always requires explicit user approval.`,
          requested_at_ms: now,
        },
        steps: [
          {
            index: 0,
            phase: 'act',
            description: cleaned,
            action_summary: cleaned,
            risk_level: 'high',
            status: 'awaiting_approval',
            verification_result: null,
            verified: false,
            screenshot_label: null,
            started_at_ms: now,
            finished_at_ms: null,
          },
        ],
        logs: [
          {
            id: `plog-${now}`,
            timestamp_ms: now,
            phase: 'act',
            level: 'warn',
            message: `Approval gate triggered for high-risk category: ${highRisk}.`,
          },
        ],
        updated_at_ms: now,
      };
      notifyPreviewTask();
      if (settings.notifications.enabled && settings.notifications.notify_approval_required) {
        pushPreviewNotification(
          'Approval Required',
          `Explicit approval required: ${cleaned}`,
          'warning',
          'computer_use',
          'tasks',
        );
      }
      return previewTaskSnapshot;
    }

    previewTaskSnapshot = {
      ...previewTaskSnapshot,
      task_id: taskId,
      goal: cleaned,
      status: 'running',
      current_phase: 'plan',
      current_app: null,
      current_operation:
        'Preview mode: queued locally (native OS execution requires Tauri desktop binary)',
      progress_percent: 20,
      steps_completed: 0,
      steps_total: 1,
      pending_approval: null,
      last_error: null,
      steps: [
        {
          index: 0,
          phase: 'plan',
          description: cleaned,
          action_summary: cleaned,
          risk_level: 'low',
          status: 'pending_native_runtime',
          verification_result:
            'No native action executed in browser preview. Compile & launch the Tauri 2 app for real OS automation.',
          verified: false,
          screenshot_label: null,
          started_at_ms: now,
          finished_at_ms: null,
        },
      ],
      logs: [
        {
          id: `plog-${now}`,
          timestamp_ms: now,
          phase: 'observe',
          level: 'info',
          message: `Planned task "${cleaned}" in preview harness.`,
        },
        {
          id: `plog-${now + 1}`,
          timestamp_ms: now + 1,
          phase: 'plan',
          level: 'warn',
          message:
            'Native OS execution is disabled in browser preview so no fake app launches or file edits are reported.',
        },
      ],
      updated_at_ms: now,
    };
    notifyPreviewTask();
    return previewTaskSnapshot;
  },

  async pauseComputerTask(): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('pause_computer_task');
    }
    if (previewTaskSnapshot.status === 'running') {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        status: 'paused',
        current_operation: 'Paused by user',
        logs: [
          ...previewTaskSnapshot.logs,
          {
            id: `plog-${Date.now()}`,
            timestamp_ms: Date.now(),
            phase: previewTaskSnapshot.current_phase,
            level: 'info',
            message: 'Task paused by user.',
          },
        ],
      };
      notifyPreviewTask();
    }
    return previewTaskSnapshot;
  },

  async resumeComputerTask(): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('resume_computer_task');
    }
    if (previewTaskSnapshot.emergency_stop_active) {
      throw new Error('Emergency stop is active. Reset emergency stop before resuming.');
    }
    if (previewTaskSnapshot.status === 'paused') {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        status: 'running',
        current_operation: 'Resumed (awaiting native Tauri runtime for OS execution)',
        logs: [
          ...previewTaskSnapshot.logs,
          {
            id: `plog-${Date.now()}`,
            timestamp_ms: Date.now(),
            phase: previewTaskSnapshot.current_phase,
            level: 'info',
            message: 'Task resumed by user.',
          },
        ],
      };
      notifyPreviewTask();
    }
    return previewTaskSnapshot;
  },

  async cancelComputerTask(): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('cancel_computer_task');
    }
    previewTaskSnapshot = {
      ...previewTaskSnapshot,
      status: 'cancelled',
      pending_approval: null,
      current_operation: 'Cancelled by user',
      logs: [
        ...previewTaskSnapshot.logs,
        {
          id: `plog-${Date.now()}`,
          timestamp_ms: Date.now(),
          phase: previewTaskSnapshot.current_phase,
          level: 'warn',
          message: 'Task cancelled by user.',
        },
      ],
    };
    notifyPreviewTask();
    return previewTaskSnapshot;
  },

  async respondTaskApproval(
    approvalId: string,
    decision: ApprovalDecision,
  ): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('respond_task_approval', { approvalId, decision });
    }
    if (previewTaskSnapshot.pending_approval?.id !== approvalId) {
      throw new Error('No matching pending approval request.');
    }
    const now = Date.now();
    if (decision === 'deny') {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        status: 'cancelled',
        pending_approval: null,
        current_operation: 'Stopped after user denied approval',
        steps: previewTaskSnapshot.steps.map((s) =>
          s.index === 0
            ? { ...s, status: 'denied', verification_result: 'Denied by user.', finished_at_ms: now }
            : s,
        ),
        logs: [
          ...previewTaskSnapshot.logs,
          {
            id: `plog-${now}`,
            timestamp_ms: now,
            phase: 'act',
            level: 'warn',
            message: 'User denied high-risk action approval.',
          },
        ],
      };
    } else {
      previewTaskSnapshot = {
        ...previewTaskSnapshot,
        status: 'failed',
        pending_approval: null,
        current_operation: 'Approval recorded — native runtime required to execute',
        last_error: 'Native OS action execution requires the compiled Tauri 2 desktop binary.',
        steps: previewTaskSnapshot.steps.map((s) =>
          s.index === 0
            ? {
                ...s,
                status: 'approved_awaiting_native',
                verification_result:
                  'Approval granted. No native action executed in browser preview.',
                finished_at_ms: now,
              }
            : s,
        ),
        logs: [
          ...previewTaskSnapshot.logs,
          {
            id: `plog-${now}`,
            timestamp_ms: now,
            phase: 'act',
            level: 'info',
            message: 'User approved action once (native Tauri runtime required to execute).',
          },
        ],
      };
    }
    notifyPreviewTask();
    return previewTaskSnapshot;
  },

  async triggerEmergencyStop(reason?: string): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('trigger_emergency_stop', { reason: reason ?? null });
    }
    const msg = reason ?? 'Triggered manually from AURA interface';
    previewTaskSnapshot = {
      ...previewTaskSnapshot,
      status: 'emergency_stopped',
      emergency_stop_active: true,
      pending_approval: null,
      current_operation: 'EMERGENCY STOP engaged',
      last_error: msg,
      logs: [
        ...previewTaskSnapshot.logs,
        {
          id: `plog-${Date.now()}`,
          timestamp_ms: Date.now(),
          phase: previewTaskSnapshot.current_phase,
          level: 'error',
          message: `EMERGENCY STOP triggered: ${msg}`,
        },
      ],
    };
    notifyPreviewTask();
    return previewTaskSnapshot;
  },

  async resetEmergencyStop(): Promise<TaskSnapshot> {
    if (isTauriRuntime()) {
      return invoke<TaskSnapshot>('reset_emergency_stop');
    }
    previewTaskSnapshot = {
      ...previewTaskSnapshot,
      status: previewTaskSnapshot.status === 'emergency_stopped' ? 'idle' : previewTaskSnapshot.status,
      emergency_stop_active: false,
      current_operation: null,
      last_error: null,
      logs: [
        ...previewTaskSnapshot.logs,
        {
          id: `plog-${Date.now()}`,
          timestamp_ms: Date.now(),
          phase: previewTaskSnapshot.current_phase,
          level: 'info',
          message: 'Emergency stop reset. Computer Use Engine ready.',
        },
      ],
    };
    notifyPreviewTask();
    return previewTaskSnapshot;
  },

  async updateAutomationPreferences(
    automation: AutomationPreferences,
  ): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_automation_preferences', { automation });
    }
    if (automation.max_steps_per_task < 1 || automation.max_steps_per_task > 100) {
      throw new Error('Max steps per task must be between 1 and 100.');
    }
    const current = readPreviewSettings();
    current.automation = automation;
    writePreviewSettings(current);
    notifyPreview();
    return current;
  },

  async listenTaskState(cb: (snapshot: TaskSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<TaskSnapshot>(EVENT_TASK_STATE, (event) => cb(event.payload));
    }
    const handler = () => cb(previewTaskSnapshot);
    previewTaskListeners.add(handler);
    return () => {
      previewTaskListeners.delete(handler);
    };
  },

  // --- Phase 6: AURA Mobile Companion IPC ---

  async getCompanionSnapshot(): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('get_companion_snapshot');
    }
    return previewCompanionSnapshot;
  },

  async startCompanionGateway(): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('start_companion_gateway');
    }
    throw new Error(
      'The TLS WebSocket (wss://) companion gateway runs strictly inside the compiled Tauri 2 Rust backend (crates/aura-companion).',
    );
  },

  async stopCompanionGateway(): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('stop_companion_gateway');
    }
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      gateway_running: false,
      active_camera_device_id: null,
    };
    notifyPreviewCompanion();
    return previewCompanionSnapshot;
  },

  async createCompanionPairingOffer(): Promise<PairingOffer> {
    if (isTauriRuntime()) {
      return invoke<PairingOffer>('create_companion_pairing_offer');
    }
    const settings = readPreviewSettings();
    const pairingId = `pair-${randomHexPreview(8)}`;
    const secret = randomHexPreview(24);
    const host = previewCompanionSnapshot.listen_host;
    const port = settings.companion.listen_port;
    const fp = previewCompanionSnapshot.cert_sha256;
    const exp = Date.now() + settings.companion.pairing_ttl_secs * 1000;
    const params = new URLSearchParams({
      id: pairingId,
      secret,
      host,
      port: String(port),
      fp,
      exp: String(exp),
    });
    const offer: PairingOffer = {
      version: 1,
      pairing_id: pairingId,
      pairing_secret: secret,
      host,
      port,
      cert_sha256: fp,
      expires_at_ms: exp,
      pairing_uri: `aura-pair://v1?${params.toString()}`,
    };
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      listen_port: port,
      active_pairing: offer,
    };
    notifyPreviewCompanion();
    return offer;
  },

  async disconnectCompanionDevice(deviceId: string): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('disconnect_companion_device', { deviceId });
    }
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      devices: previewCompanionSnapshot.devices.map((d) =>
        d.device_id === deviceId
          ? { ...d, state: 'paired_offline', camera_streaming: false }
          : d,
      ),
      active_camera_device_id:
        previewCompanionSnapshot.active_camera_device_id === deviceId
          ? null
          : previewCompanionSnapshot.active_camera_device_id,
    };
    notifyPreviewCompanion();
    return previewCompanionSnapshot;
  },

  async revokeCompanionDevice(deviceId: string): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('revoke_companion_device', { deviceId });
    }
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      devices: previewCompanionSnapshot.devices.map((d) =>
        d.device_id === deviceId
          ? { ...d, revoked: true, state: 'revoked', camera_streaming: false }
          : d,
      ),
      active_camera_device_id:
        previewCompanionSnapshot.active_camera_device_id === deviceId
          ? null
          : previewCompanionSnapshot.active_camera_device_id,
    };
    notifyPreviewCompanion();
    return previewCompanionSnapshot;
  },

  async selectPhoneCamera(deviceId?: string | null): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('select_phone_camera', {
        deviceId: deviceId ?? null,
      });
    }
    const target = deviceId
      ? previewCompanionSnapshot.devices.find((d) => d.device_id === deviceId && !d.revoked)
      : previewCompanionSnapshot.devices.find(
          (d) =>
            !d.revoked &&
            (d.state === 'connected' ||
              d.state === 'streaming_camera' ||
              d.state === 'paused_background'),
        );
    if (!target) {
      throw new Error(
        'No paired mobile device is currently connected. Pair your phone in Settings → Mobile Companion.',
      );
    }
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      active_camera_device_id: target.device_id,
      devices: previewCompanionSnapshot.devices.map((d) =>
        d.device_id === target.device_id
          ? { ...d, camera_streaming: true, state: 'streaming_camera' }
          : d,
      ),
    };
    notifyPreviewCompanion();
    return previewCompanionSnapshot;
  },

  async stopPhoneCamera(): Promise<CompanionSnapshot> {
    if (isTauriRuntime()) {
      return invoke<CompanionSnapshot>('stop_phone_camera');
    }
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      active_camera_device_id: null,
      devices: previewCompanionSnapshot.devices.map((d) =>
        d.camera_streaming
          ? { ...d, camera_streaming: false, state: 'connected' }
          : d,
      ),
    };
    notifyPreviewCompanion();
    return previewCompanionSnapshot;
  },

  async updateCompanionPreferences(
    companion: CompanionPreferences,
  ): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_companion_preferences', { companion });
    }
    if (companion.listen_port < 1024 || companion.listen_port > 65535) {
      throw new Error('Listen port must be between 1024 and 65535.');
    }
    if (companion.pairing_ttl_secs < 60 || companion.pairing_ttl_secs > 600) {
      throw new Error('Pairing TTL must be between 60 and 600 seconds.');
    }
    if (companion.max_bandwidth_kbps < 100 || companion.max_bandwidth_kbps > 2500) {
      throw new Error('Max camera bandwidth must be between 100 and 2500 kbps.');
    }
    const current = readPreviewSettings();
    current.companion = companion;
    writePreviewSettings(current);
    previewCompanionSnapshot = {
      ...previewCompanionSnapshot,
      listen_port: companion.listen_port,
    };
    notifyPreview();
    notifyPreviewCompanion();
    return current;
  },

  async listenCompanionState(cb: (snapshot: CompanionSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<CompanionSnapshot>(EVENT_COMPANION_STATE, (event) => cb(event.payload));
    }
    const handler = () => cb(previewCompanionSnapshot);
    previewCompanionListeners.add(handler);
    return () => {
      previewCompanionListeners.delete(handler);
    };
  },

  // --- Phase 7: Autonomous Agent Engine IPC ---

  async getAgentControlCenter(): Promise<AgentControlCenterSnapshot> {
    if (isTauriRuntime()) {
      return invoke<AgentControlCenterSnapshot>('get_agent_control_center');
    }
    return buildPreviewAgentSnapshot();
  },

  async submitAgentTask(goal: string): Promise<AgentTaskRecord> {
    if (isTauriRuntime()) {
      return invoke<AgentTaskRecord>('submit_agent_task', { goal });
    }
    const cleaned = goal.trim();
    if (!cleaned) throw new Error('Task goal cannot be empty.');
    const prefs = readPreviewSettings().agents;
    const plan = buildPreviewAgentPlan(cleaned, prefs);
    const activeCount = previewAgentTasks.filter(
      (t) => t.status === 'running' || t.status === 'paused' || t.status === 'planning',
    ).length;
    const queued = activeCount >= prefs.max_parallel_tasks;
    const now = Date.now();
    const id = `agt-preview-${previewAgentSeq++}`;
    if (queued && plan.steps[0]) {
      plan.steps[0].status = 'pending';
    }
    const rec: AgentTaskRecord = {
      id,
      goal: cleaned,
      active_target: null,
      status: queued ? 'pending' : 'running',
      complexity: plan.complexity,
      plan,
      current_step_index: 0,
      progress_percent: queued ? 0 : 10,
      result_summary: null,
      last_error: null,
      checkpoint: {
        task_id: id,
        next_step_index: 0,
        target_override: null,
        artifacts: {},
        saved_at_ms: now,
      },
      created_at_ms: now,
      updated_at_ms: now,
      finished_at_ms: null,
    };
    previewAgentTasks = [rec, ...previewAgentTasks];
    pushPreviewAgentActivity(
      id,
      plan.specialists_used[0] ?? 'direct',
      queued ? 'info' : 'warn',
      queued
        ? `Queued "${cleaned}" (concurrency limit ${prefs.max_parallel_tasks} reached).`
        : `Planned "${cleaned}" (${plan.summary}) — native LLM/tool execution requires compiled Tauri 2 binary.`,
    );
    notifyPreviewAgents();
    return rec;
  },

  async interruptAgentTask(
    taskId: string,
    command: InterruptionCommand,
  ): Promise<AgentControlCenterSnapshot> {
    if (isTauriRuntime()) {
      return invoke<AgentControlCenterSnapshot>('interrupt_agent_task', { taskId, command });
    }
    const idx = previewAgentTasks.findIndex((t) => t.id === taskId);
    if (idx < 0) throw new Error(`Task not found: ${taskId}`);
    const now = Date.now();
    const t = previewAgentTasks[idx];

    switch (command.type) {
      case 'stop': {
        previewAgentTasks[idx] = {
          ...t,
          status: 'cancelled',
          finished_at_ms: now,
          updated_at_ms: now,
          checkpoint: {
            task_id: t.id,
            next_step_index: t.current_step_index,
            target_override: t.active_target,
            artifacts: {},
            saved_at_ms: now,
          },
          plan: {
            ...t.plan,
            steps: t.plan.steps.map((s, i) =>
              i === t.current_step_index ? { ...s, status: 'cancelled' } : s,
            ),
          },
        };
        pushPreviewAgentActivity(t.id, 'direct', 'warn', 'Task stopped by user.');
        break;
      }
      case 'wait': {
        previewAgentTasks[idx] = { ...t, status: 'paused', updated_at_ms: now };
        pushPreviewAgentActivity(t.id, 'direct', 'info', 'Task paused (Wait).');
        break;
      }
      case 'continue': {
        previewAgentTasks[idx] = { ...t, status: 'running', updated_at_ms: now };
        pushPreviewAgentActivity(t.id, 'direct', 'info', 'Task resumed (Continue).');
        break;
      }
      case 'skip_step': {
        const nextIdx = Math.min(t.plan.steps.length, t.current_step_index + 1);
        const done = nextIdx >= t.plan.steps.length;
        previewAgentTasks[idx] = {
          ...t,
          current_step_index: done ? t.plan.steps.length - 1 : nextIdx,
          status: done ? 'completed' : t.status,
          progress_percent: Math.round((nextIdx / Math.max(1, t.plan.steps.length)) * 100),
          result_summary: done
            ? 'All steps skipped or completed in preview mode (no fabricated output).'
            : t.result_summary,
          updated_at_ms: now,
          finished_at_ms: done ? now : null,
          plan: {
            ...t.plan,
            steps: t.plan.steps.map((s, i) => {
              if (i === t.current_step_index) {
                return {
                  ...s,
                  status: 'skipped',
                  verification_note: 'Skipped by user interruption.',
                  finished_at_ms: now,
                };
              }
              if (!done && i === nextIdx) {
                return { ...s, status: 'running', started_at_ms: now };
              }
              return s;
            }),
          },
        };
        pushPreviewAgentActivity(t.id, 'direct', 'warn', `Skipped step ${t.current_step_index + 1}.`);
        break;
      }
      case 'change_target': {
        previewAgentTasks[idx] = {
          ...t,
          active_target: command.new_target,
          updated_at_ms: now,
          plan: {
            ...t.plan,
            steps: t.plan.steps.map((s) =>
              s.status === 'pending' || s.status === 'running'
                ? { ...s, instruction: `${s.title} [Updated target: ${command.new_target}]` }
                : s,
            ),
          },
        };
        pushPreviewAgentActivity(
          t.id,
          'direct',
          'info',
          `Target changed to "${command.new_target}"; prior steps preserved.`,
        );
        break;
      }
      case 'do_something_else': {
        await this.interruptAgentTask(taskId, { type: 'stop' });
        await this.submitAgentTask(command.new_goal);
        return buildPreviewAgentSnapshot();
      }
    }
    notifyPreviewAgents();
    return buildPreviewAgentSnapshot();
  },

  async voiceInterruptAgent(
    taskId: string | null,
    utterance: string,
  ): Promise<[InterruptionCommand, AgentControlCenterSnapshot]> {
    if (isTauriRuntime()) {
      return invoke<[InterruptionCommand, AgentControlCenterSnapshot]>(
        'voice_interrupt_agent',
        { taskId, utterance },
      );
    }
    const prefs = readPreviewSettings().agents;
    if (!prefs.allow_voice_interruption) {
      throw new Error('Voice interruption is disabled in Agent settings.');
    }
    const cmd = parseVoiceInterruptionClient(utterance);
    if (!cmd) {
      throw new Error(`Unrecognized voice interruption: "${utterance}"`);
    }
    const target =
      taskId ??
      previewAgentTasks.find(
        (t) => t.status === 'running' || t.status === 'paused' || t.status === 'pending',
      )?.id;
    if (!target) {
      throw new Error('No active task to interrupt.');
    }
    const snap = await this.interruptAgentTask(target, cmd);
    return [cmd, snap];
  },

  async recoverAgentTask(taskId: string): Promise<AgentControlCenterSnapshot> {
    if (isTauriRuntime()) {
      return invoke<AgentControlCenterSnapshot>('recover_agent_task', { taskId });
    }
    const idx = previewAgentTasks.findIndex((t) => t.id === taskId);
    if (idx < 0) throw new Error(`Task not found: ${taskId}`);
    const t = previewAgentTasks[idx];
    const cpIdx = t.checkpoint?.next_step_index ?? t.current_step_index;
    const now = Date.now();
    previewAgentTasks[idx] = {
      ...t,
      status: 'running',
      current_step_index: cpIdx,
      last_error: null,
      finished_at_ms: null,
      updated_at_ms: now,
      plan: {
        ...t.plan,
        steps: t.plan.steps.map((s, i) =>
          i >= cpIdx && s.status !== 'verified' && s.status !== 'skipped'
            ? { ...s, status: i === cpIdx ? 'running' : 'pending', error: null }
            : s,
        ),
      },
    };
    pushPreviewAgentActivity(
      t.id,
      'direct',
      'info',
      `Recovered task from checkpoint at step ${cpIdx + 1}.`,
    );
    notifyPreviewAgents();
    return buildPreviewAgentSnapshot();
  },

  async updateAgentPreferences(agents: AgentPreferences): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_agent_preferences', { agents });
    }
    if (agents.max_parallel_tasks < 1 || agents.max_parallel_tasks > 6) {
      throw new Error('Max parallel tasks must be between 1 and 6.');
    }
    if (agents.max_steps_per_plan < 1 || agents.max_steps_per_plan > 30) {
      throw new Error('Max steps per plan must be between 1 and 30.');
    }
    const current = readPreviewSettings();
    current.agents = agents;
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewAgents();
    return current;
  },

  async listenAgentsState(cb: (snapshot: AgentControlCenterSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<AgentControlCenterSnapshot>(EVENT_AGENTS_STATE, (event) => cb(event.payload));
    }
    const handler = () => cb(buildPreviewAgentSnapshot());
    previewAgentListeners.add(handler);
    return () => {
      previewAgentListeners.delete(handler);
    };
  },

  __resetPreviewAgentsForTests(): void {
    previewAgentTasks = [];
    previewAgentActivity = [];
    previewAgentSeq = 1;
    notifyPreviewAgents();
  },

  // --- Phase 8: AURA Memory System IPC ---

  async getMemorySnapshot(): Promise<MemorySnapshot> {
    if (isTauriRuntime()) {
      return invoke<MemorySnapshot>('get_memory_snapshot');
    }
    return buildPreviewMemorySnapshot();
  },

  async searchMemories(
    query: string,
    kind?: MemoryKind | null,
    limit = 25,
  ): Promise<RetrievedMemory[]> {
    if (isTauriRuntime()) {
      return invoke<RetrievedMemory[]>('search_memories', {
        query,
        kind: kind ?? null,
        limit,
      });
    }
    return searchPreviewMemories(query, kind, limit);
  },

  async saveMemory(input: MemorySaveInput): Promise<MemorySaveOutcome> {
    if (isTauriRuntime()) {
      return invoke<MemorySaveOutcome>('save_memory', { input });
    }
    const prefs = readPreviewSettings().memory;
    if (!prefs.enabled) {
      throw new Error('Memory is currently disabled in settings.');
    }
    const title = input.title.trim();
    const content = input.content.trim();
    if (!title || !content) {
      throw new Error('Memory title and content cannot be empty.');
    }
    const blocked = inspectPreviewMemoryPrivacy(title, content, input.source ?? 'manual');
    if (blocked) {
      throw new Error(blocked);
    }
    const hash = normMemHash(title, content);
    const now = Date.now();
    const exact = previewMemories.find((m) => m.content_hash === hash);
    if (exact) {
      exact.updated_at_ms = now;
      exact.pinned = exact.pinned || Boolean(input.pinned);
      notifyPreviewMemory();
      return {
        record: exact,
        merged_duplicate: true,
        duplicate_reason: 'Exact duplicate detected — merged with existing memory.',
      };
    }
    const fullText = `${title} ${content}`;
    const near = previewMemories.find(
      (m) => memSimilarity(fullText, `${m.title} ${m.content}`) >= 0.86,
    );
    if (near) {
      near.updated_at_ms = now;
      near.pinned = near.pinned || Boolean(input.pinned);
      notifyPreviewMemory();
      return {
        record: near,
        merged_duplicate: true,
        duplicate_reason: 'Near-duplicate memory detected — merged instead of duplicating.',
      };
    }
    const record: MemoryRecord = {
      id: `mem-preview-${previewMemSeq++}`,
      kind: input.kind,
      title,
      content,
      summary: input.summary?.trim() || summarizePreviewText(title, content),
      tags: input.tags ?? [],
      source: input.source ?? 'manual',
      pinned: Boolean(input.pinned),
      content_hash: hash,
      access_count: 0,
      created_at_ms: now,
      updated_at_ms: now,
    };
    previewMemories = [record, ...previewMemories];
    notifyPreviewMemory();
    return { record, merged_duplicate: false, duplicate_reason: null };
  },

  async updateMemory(input: MemoryUpdateInput): Promise<MemoryRecord> {
    if (isTauriRuntime()) {
      return invoke<MemoryRecord>('update_memory', { input });
    }
    const prefs = readPreviewSettings().memory;
    if (!prefs.enabled) {
      throw new Error('Memory is currently disabled in settings.');
    }
    const blocked = inspectPreviewMemoryPrivacy(input.title, input.content, 'manual_edit');
    if (blocked) throw new Error(blocked);
    const idx = previewMemories.findIndex((m) => m.id === input.id);
    if (idx < 0) throw new Error(`Memory not found: ${input.id}`);
    const now = Date.now();
    const updated: MemoryRecord = {
      ...previewMemories[idx],
      kind: input.kind,
      title: input.title.trim(),
      content: input.content.trim(),
      summary: input.summary?.trim() || summarizePreviewText(input.title, input.content),
      tags: input.tags ?? previewMemories[idx].tags,
      pinned: input.pinned ?? previewMemories[idx].pinned,
      content_hash: normMemHash(input.title, input.content),
      updated_at_ms: now,
    };
    previewMemories[idx] = updated;
    notifyPreviewMemory();
    return updated;
  },

  async deleteMemory(id: string): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('delete_memory', { id });
    }
    const before = previewMemories.length;
    previewMemories = previewMemories.filter((m) => m.id !== id);
    notifyPreviewMemory();
    return previewMemories.length < before;
  },

  async summarizeToMemory(
    kind: MemoryKind,
    title: string,
    rawText: string,
    tags: string[],
  ): Promise<MemorySaveOutcome> {
    if (isTauriRuntime()) {
      return invoke<MemorySaveOutcome>('summarize_to_memory', {
        kind,
        title,
        rawText,
        tags,
      });
    }
    const summary = summarizePreviewText(title, rawText);
    if (!summary) {
      throw new Error(
        'Blocked by privacy guard: all lines were sensitive or empty.',
      );
    }
    return this.saveMemory({
      kind,
      title,
      content: summary,
      summary,
      tags,
      source: 'summarizer',
    });
  },

  async retrieveMemoryContext(query: string): Promise<MemoryContextSelection> {
    if (isTauriRuntime()) {
      return invoke<MemoryContextSelection>('retrieve_memory_context', { query });
    }
    const prefs = readPreviewSettings().memory;
    const total = previewMemories.length;
    if (!prefs.enabled || !prefs.auto_retrieve || !query.trim()) {
      return {
        query,
        items: [],
        total_memories: total,
        used_chars: 0,
        budget_chars: prefs.max_context_chars,
        memory_enabled: prefs.enabled,
        formatted_prompt_block: '',
      };
    }
    const candidates = searchPreviewMemories(query, null, prefs.max_context_items * 2);
    const items: RetrievedMemory[] = [];
    const lines: string[] = [];
    let used = 0;
    for (const item of candidates) {
      if (item.score < prefs.min_relevance_score) continue;
      if (items.length >= prefs.max_context_items) break;
      const line = `- [${item.record.kind}] ${item.record.title}: ${item.record.summary || item.record.content}`;
      if (used + line.length > prefs.max_context_chars) continue;
      used += line.length;
      lines.push(line);
      items.push(item);
    }
    return {
      query,
      items,
      total_memories: total,
      used_chars: used,
      budget_chars: prefs.max_context_chars,
      memory_enabled: true,
      formatted_prompt_block:
        lines.length > 0 ? `Relevant personal memories:\n${lines.join('\n')}` : '',
    };
  },

  async exportMemoriesJson(): Promise<string> {
    if (isTauriRuntime()) {
      return invoke<string>('export_memories_json');
    }
    return JSON.stringify(
      {
        schema_version: 2,
        exported_at_ms: Date.now(),
        memories: previewMemories,
      },
      null,
      2,
    );
  },

  async importMemoriesJson(json: string): Promise<MemoryImportReport> {
    if (isTauriRuntime()) {
      return invoke<MemoryImportReport>('import_memories_json', { json });
    }
    const parsed = JSON.parse(json) as { memories?: MemoryRecord[] };
    const list = Array.isArray(parsed.memories) ? parsed.memories : [];
    let imported_count = 0;
    let merged_duplicates = 0;
    let blocked_sensitive = 0;
    const errors: string[] = [];
    for (const item of list) {
      try {
        const res = await this.saveMemory({
          kind: item.kind,
          title: item.title,
          content: item.content,
          summary: item.summary,
          tags: item.tags ?? [],
          source: 'import',
          pinned: item.pinned,
        });
        if (res.merged_duplicate) merged_duplicates += 1;
        else imported_count += 1;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('privacy guard')) blocked_sensitive += 1;
        else errors.push(msg);
      }
    }
    return { imported_count, merged_duplicates, blocked_sensitive, errors };
  },

  async updateMemoryPreferences(memory: MemoryPreferences): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_memory_preferences', { memory });
    }
    const current = readPreviewSettings();
    current.memory = memory;
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewMemory();
    return current;
  },

  async listenMemoryChanged(cb: (snapshot: MemorySnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<MemorySnapshot>(EVENT_MEMORY_CHANGED, (event) => cb(event.payload));
    }
    const handler = () => cb(buildPreviewMemorySnapshot());
    previewMemoryListeners.add(handler);
    return () => {
      previewMemoryListeners.delete(handler);
    };
  },

  __resetPreviewMemoryForTests(): void {
    previewMemories = [];
    previewMemSeq = 1;
    notifyPreviewMemory();
  },

  // --- Phase 9: MCP & Plugin Ecosystem IPC ---

  async getMcpEcosystem(): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('get_mcp_ecosystem');
    }
    return buildPreviewMcpSnapshot();
  },

  async upsertMcpServer(
    config: McpServerConfig,
    authToken?: string | null,
  ): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('upsert_mcp_server', {
        config,
        authToken: authToken && authToken.trim().length > 0 ? authToken.trim() : null,
      });
    }
    if (!config.id.trim() || !config.name.trim()) {
      throw new Error('Server ID and name cannot be empty.');
    }
    if (config.transport === 'stdio') {
      const cmd = (config.command ?? '').trim();
      if (!cmd) throw new Error('Stdio MCP server requires a command executable.');
      if (/[;|&`$\n\r]/.test(cmd)) {
        throw new Error('Command contains disallowed shell metacharacters.');
      }
    } else {
      const urlErr = validateProviderEndpointUrl(config.url ?? '', config.allow_private_lan);
      if (urlErr) throw new Error(urlErr);
    }
    const current = readPreviewSettings();
    const idx = current.mcp.servers.findIndex((s) => s.id === config.id);
    if (idx >= 0) current.mcp.servers[idx] = config;
    else current.mcp.servers.push(config);
    writePreviewSettings(current);

    if (authToken && authToken.trim().length > 0) {
      previewMcpTokens.set(config.id, authToken.trim());
    }
    pushPreviewMcpLog(config.id, 'upsert_server', config.id, 'ok', `Saved MCP server "${config.name}".`);
    notifyPreview();
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async deleteMcpServer(serverId: string): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('delete_mcp_server', { serverId });
    }
    const current = readPreviewSettings();
    current.mcp.servers = current.mcp.servers.filter((s) => s.id !== serverId);
    writePreviewSettings(current);
    previewMcpTokens.delete(serverId);
    notifyPreview();
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async connectMcpServer(serverId: string): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('connect_mcp_server', { serverId });
    }
    pushPreviewMcpLog(
      serverId,
      'connect',
      serverId,
      'error',
      'Live stdio/HTTP MCP transport requires the compiled Tauri 2 Rust backend (crates/aura-mcp).',
    );
    notifyPreviewMcp();
    throw new Error(
      'Live stdio/HTTP MCP connections execute strictly inside the compiled Tauri 2 Rust backend (crates/aura-mcp) to isolate subprocess environments and keep tokens in OS Keychain.',
    );
  },

  async disconnectMcpServer(serverId: string): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('disconnect_mcp_server', { serverId });
    }
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async setMcpToolEnabled(
    serverId: string,
    toolName: string,
    enabled: boolean,
  ): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('set_mcp_tool_enabled', {
        serverId,
        toolName,
        enabled,
      });
    }
    const current = readPreviewSettings();
    const srv = current.mcp.servers.find((s) => s.id === serverId);
    if (srv) {
      srv.disabled_tools = enabled
        ? srv.disabled_tools.filter((t) => t !== toolName)
        : Array.from(new Set([...srv.disabled_tools, toolName]));
      writePreviewSettings(current);
    }
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async installPluginManifest(manifest: PluginManifest): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('install_plugin_manifest', { manifest });
    }
    if (!manifest.id?.trim() || !/^[a-zA-Z0-9_-]+$/.test(manifest.id)) {
      throw new Error('Plugin ID must contain only letters, digits, hyphens, or underscores.');
    }
    if (!manifest.name?.trim() || !manifest.entry_command?.trim()) {
      throw new Error('Plugin manifest requires name and entry_command.');
    }
    for (const tool of manifest.tools ?? []) {
      if (!tool.input_schema || tool.input_schema.type !== 'object') {
        throw new Error(`Invalid input_schema for tool '${tool.name}': root type must be 'object'.`);
      }
    }
    const existingIdx = previewPlugins.findIndex((p) => p.id === manifest.id);
    if (existingIdx >= 0) previewPlugins[existingIdx] = manifest;
    else previewPlugins.push(manifest);
    pushPreviewMcpLog(manifest.id, 'install_plugin', manifest.id, 'ok', `Installed plugin "${manifest.name}" v${manifest.version}.`);
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async setPluginEnabled(pluginId: string, enabled: boolean): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('set_plugin_enabled', { pluginId, enabled });
    }
    const current = readPreviewSettings();
    current.mcp.disabled_plugin_ids = enabled
      ? current.mcp.disabled_plugin_ids.filter((id) => id !== pluginId)
      : Array.from(new Set([...current.mcp.disabled_plugin_ids, pluginId]));
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async updatePluginPermissions(
    pluginId: string,
    permissions: PluginPermission[],
  ): Promise<McpEcosystemSnapshot> {
    if (isTauriRuntime()) {
      return invoke<McpEcosystemSnapshot>('update_plugin_permissions', {
        pluginId,
        permissions,
      });
    }
    const current = readPreviewSettings();
    current.mcp.granted_plugin_permissions[pluginId] = permissions;
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewMcp();
    return buildPreviewMcpSnapshot();
  },

  async invokeEcosystemTool(
    toolId: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    if (isTauriRuntime()) {
      return invoke<unknown>('invoke_ecosystem_tool', { toolId, args });
    }
    const snap = buildPreviewMcpSnapshot();
    const tool = snap.tools.find((t) => t.id === toolId);
    if (!tool) throw new Error(`Tool not found: ${toolId}`);
    if (!tool.enabled) throw new Error(`Tool '${tool.name}' is disabled.`);

    const argErr = validateToolArgsClient(tool.input_schema, args);
    if (argErr) {
      pushPreviewMcpLog(tool.id, tool.name, tool.source_id, 'error', argErr);
      notifyPreviewMcp();
      throw new Error(argErr);
    }

    if (tool.source_kind === 'plugin') {
      const granted = readPreviewSettings().mcp.granted_plugin_permissions[tool.source_id] ?? [];
      const missing = tool.required_permissions.find((p) => !granted.includes(p));
      if (missing) {
        const msg = `Plugin '${tool.source_name}' lacks granted permission '${missing}'.`;
        pushPreviewMcpLog(tool.id, tool.name, tool.source_id, 'blocked', msg);
        notifyPreviewMcp();
        throw new Error(msg);
      }
    }

    if (tool.sensitive && snap.require_approval_for_sensitive) {
      const id = `tapr-${previewMcpSeq++}`;
      previewMcpApprovals.set(id, {
        prompt: {
          id,
          tool_id: tool.id,
          tool_name: tool.name,
          source_name: tool.source_name,
          reason: tool.sensitivity_reason ?? 'Sensitive operation requires approval.',
          arguments_preview: JSON.stringify(args).slice(0, 240),
          requested_at_ms: Date.now(),
        },
        args,
      });
      pushPreviewMcpLog(tool.id, tool.name, tool.source_id, 'blocked', 'Awaiting explicit approval for sensitive tool.');
      notifyPreviewMcp();
      throw new Error(`Sensitive tool requires explicit user approval: ${tool.name}`);
    }

    pushPreviewMcpLog(
      tool.id,
      tool.name,
      tool.source_id,
      'ok',
      'Validated schema & permissions in preview harness (native execution requires Tauri 2 binary).',
    );
    notifyPreviewMcp();
    return { preview_only: true, validated: true, tool: tool.name };
  },

  async respondToolApproval(approvalId: string, approve: boolean): Promise<unknown> {
    if (isTauriRuntime()) {
      return invoke<unknown>('respond_tool_approval', { approvalId, approve });
    }
    const entry = previewMcpApprovals.get(approvalId);
    if (!entry) throw new Error('Approval prompt not found.');
    previewMcpApprovals.delete(approvalId);
    if (!approve) {
      pushPreviewMcpLog(
        entry.prompt.tool_id,
        entry.prompt.tool_name,
        entry.prompt.source_name,
        'denied',
        'User denied sensitive tool call.',
      );
      notifyPreviewMcp();
      return null;
    }
    pushPreviewMcpLog(
      entry.prompt.tool_id,
      entry.prompt.tool_name,
      entry.prompt.source_name,
      'ok',
      'Approval granted once (native execution requires Tauri 2 binary).',
    );
    notifyPreviewMcp();
    return { preview_only: true, approved: true, tool: entry.prompt.tool_name };
  },

  async updateMcpPreferences(mcp: McpPluginPreferences): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('update_mcp_preferences', { mcp });
    }
    const current = readPreviewSettings();
    current.mcp = mcp;
    writePreviewSettings(current);
    notifyPreview();
    notifyPreviewMcp();
    return current;
  },

  async listenMcpChanged(cb: (snapshot: McpEcosystemSnapshot) => void): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<McpEcosystemSnapshot>(EVENT_MCP_CHANGED, (event) => cb(event.payload));
    }
    const handler = () => cb(buildPreviewMcpSnapshot());
    previewMcpListeners.add(handler);
    return () => {
      previewMcpListeners.delete(handler);
    };
  },

  __resetPreviewMcpForTests(): void {
    previewMcpTokens.clear();
    previewPlugins = [];
    previewMcpApprovals.clear();
    previewMcpLogs = [];
    previewMcpSeq = 1;
    notifyPreviewMcp();
  },

  // --- Phase 11: Always-Available Desktop Presence IPC ---

  async setGlobalMicDisabled(disabled: boolean): Promise<VoiceSnapshot> {
    if (isTauriRuntime()) {
      return invoke<VoiceSnapshot>('set_global_mic_disabled', { disabled });
    }
    const current = readPreviewSettings();
    current.voice.global_mic_disabled = disabled;
    writePreviewSettings(current);
    previewVoiceSnapshot = {
      ...previewVoiceSnapshot,
      mic_globally_disabled: disabled,
      ...(disabled
        ? {
            active: false,
            background_standby: false,
            push_to_talk_active: false,
            state: 'idle' as const,
            input_level: 0,
            output_level: 0,
            waveform: Array.from({ length: 32 }, () => 0),
          }
        : {}),
    };
    notifyPreview();
    notifyPreviewVoice();
    if (current.notifications.enabled) {
      pushPreviewNotification(
        disabled ? 'Microphone Globally Disabled' : 'Microphone Re-enabled',
        disabled
          ? 'All audio capture stopped. AURA will not listen until re-enabled.'
          : 'Microphone switch is enabled. Audio is captured only when listening starts.',
        disabled ? 'warning' : 'info',
        'desktop_presence',
        'voice',
      );
    }
    return previewVoiceSnapshot;
  },

  async setOrbLayout(
    size: OrbSize,
    preset: OrbPositionPreset,
    x: number | null = null,
    y: number | null = null,
  ): Promise<AuraSettings> {
    if (isTauriRuntime()) {
      return invoke<AuraSettings>('set_orb_layout', { size, preset, x, y });
    }
    const current = readPreviewSettings();
    current.window.orb_size = size;
    current.window.orb_position_preset = preset;
    current.window.orb_x = x;
    current.window.orb_y = y;
    writePreviewSettings(current);
    notifyPreview();
    return current;
  },

  async setMainAlwaysOnTop(pinned: boolean): Promise<boolean> {
    if (isTauriRuntime()) {
      return invoke<boolean>('set_main_always_on_top', { pinned });
    }
    const current = readPreviewSettings();
    current.window.main_always_on_top = pinned;
    writePreviewSettings(current);
    notifyPreview();
    return pinned;
  },

  async hideAssistant(): Promise<void> {
    if (isTauriRuntime()) {
      await invoke('hide_assistant');
      return;
    }
    previewOrbVisible = false;
    const current = readPreviewSettings();
    current.window.orb_enabled = false;
    writePreviewSettings(current);
    notifyPreview();
  },

  async quickScreenshotAnalysis(prompt?: string): Promise<DesktopNotification> {
    if (isTauriRuntime()) {
      return invoke<DesktopNotification>('quick_screenshot_analysis', {
        prompt: prompt ?? null,
      });
    }
    const detail =
      'Preview harness: native screen capture requires the compiled Tauri 2 desktop binary. ' +
      (prompt ? `Prompt queued: "${prompt}"` : 'Ready for Vision Studio analysis.');
    return pushPreviewNotification(
      'Quick Screenshot Analysis',
      detail,
      'info',
      'vision',
      'vision',
    );
  },

  async listNotifications(): Promise<DesktopNotification[]> {
    if (isTauriRuntime()) {
      return invoke<DesktopNotification[]>('list_notifications');
    }
    return [...previewNotifications];
  },

  async dismissNotification(id: string): Promise<DesktopNotification[]> {
    if (isTauriRuntime()) {
      return invoke<DesktopNotification[]>('dismiss_notification', { id });
    }
    previewNotifications = previewNotifications.map((n) =>
      n.id === id ? { ...n, dismissed: true } : n,
    );
    notifyPreviewNotifications();
    return [...previewNotifications];
  },

  async clearNotifications(): Promise<DesktopNotification[]> {
    if (isTauriRuntime()) {
      return invoke<DesktopNotification[]>('clear_notifications');
    }
    previewNotifications = [];
    notifyPreviewNotifications();
    return [];
  },

  async listenNotificationsChanged(
    cb: (notifications: DesktopNotification[]) => void,
  ): Promise<UnlistenFn> {
    if (isTauriRuntime()) {
      return listen<DesktopNotification[]>(EVENT_NOTIFICATIONS_CHANGED, (event) =>
        cb(event.payload),
      );
    }
    const handler = () => cb([...previewNotifications]);
    previewNotificationListeners.add(handler);
    return () => {
      previewNotificationListeners.delete(handler);
    };
  },

  __resetPreviewNotificationsForTests(): void {
    previewNotifications = [];
    previewNotifSeq = 1;
    previewShortcutIds = ['toggle_orb', 'toggle_main'];
    notifyPreviewNotifications();
  },
};
