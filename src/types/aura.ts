export type ThemeMode = 'system' | 'light' | 'dark';
export type AccentPreset = 'aurora' | 'sapphire' | 'graphite' | 'emerald';
export type SafetyPolicyTier = 'ask_every_time' | 'session_scoped' | 'read_only';
export type ProviderKind =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'openai_compatible'
  | 'custom_http';

export type ModelCategory =
  | 'general_text'
  | 'reasoning'
  | 'vision'
  | 'realtime_audio'
  | 'speech_to_text'
  | 'text_to_speech'
  | 'embeddings';

export const MODEL_CATEGORIES: Array<{
  id: ModelCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'general_text',
    label: 'General Text',
    description: 'Daily chat, drafting, summarization, and fast tool calls',
  },
  {
    id: 'reasoning',
    label: 'Reasoning',
    description: 'Deep planning, coding, math, and multi-step analysis',
  },
  {
    id: 'vision',
    label: 'Vision',
    description: 'Screenshot understanding, camera frames, and image QA',
  },
  {
    id: 'realtime_audio',
    label: 'Real-Time Audio',
    description: 'Bidirectional low-latency voice conversation models',
  },
  {
    id: 'speech_to_text',
    label: 'Speech-to-Text',
    description: 'Audio transcription and streaming dictation endpoints',
  },
  {
    id: 'text_to_speech',
    label: 'Text-to-Speech',
    description: 'Natural voice synthesis for spoken assistant responses',
  },
  {
    id: 'embeddings',
    label: 'Embeddings',
    description: 'Vector representations for local SQLite semantic memory',
  },
];

export type StreamingProtocol = 'sse' | 'ndjson' | 'none';
export type CapabilitySource = 'preset' | 'user_configured' | 'probed';

export interface StreamingConfig {
  enabled: boolean;
  protocol: StreamingProtocol;
}

export interface ProviderCapabilities {
  supported_categories: ModelCategory[];
  supports_streaming: boolean;
  supports_tool_calling: boolean;
  supports_json_mode: boolean;
  supports_vision_input: boolean;
  supports_system_prompt: boolean;
  supports_usage_reporting: boolean;
  source: CapabilitySource;
}

export interface ProviderHeader {
  name: string;
  value: string;
}

export interface ProviderProfile {
  id: string;
  name: string;
  kind: ProviderKind;
  website_url?: string | null;
  base_url: string;
  default_model: string;
  category_models: Partial<Record<ModelCategory, string>>;
  custom_headers: ProviderHeader[];
  timeout_ms: number;
  streaming: StreamingConfig;
  options: Record<string, string | number | boolean | null>;
  capabilities: ProviderCapabilities;
  auto_connect?: boolean;
  enabled: boolean;
}

export interface CategoryRoute {
  provider_id: string;
  model: string;
  fallback_provider_id: string | null;
  fallback_model: string | null;
}

export interface ModelRoutingConfig {
  routes: Partial<Record<ModelCategory, CategoryRoute>>;
}

export type MessageRole = 'system' | 'user' | 'assistant';

export interface ImageAttachment {
  id: string;
  mime_type: string;
  data_base64: string;
  label?: string | null;
  width?: number | null;
  height?: number | null;
}

export interface ChatMessage {
  role: MessageRole;
  content: string;
  images?: ImageAttachment[];
}

export interface InferenceRequest {
  request_id: string;
  category: ModelCategory;
  provider_id?: string | null;
  model?: string | null;
  messages: ChatMessage[];
  stream?: boolean;
  temperature?: number;
  max_tokens?: number;
}

export interface TokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
}

export interface InferenceResponse {
  request_id: string;
  provider_id: string;
  model: string;
  category: ModelCategory;
  text: string;
  reasoning_text: string | null;
  usage: TokenUsage | null;
  latency_ms: number;
  used_fallback: boolean;
}

export interface StreamChunk {
  request_id: string;
  provider_id: string;
  model: string;
  delta_text: string;
  delta_reasoning: string | null;
  done: boolean;
  usage: TokenUsage | null;
}

export interface ConnectionTestResult {
  provider_id: string;
  ok: boolean;
  status_code: number | null;
  latency_ms: number;
  message: string;
  error_detail: string | null;
  discovered_models: string[];
  tested_at_ms: number;
}

export interface ProviderRuntimeStatus {
  profile: ProviderProfile;
  has_api_key: boolean;
  api_key_hint: string | null;
  credential_backend: string;
  last_test: ConnectionTestResult | null;
}

export interface ProviderUsageRecord {
  provider_id: string;
  model: string;
  category: string;
  requests: number;
  errors: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  total_latency_ms: number;
  last_error: string | null;
  last_used_ms: number;
}

export interface UsageSummary {
  total_requests: number;
  total_errors: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  total_tokens: number;
  records: ProviderUsageRecord[];
}

export type AssistantMode =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'acting'
  | 'paused';

export type NavSectionId =
  | 'home'
  | 'assistant'
  | 'voice'
  | 'vision'
  | 'computer-control'
  | 'tasks'
  | 'agents'
  | 'memory'
  | 'providers'
  | 'mcp'
  | 'settings';

export type OrbSize = 'compact' | 'standard' | 'large';
export type OrbPositionPreset =
  | 'bottom_right'
  | 'bottom_left'
  | 'top_right'
  | 'top_left'
  | 'custom';
export type NotificationSeverity = 'info' | 'success' | 'warning' | 'error';

export interface DesktopNotification {
  id: string;
  title: string;
  body: string;
  severity: NotificationSeverity;
  source: string;
  action_section: string | null;
  persistent: boolean;
  dismissed: boolean;
  created_at_ms: number;
}

export interface NotificationPreferences {
  enabled: boolean;
  notify_task_complete: boolean;
  notify_task_failed: boolean;
  notify_approval_required: boolean;
  persist_until_dismissed: boolean;
  show_on_orb: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  notify_task_complete: true,
  notify_task_failed: true,
  notify_approval_required: true,
  persist_until_dismissed: true,
  show_on_orb: true,
};

export interface ShortcutConfig {
  toggle_orb: string;
  toggle_main: string;
  quick_voice?: string;
  quick_screenshot?: string;
  toggle_mic?: string;
}

export interface WindowPreferences {
  orb_enabled: boolean;
  orb_always_on_top: boolean;
  main_always_on_top: boolean;
  orb_size: OrbSize;
  orb_position_preset: OrbPositionPreset;
  orb_x: number | null;
  orb_y: number | null;
  close_to_tray: boolean;
  show_in_dock: boolean;
  launch_at_login: boolean;
  confirm_on_quit: boolean;
  start_minimized: boolean;
  sidebar_compact: boolean;
  reduce_motion: boolean;
}

export interface MemoryPreferences {
  enabled: boolean;
  local_only: boolean;
  retention_days: number;
  auto_retrieve: boolean;
  auto_summarize: boolean;
  max_context_items: number;
  max_context_chars: number;
  min_relevance_score: number;
}

export const DEFAULT_MEMORY_PREFERENCES: MemoryPreferences = {
  enabled: true,
  local_only: true,
  retention_days: 90,
  auto_retrieve: true,
  auto_summarize: true,
  max_context_items: 6,
  max_context_chars: 2400,
  min_relevance_score: 0.18,
};

export type MemoryKind =
  | 'user_preference'
  | 'personal_instruction'
  | 'project_info'
  | 'task_history'
  | 'conversation_summary'
  | 'frequent_workflow';

export const MEMORY_KIND_META: Array<{ id: MemoryKind; label: string }> = [
  { id: 'user_preference', label: 'User Preferences' },
  { id: 'personal_instruction', label: 'Personal Instructions' },
  { id: 'project_info', label: 'Project Information' },
  { id: 'task_history', label: 'Task History' },
  { id: 'conversation_summary', label: 'Conversation Summaries' },
  { id: 'frequent_workflow', label: 'Frequent Workflows' },
];

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  title: string;
  content: string;
  summary: string;
  tags: string[];
  source: string;
  pinned: boolean;
  content_hash: string;
  access_count: number;
  created_at_ms: number;
  updated_at_ms: number;
}

export interface RetrievedMemory {
  record: MemoryRecord;
  score: number;
  keyword_score: number;
  semantic_score: number;
  match_reason: string;
}

export interface MemoryContextSelection {
  query: string;
  items: RetrievedMemory[];
  total_memories: number;
  used_chars: number;
  budget_chars: number;
  memory_enabled: boolean;
  formatted_prompt_block: string;
}

export interface MemorySaveInput {
  kind: MemoryKind;
  title: string;
  content: string;
  summary?: string | null;
  tags?: string[];
  source?: string;
  pinned?: boolean;
}

export interface MemoryUpdateInput {
  id: string;
  kind: MemoryKind;
  title: string;
  content: string;
  summary?: string | null;
  tags?: string[];
  pinned?: boolean;
}

export interface MemorySaveOutcome {
  record: MemoryRecord;
  merged_duplicate: boolean;
  duplicate_reason: string | null;
}

export interface MemoryImportReport {
  imported_count: number;
  merged_duplicates: number;
  blocked_sensitive: number;
  errors: string[];
}

export interface MemorySnapshot {
  db_path: string;
  schema_version: number;
  total_count: number;
  counts_by_kind: Record<string, number>;
  memories: MemoryRecord[];
  local_only: boolean;
  enabled: boolean;
}

export type VoicePipelineMode = 'auto' | 'realtime_s2s' | 'stt_llm_tts';
export type ListeningMode = 'hands_free' | 'push_to_talk' | 'wake_word';
export type VoiceState =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'speaking'
  | 'interrupted'
  | 'reconnecting'
  | 'error';

export const VOICE_STATE_LABELS: Record<VoiceState, string> = {
  idle: 'IDLE',
  listening: 'LISTENING',
  processing: 'PROCESSING',
  speaking: 'SPEAKING',
  interrupted: 'INTERRUPTED',
  reconnecting: 'RECONNECTING',
  error: 'ERROR',
};

export interface VoicePreferences {
  pipeline_mode: VoicePipelineMode;
  listening_mode: ListeningMode;
  input_device_id: string | null;
  vad_sensitivity: number;
  barge_in_enabled: boolean;
  barge_in_min_speech_ms: number;
  silence_end_ms: number;
  noise_suppression_enabled: boolean;
  echo_guard_multiplier: number;
  wake_word_enabled: boolean;
  wake_word_phrase: string;
  voice_id: string;
  speaking_speed: number;
  auto_reconnect: boolean;
  max_reconnect_attempts: number;
  global_mic_disabled: boolean;
  background_voice_enabled: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  is_default: boolean;
  sample_rate: number;
  channels: number;
}

export interface LatencyMetrics {
  vad_to_stt_ms: number | null;
  stt_ms: number | null;
  llm_ttft_ms: number | null;
  tts_first_audio_ms: number | null;
  barge_in_stop_ms: number | null;
  end_to_end_ms: number | null;
}

export interface VoiceTranscriptEntry {
  id: string;
  generation_id: number;
  role: string;
  text: string;
  interrupted: boolean;
  timestamp_ms: number;
}

export interface VoiceSnapshot {
  state: VoiceState;
  active: boolean;
  muted: boolean;
  mic_globally_disabled?: boolean;
  background_standby?: boolean;
  push_to_talk_active: boolean;
  pipeline_active: VoicePipelineMode;
  active_generation_id: number;
  input_level: number;
  output_level: number;
  noise_floor: number;
  waveform: number[];
  selected_device_name: string | null;
  reconnect_attempt: number;
  last_error: string | null;
  latency: LatencyMetrics;
  transcripts: VoiceTranscriptEntry[];
}

export const DEFAULT_VOICE_PREFERENCES: VoicePreferences = {
  pipeline_mode: 'auto',
  listening_mode: 'hands_free',
  input_device_id: null,
  vad_sensitivity: 0.55,
  barge_in_enabled: true,
  barge_in_min_speech_ms: 160,
  silence_end_ms: 650,
  noise_suppression_enabled: true,
  echo_guard_multiplier: 1.65,
  wake_word_enabled: false,
  wake_word_phrase: 'aura',
  voice_id: 'alloy',
  speaking_speed: 1.0,
  auto_reconnect: true,
  max_reconnect_attempts: 5,
  global_mic_disabled: false,
  background_voice_enabled: false,
};

export type ScreenCaptureMode = 'full_display' | 'active_window' | 'region';
export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'not_determined';
export type VisionTaskKind =
  | 'visual_qa'
  | 'scene_understanding'
  | 'object_recognition'
  | 'ocr'
  | 'document_understanding'
  | 'diagram_analysis'
  | 'image_comparison'
  | 'repair_guidance';

export const VISION_TASKS: Array<{ id: VisionTaskKind; label: string }> = [
  { id: 'visual_qa', label: 'Visual Q&A' },
  { id: 'scene_understanding', label: 'Scene Understanding' },
  { id: 'object_recognition', label: 'Object Recognition' },
  { id: 'ocr', label: 'OCR / Read Text' },
  { id: 'document_understanding', label: 'Document Analysis' },
  { id: 'diagram_analysis', label: 'Diagram & Schema' },
  { id: 'image_comparison', label: 'Image Comparison' },
  { id: 'repair_guidance', label: 'Device Repair' },
];

export const LIVE_VISION_PROMPTS: Array<{ label: string; task: VisionTaskKind }> = [
  { label: 'What am I looking at?', task: 'scene_understanding' },
  { label: 'What is this object?', task: 'object_recognition' },
  { label: 'Read this document.', task: 'ocr' },
  { label: 'Explain this machine.', task: 'diagram_analysis' },
  { label: 'What is happening in front of me?', task: 'scene_understanding' },
  { label: 'Help me repair this device.', task: 'repair_guidance' },
  { label: 'Describe the contents of my desk.', task: 'scene_understanding' },
];

export interface VisionPreferences {
  camera_device_id: string | null;
  capture_interval_ms: number;
  max_dimension_px: number;
  jpeg_quality: number;
  change_detection_enabled: boolean;
  change_threshold: number;
  auto_attach_live_context: boolean;
  screen_capture_mode: ScreenCaptureMode;
}

export const DEFAULT_VISION_PREFERENCES: VisionPreferences = {
  camera_device_id: null,
  capture_interval_ms: 2500,
  max_dimension_px: 1024,
  jpeg_quality: 78,
  change_detection_enabled: true,
  change_threshold: 0.06,
  auto_attach_live_context: true,
  screen_capture_mode: 'full_display',
};

export interface CameraDeviceInfo {
  id: string;
  name: string;
  model_id: string | null;
  is_default: boolean;
  connected: boolean;
}

export interface ScreenRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisionPermissions {
  camera: PermissionStatus;
  screen_recording: PermissionStatus;
  platform_guidance: string[];
}

export type DataLocality =
  | { mode: 'local_only'; provider_name: string; endpoint: string }
  | { mode: 'remote_provider'; provider_name: string; host: string }
  | { mode: 'unconfigured' };

export interface CapturedFrame {
  id: string;
  source: string;
  label: string | null;
  mime_type: string;
  width: number;
  height: number;
  byte_size: number;
  data_base64: string;
  captured_at_ms: number;
  change_score: number;
}

export interface VisionAnalyzeRequest {
  request_id: string;
  task_kind: VisionTaskKind;
  prompt: string;
  provider_id?: string | null;
  model?: string | null;
  images?: ImageAttachment[];
  include_live_frame: boolean;
  stream?: boolean;
}

export interface VisionSnapshot {
  camera_active: boolean;
  screen_capture_active: boolean;
  active_camera_id: string | null;
  active_camera_name: string | null;
  camera_disconnected: boolean;
  frames_captured: number;
  frames_skipped_unchanged: number;
  frames_sent_to_ai: number;
  latest_frame: CapturedFrame | null;
  permissions: VisionPermissions;
  data_locality: DataLocality;
  last_error: string | null;
}

// --- Phase 5: Native Computer Use Engine ---

export type ExecutionPhase = 'observe' | 'plan' | 'act' | 'verify' | 'continue';

export const EXECUTION_PHASES: Array<{ id: ExecutionPhase; label: string }> = [
  { id: 'observe', label: 'OBSERVE' },
  { id: 'plan', label: 'PLAN' },
  { id: 'act', label: 'ACT' },
  { id: 'verify', label: 'VERIFY' },
  { id: 'continue', label: 'CONTINUE' },
];

export type TaskStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'completed'
  | 'cancelled'
  | 'emergency_stopped'
  | 'failed';

export type ActionRiskLevel = 'low' | 'medium' | 'high';

export type HighRiskCategory =
  | 'delete_files'
  | 'send_message'
  | 'make_purchase'
  | 'submit_form'
  | 'privileged_command'
  | 'modify_system_settings';

export type ApprovalDecision = 'approve_once' | 'deny';

export const HIGH_RISK_RULES: Array<{
  id: HighRiskCategory;
  label: string;
  description: string;
}> = [
  {
    id: 'delete_files',
    label: 'Deleting files',
    description: 'Destructive filesystem removal (always blocked on system roots & home dir).',
  },
  {
    id: 'send_message',
    label: 'Sending messages',
    description: 'Emails, chats, SMS, or external communications sent on your behalf.',
  },
  {
    id: 'make_purchase',
    label: 'Making purchases',
    description: 'Checkout flows, payments, subscriptions, or order confirmation buttons.',
  },
  {
    id: 'submit_form',
    label: 'Submitting forms',
    description: 'Final submission of web forms sending data to external sites.',
  },
  {
    id: 'privileged_command',
    label: 'Running privileged commands',
    description: 'Commands involving sudo, admin elevation, diskutil, reg, or systemctl.',
  },
  {
    id: 'modify_system_settings',
    label: 'Modifying system settings',
    description: 'Changes to OS security, networking, firewall, or protected locations.',
  },
];

export const DESKTOP_COMMAND_PRESETS: Array<{ label: string; command: string }> = [
  { label: 'Open Safari', command: 'Open Safari' },
  { label: 'Open Chrome', command: 'Open Chrome' },
  { label: 'Open Logic Pro', command: 'Open Logic Pro' },
  { label: 'Open project folder', command: 'Open my project folder' },
  { label: 'Find document', command: 'Find a specific document' },
  { label: 'Organize downloads', command: 'Organize my downloads' },
  { label: 'New folder', command: 'Create a new folder AURA Notes' },
  { label: 'Take screenshot', command: 'Take a screenshot' },
  { label: 'Search file', command: 'Search for a file report' },
  {
    label: 'Open Chrome & search',
    command: 'Open Chrome and search the web for Tauri 2 docs',
  },
];

export interface AutomationPreferences {
  emergency_stop_shortcut: string;
  capture_verification_screenshots: boolean;
  max_steps_per_task: number;
  browser_headless: boolean;
  browser_executable_path: string | null;
}

export const DEFAULT_AUTOMATION_PREFERENCES: AutomationPreferences = {
  emergency_stop_shortcut: 'CommandOrControl+Shift+Escape',
  capture_verification_screenshots: true,
  max_steps_per_task: 25,
  browser_headless: false,
  browser_executable_path: null,
};

export interface WindowInfo {
  app_name: string;
  window_title: string;
  pid: number | null;
  is_focused: boolean;
  bounds: [number, number, number, number] | null;
}

export interface DesktopEnvironmentStatus {
  os: string;
  arch: string;
  driver_name: string;
  display_server: string | null;
  accessibility_granted: boolean;
  screen_recording_granted: boolean;
  input_control_available: boolean;
  playwright_available: boolean;
  playwright_status: string;
  open_windows: WindowInfo[];
  platform_guidance: string[];
  limitations: string[];
}

export interface ApprovalRequest {
  id: string;
  task_id: string;
  step_index: number;
  action_summary: string;
  risk_level: ActionRiskLevel;
  category: HighRiskCategory | null;
  reason: string;
  requested_at_ms: number;
}

export interface ExecutionLogEntry {
  id: string;
  timestamp_ms: number;
  phase: ExecutionPhase;
  level: string;
  message: string;
}

export interface TaskStepRecord {
  index: number;
  phase: ExecutionPhase;
  description: string;
  action_summary: string;
  risk_level: ActionRiskLevel;
  status: string;
  verification_result: string | null;
  verified: boolean;
  screenshot_label: string | null;
  started_at_ms: number;
  finished_at_ms: number | null;
}

export interface TaskSnapshot {
  task_id: string | null;
  goal: string | null;
  status: TaskStatus;
  current_phase: ExecutionPhase;
  current_app: string | null;
  current_operation: string | null;
  progress_percent: number;
  steps_completed: number;
  steps_total: number;
  emergency_stop_active: boolean;
  pending_approval: ApprovalRequest | null;
  steps: TaskStepRecord[];
  logs: ExecutionLogEntry[];
  latest_screenshot: CapturedFrame | null;
  last_error: string | null;
  updated_at_ms: number;
}

// --- Phase 6: AURA Mobile Companion ---

export type DevicePlatform = 'ios' | 'android' | 'unknown';
export type DeviceConnectionState =
  | 'paired_offline'
  | 'connected'
  | 'streaming_camera'
  | 'paused_background'
  | 'revoked';
export type MobileAppLifecycle = 'active' | 'inactive' | 'background';

export interface CompanionPreferences {
  enabled: boolean;
  listen_port: number;
  pairing_ttl_secs: number;
  session_ttl_hours: number;
  max_bandwidth_kbps: number;
  allow_voice_input: boolean;
  allow_task_notifications: boolean;
  preferred_camera_device_id: string | null;
}

export const DEFAULT_COMPANION_PREFERENCES: CompanionPreferences = {
  enabled: false,
  listen_port: 48443,
  pairing_ttl_secs: 300,
  session_ttl_hours: 168,
  max_bandwidth_kbps: 450,
  allow_voice_input: true,
  allow_task_notifications: true,
  preferred_camera_device_id: null,
};

export interface PairingOffer {
  version: number;
  pairing_id: string;
  pairing_secret: string;
  host: string;
  port: number;
  cert_sha256: string;
  expires_at_ms: number;
  pairing_uri: string;
}

export interface PairedDeviceInfo {
  device_id: string;
  device_name: string;
  platform: DevicePlatform;
  paired_at_ms: number;
  expires_at_ms: number;
  last_seen_ms: number;
  state: DeviceConnectionState;
  app_lifecycle: MobileAppLifecycle;
  revoked: boolean;
  camera_streaming: boolean;
  latency_ms: number | null;
  bandwidth_kbps: number | null;
  target_fps: number | null;
  frames_received: number;
}

export interface CompanionSnapshot {
  gateway_running: boolean;
  listen_host: string;
  listen_port: number;
  cert_sha256: string;
  active_pairing: PairingOffer | null;
  devices: PairedDeviceInfo[];
  active_camera_device_id: string | null;
  last_error: string | null;
}

// --- Phase 7: Autonomous Agent Engine ---

export type AgentKind =
  | 'direct'
  | 'research'
  | 'browser'
  | 'computer_use'
  | 'vision'
  | 'coding'
  | 'file_management';

export type TaskComplexity = 'simple' | 'multi_step';

export type AgentTaskStatus =
  | 'pending'
  | 'planning'
  | 'running'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'failed';

export type StepStatus =
  | 'pending'
  | 'running'
  | 'retrying'
  | 'verified'
  | 'skipped'
  | 'failed'
  | 'cancelled';

export type InterruptionCommand =
  | { type: 'stop' }
  | { type: 'wait' }
  | { type: 'continue' }
  | { type: 'skip_step' }
  | { type: 'change_target'; new_target: string }
  | { type: 'do_something_else'; new_goal: string };

export interface AgentPreferences {
  max_parallel_tasks: number;
  max_retries_per_step: number;
  max_steps_per_plan: number;
  auto_spawn_specialists: boolean;
  allow_voice_interruption: boolean;
  enabled_specialists: string[];
}

export const ALL_SPECIALIST_IDS = [
  'research',
  'browser',
  'computer_use',
  'vision',
  'coding',
  'file_management',
] as const;

export const DEFAULT_AGENT_PREFERENCES: AgentPreferences = {
  max_parallel_tasks: 2,
  max_retries_per_step: 2,
  max_steps_per_plan: 12,
  auto_spawn_specialists: true,
  allow_voice_interruption: true,
  enabled_specialists: [...ALL_SPECIALIST_IDS],
};

export const AGENT_KIND_LABELS: Record<AgentKind, string> = {
  direct: 'Direct Assistant',
  research: 'Research Agent',
  browser: 'Browser Agent',
  computer_use: 'Computer Use Agent',
  vision: 'Vision Agent',
  coding: 'Coding Agent',
  file_management: 'File Management Agent',
};

export const AGENT_EXAMPLE_PROMPTS: Array<{ label: string; goal: string }> = [
  {
    label: 'Aerospace report',
    goal: 'Find information about five aerospace engineering programs, compare them, and create a report.',
  },
  {
    label: 'Simple question (Direct)',
    goal: 'What is the boiling point of water?',
  },
  {
    label: 'Audit & draft fixes',
    goal: 'Audit src/ for accessibility issues and draft fixes.',
  },
  {
    label: 'Organize PDFs',
    goal: 'Organize Downloads and summarize new PDFs.',
  },
];

export interface PlannedStep {
  index: number;
  title: string;
  instruction: string;
  agent: AgentKind;
  tool_name: string;
  status: StepStatus;
  attempts: number;
  output: string | null;
  error: string | null;
  verified: boolean;
  verification_note: string | null;
  started_at_ms: number | null;
  finished_at_ms: number | null;
}

export interface ExecutionPlan {
  complexity: TaskComplexity;
  summary: string;
  specialists_used: AgentKind[];
  steps: PlannedStep[];
}

export interface TaskCheckpoint {
  task_id: string;
  next_step_index: number;
  target_override: string | null;
  artifacts: Record<string, string>;
  saved_at_ms: number;
}

export interface AgentSpecialistInfo {
  id: string;
  kind: AgentKind;
  name: string;
  description: string;
  model_category: string;
  tools: string[];
  enabled: boolean;
  active_tasks: number;
}

export interface AgentActivityEntry {
  id: string;
  task_id: string | null;
  agent: AgentKind;
  level: string;
  message: string;
  timestamp_ms: number;
}

export interface AgentTaskRecord {
  id: string;
  goal: string;
  active_target: string | null;
  status: AgentTaskStatus;
  complexity: TaskComplexity;
  plan: ExecutionPlan;
  current_step_index: number;
  progress_percent: number;
  result_summary: string | null;
  last_error: string | null;
  checkpoint: TaskCheckpoint | null;
  created_at_ms: number;
  updated_at_ms: number;
  finished_at_ms: number | null;
}

export interface AgentControlCenterSnapshot {
  max_parallel_tasks: number;
  running_count: number;
  pending_count: number;
  completed_count: number;
  failed_count: number;
  tasks: AgentTaskRecord[];
  specialists: AgentSpecialistInfo[];
  activity: AgentActivityEntry[];
}

// --- Phase 9: MCP & Plugin Ecosystem ---

export type McpTransportKind = 'stdio' | 'streamable_http' | 'sse';
export type McpAuthKind = 'none' | 'bearer_token' | 'api_key_header' | 'oauth2_token';
export type PluginCategory =
  | 'productivity'
  | 'browser'
  | 'developer_tools'
  | 'file_management'
  | 'calendar'
  | 'communication';

export type PluginPermission =
  | 'read_files'
  | 'write_files'
  | 'network_outbound'
  | 'run_subprocess'
  | 'calendar_read'
  | 'calendar_write'
  | 'send_messages'
  | 'browser_control'
  | 'notifications';

export const PLUGIN_PERMISSION_LABELS: Record<PluginPermission, string> = {
  read_files: 'Read Files',
  write_files: 'Write Files (Sensitive)',
  network_outbound: 'Outbound Network',
  run_subprocess: 'Run Subprocess (Sensitive)',
  calendar_read: 'Read Calendar',
  calendar_write: 'Write Calendar (Sensitive)',
  send_messages: 'Send Messages (Sensitive)',
  browser_control: 'Browser Control (Sensitive)',
  notifications: 'Notifications',
};

export interface McpServerConfig {
  id: string;
  name: string;
  transport: McpTransportKind;
  url: string | null;
  command: string | null;
  args: string[];
  working_dir: string | null;
  env_allowlist: string[];
  auth_kind: McpAuthKind;
  auth_header_name: string | null;
  enabled: boolean;
  timeout_ms: number;
  allow_private_lan: boolean;
  disabled_tools: string[];
}

export interface McpPluginPreferences {
  servers: McpServerConfig[];
  require_approval_for_sensitive: boolean;
  max_execution_timeout_ms: number;
  auto_restart_crashed: boolean;
  max_restart_attempts: number;
  disabled_plugin_ids: string[];
  granted_plugin_permissions: Record<string, PluginPermission[]>;
}

export const DEFAULT_MCP_PREFERENCES: McpPluginPreferences = {
  servers: [],
  require_approval_for_sensitive: true,
  max_execution_timeout_ms: 30_000,
  auto_restart_crashed: true,
  max_restart_attempts: 3,
  disabled_plugin_ids: [],
  granted_plugin_permissions: {},
};

export type McpConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface McpToolInfo {
  id: string;
  source_kind: string;
  source_id: string;
  source_name: string;
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  enabled: boolean;
  sensitive: boolean;
  sensitivity_reason: string | null;
  required_permissions: PluginPermission[];
}

export interface McpServerRuntimeStatus {
  config: McpServerConfig;
  state: McpConnectionState;
  has_auth_token: boolean;
  auth_token_hint: string | null;
  tool_count: number;
  restart_count: number;
  last_error: string | null;
  last_connected_ms: number | null;
}

export interface PluginToolDecl {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  sensitive?: boolean;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  category: PluginCategory;
  permissions: PluginPermission[];
  entry_command: string;
  entry_args: string[];
  tools: PluginToolDecl[];
}

export interface PluginRuntimeEntry {
  manifest: PluginManifest;
  enabled: boolean;
  granted_permissions: PluginPermission[];
  last_error: string | null;
}

export interface ToolExecutionLogEntry {
  id: string;
  tool_id: string;
  tool_name: string;
  source_id: string;
  status: string;
  duration_ms: number;
  summary: string;
  timestamp_ms: number;
}

export interface ToolApprovalPrompt {
  id: string;
  tool_id: string;
  tool_name: string;
  source_name: string;
  reason: string;
  arguments_preview: string;
  requested_at_ms: number;
}

export interface McpEcosystemSnapshot {
  servers: McpServerRuntimeStatus[];
  tools: McpToolInfo[];
  plugins: PluginRuntimeEntry[];
  pending_approvals: ToolApprovalPrompt[];
  logs: ToolExecutionLogEntry[];
  require_approval_for_sensitive: boolean;
}

export interface AuraSettings {
  schema_version: number;
  theme: ThemeMode;
  accent: AccentPreset;
  safety_policy: SafetyPolicyTier;
  window: WindowPreferences;
  shortcuts: ShortcutConfig;
  memory: MemoryPreferences;
  active_provider_id: string;
  providers: ProviderProfile[];
  model_routing: ModelRoutingConfig;
  voice: VoicePreferences;
  vision: VisionPreferences;
  automation: AutomationPreferences;
  companion: CompanionPreferences;
  agents: AgentPreferences;
  mcp: McpPluginPreferences;
  notifications: NotificationPreferences;
}

export interface ShortcutRegistrationStatus {
  id: string;
  label: string;
  accelerator: string;
  registered: boolean;
  error: string | null;
}

export interface PlatformInfo {
  os: string;
  arch: string;
  session_type: string;
  supports_dock_policy: boolean;
  supports_tray_template: boolean;
  supports_global_shortcuts: boolean;
  supports_always_on_top_orb: boolean;
  notes: string[];
}

export interface RuntimeSnapshot {
  assistant_mode: AssistantMode;
  main_visible: boolean;
  main_maximized: boolean;
  main_minimized: boolean;
  orb_visible: boolean;
  orb_always_on_top: boolean;
  autostart_enabled: boolean;
  shortcuts: ShortcutRegistrationStatus[];
  settings_path: string;
  platform: PlatformInfo;
}

export const ASSISTANT_MODE_LABELS: Record<AssistantMode, string> = {
  idle: 'Ready',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  acting: 'Acting',
  paused: 'Paused',
};

export const ASSISTANT_MODES: AssistantMode[] = [
  'idle',
  'listening',
  'thinking',
  'speaking',
  'acting',
  'paused',
];

export const DEFAULT_SETTINGS: AuraSettings = {
  schema_version: 10,
  theme: 'system',
  accent: 'aurora',
  safety_policy: 'ask_every_time',
  window: {
    orb_enabled: true,
    orb_always_on_top: true,
    main_always_on_top: false,
    orb_size: 'standard',
    orb_position_preset: 'bottom_right',
    orb_x: null,
    orb_y: null,
    close_to_tray: true,
    show_in_dock: true,
    launch_at_login: false,
    confirm_on_quit: false,
    start_minimized: false,
    sidebar_compact: false,
    reduce_motion: false,
  },
  shortcuts: {
    toggle_orb: 'Alt+Space',
    toggle_main: 'CommandOrControl+Shift+A',
    quick_voice: 'Alt+Shift+V',
    quick_screenshot: 'Alt+Shift+S',
    toggle_mic: 'Alt+Shift+M',
  },
  memory: DEFAULT_MEMORY_PREFERENCES,
  active_provider_id: 'ollama-local',
  providers: [
    {
      id: 'ollama-local',
      name: 'Ollama (Local)',
      kind: 'ollama',
      website_url: 'https://ollama.com',
      base_url: 'http://127.0.0.1:11434',
      default_model: 'qwen3:4b',
      category_models: {
        general_text: 'qwen3:4b',
        reasoning: 'deepseek-r1:7b',
        vision: 'llava:latest',
        embeddings: 'nomic-embed-text',
      },
      custom_headers: [],
      timeout_ms: 60000,
      streaming: { enabled: true, protocol: 'ndjson' },
      options: {},
      capabilities: {
        supported_categories: ['general_text', 'reasoning', 'vision', 'embeddings'],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: true,
        supports_vision_input: false,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      },
      auto_connect: true,
      enabled: true,
    },
    {
      id: 'openai',
      name: 'OpenAI',
      kind: 'openai',
      website_url: 'https://platform.openai.com',
      base_url: 'https://api.openai.com/v1',
      default_model: 'gpt-4.1',
      category_models: {
        general_text: 'gpt-4.1',
        reasoning: 'o4-mini',
        vision: 'gpt-4.1',
        realtime_audio: 'gpt-4o-realtime-preview',
        speech_to_text: 'whisper-1',
        text_to_speech: 'gpt-4o-mini-tts',
        embeddings: 'text-embedding-3-small',
      },
      custom_headers: [],
      timeout_ms: 30000,
      streaming: { enabled: true, protocol: 'sse' },
      options: {},
      capabilities: {
        supported_categories: [
          'general_text',
          'reasoning',
          'vision',
          'realtime_audio',
          'speech_to_text',
          'text_to_speech',
          'embeddings',
        ],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: true,
        supports_vision_input: true,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      },
      auto_connect: true,
      enabled: false,
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      kind: 'anthropic',
      website_url: 'https://console.anthropic.com',
      base_url: 'https://api.anthropic.com/v1',
      default_model: 'claude-sonnet-4-20250514',
      category_models: {
        general_text: 'claude-sonnet-4-20250514',
        reasoning: 'claude-sonnet-4-20250514',
        vision: 'claude-sonnet-4-20250514',
      },
      custom_headers: [],
      timeout_ms: 30000,
      streaming: { enabled: true, protocol: 'sse' },
      options: { anthropic_version: '2023-06-01' },
      capabilities: {
        supported_categories: ['general_text', 'reasoning', 'vision'],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: false,
        supports_vision_input: true,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      },
      auto_connect: true,
      enabled: false,
    },
    {
      id: 'gemini',
      name: 'Google Gemini',
      kind: 'gemini',
      website_url: 'https://aistudio.google.com',
      base_url: 'https://generativelanguage.googleapis.com/v1beta',
      default_model: 'gemini-2.5-pro',
      category_models: {
        general_text: 'gemini-2.5-pro',
        reasoning: 'gemini-2.5-pro',
        vision: 'gemini-2.5-pro',
        embeddings: 'text-embedding-004',
      },
      custom_headers: [],
      timeout_ms: 30000,
      streaming: { enabled: true, protocol: 'sse' },
      options: {},
      capabilities: {
        supported_categories: [
          'general_text',
          'reasoning',
          'vision',
          'realtime_audio',
          'embeddings',
        ],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: true,
        supports_vision_input: true,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      },
      auto_connect: true,
      enabled: false,
    },
    {
      id: 'custom-openai',
      name: 'Custom OpenAI-Compatible',
      kind: 'openai_compatible',
      website_url: null,
      base_url: 'http://127.0.0.1:8080/v1',
      default_model: 'local-model',
      category_models: {},
      custom_headers: [],
      timeout_ms: 30000,
      streaming: { enabled: true, protocol: 'sse' },
      options: {},
      capabilities: {
        supported_categories: ['general_text'],
        supports_streaming: true,
        supports_tool_calling: false,
        supports_json_mode: false,
        supports_vision_input: false,
        supports_system_prompt: true,
        supports_usage_reporting: false,
        source: 'preset',
      },
      auto_connect: true,
      enabled: false,
    },
  ],
  model_routing: {
    routes: {
      general_text: {
        provider_id: 'ollama-local',
        model: 'qwen3:4b',
        fallback_provider_id: null,
        fallback_model: null,
      },
      reasoning: {
        provider_id: 'ollama-local',
        model: 'deepseek-r1:7b',
        fallback_provider_id: null,
        fallback_model: null,
      },
      vision: {
        provider_id: 'ollama-local',
        model: 'llava:latest',
        fallback_provider_id: null,
        fallback_model: null,
      },
      embeddings: {
        provider_id: 'ollama-local',
        model: 'nomic-embed-text',
        fallback_provider_id: null,
        fallback_model: null,
      },
    },
  },
  voice: DEFAULT_VOICE_PREFERENCES,
  vision: DEFAULT_VISION_PREFERENCES,
  automation: DEFAULT_AUTOMATION_PREFERENCES,
  companion: DEFAULT_COMPANION_PREFERENCES,
  agents: DEFAULT_AGENT_PREFERENCES,
  mcp: DEFAULT_MCP_PREFERENCES,
  notifications: DEFAULT_NOTIFICATION_PREFERENCES,
};

export interface NavItemDefinition {
  id: NavSectionId;
  label: string;
  group: 'core' | 'execution' | 'system' | 'footer';
  shortcutHint?: string;
  description: string;
}

export const NAV_ITEMS: NavItemDefinition[] = [
  {
    id: 'home',
    label: 'Home',
    group: 'core',
    shortcutHint: '1',
    description: 'Overview, readiness, and desktop runtime status',
  },
  {
    id: 'assistant',
    label: 'Assistant',
    group: 'core',
    shortcutHint: '2',
    description: 'Model Hub-connected conversation workbench',
  },
  {
    id: 'voice',
    label: 'Live Voice',
    group: 'core',
    shortcutHint: '3',
    description: 'Full-duplex voice pipeline, VAD, and barge-in settings',
  },
  {
    id: 'vision',
    label: 'Vision',
    group: 'core',
    shortcutHint: '4',
    description: 'Camera feed, screen awareness, and capture permissions',
  },
  {
    id: 'computer-control',
    label: 'Computer Control',
    group: 'execution',
    shortcutHint: '5',
    description: 'Native OS accessibility actions, browser control, and kill switch',
  },
  {
    id: 'tasks',
    label: 'Tasks',
    group: 'execution',
    shortcutHint: '6',
    description: 'Active and queued desktop execution workflows',
  },
  {
    id: 'agents',
    label: 'Agents',
    group: 'execution',
    shortcutHint: '7',
    description: 'Autonomous agent profiles, permissions, and tool scopes',
  },
  {
    id: 'memory',
    label: 'Memory',
    group: 'system',
    shortcutHint: '8',
    description: 'Local SQLite memory store, retention, and privacy controls',
  },
  {
    id: 'providers',
    label: 'Model Providers',
    group: 'system',
    shortcutHint: '9',
    description: 'Universal AI provider hub, capability registry, and routing',
  },
  {
    id: 'mcp',
    label: 'MCP & Plugins',
    group: 'system',
    description: 'Model Context Protocol servers and extension manifests',
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'footer',
    shortcutHint: ',',
    description: 'Appearance, native window behavior, shortcuts, and startup',
  },
];
