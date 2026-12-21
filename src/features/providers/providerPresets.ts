import type {
  ModelCategory,
  ProviderCapabilities,
  ProviderHeader,
  ProviderKind,
  ProviderProfile,
  StreamingProtocol,
} from '@/types/aura';

export const PROVIDER_KIND_META: Record<
  ProviderKind,
  {
    label: string;
    description: string;
    defaultWebsiteUrl: string | null;
    defaultBaseUrl: string;
    defaultModel: string;
    defaultProtocol: StreamingProtocol;
    requiresApiKey: boolean;
  }
> = {
  ollama: {
    label: 'Ollama (Local)',
    description: 'Local inference server running on loopback (no API key required).',
    defaultWebsiteUrl: 'https://ollama.com',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen3:4b',
    defaultProtocol: 'ndjson',
    requiresApiKey: false,
  },
  openai: {
    label: 'OpenAI',
    description: 'Official OpenAI API supporting chat, reasoning, vision, audio, and embeddings.',
    defaultWebsiteUrl: 'https://platform.openai.com',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  anthropic: {
    label: 'Anthropic',
    description: 'Anthropic Messages API with thinking stream and vision support.',
    defaultWebsiteUrl: 'https://console.anthropic.com',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  gemini: {
    label: 'Google Gemini',
    description: 'Gemini REST/SSE API authenticated strictly via x-goog-api-key header.',
    defaultWebsiteUrl: 'https://aistudio.google.com',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-pro',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  openai_compatible: {
    label: 'OpenAI-Compatible',
    description: 'OpenRouter, DeepSeek, SiliconFlow, Moonshot, vLLM, LM Studio, or custom gateways.',
    defaultWebsiteUrl: 'https://openrouter.ai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4.1',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  custom_http: {
    label: 'Custom HTTP API',
    description: 'Configurable JSON endpoint with custom auth header and response dot-path.',
    defaultWebsiteUrl: null,
    defaultBaseUrl: 'https://api.example.com/v1',
    defaultModel: 'custom-model',
    defaultProtocol: 'none',
    requiresApiKey: true,
  },
};

export interface QuickProviderPreset {
  id: string;
  label: string;
  name: string;
  kind: ProviderKind;
  website_url: string;
  base_url: string;
  default_model: string;
  streaming_protocol?: StreamingProtocol;
  capabilities?: Partial<ProviderCapabilities>;
}

export const QUICK_PROVIDER_PRESETS: QuickProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek',
    kind: 'openai_compatible',
    website_url: 'https://platform.deepseek.com',
    base_url: 'https://api.deepseek.com/v1',
    default_model: 'deepseek-chat',
    capabilities: {
      supported_categories: ['general_text', 'reasoning'],
      supports_tool_calling: true,
      supports_json_mode: true,
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    kind: 'openai_compatible',
    website_url: 'https://openrouter.ai',
    base_url: 'https://openrouter.ai/api/v1',
    default_model: 'openai/gpt-4.1',
    capabilities: {
      supported_categories: ['general_text', 'reasoning', 'vision'],
      supports_tool_calling: true,
      supports_json_mode: true,
      supports_vision_input: true,
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'siliconflow',
    label: '硅基流动',
    name: 'SiliconFlow (硅基流动)',
    kind: 'openai_compatible',
    website_url: 'https://cloud.siliconflow.cn',
    base_url: 'https://api.siliconflow.cn/v1',
    default_model: 'Qwen/Qwen2.5-72B-Instruct',
    capabilities: {
      supported_categories: ['general_text', 'reasoning'],
      supports_tool_calling: true,
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'moonshot',
    label: 'Kimi',
    name: 'Moonshot (Kimi)',
    kind: 'openai_compatible',
    website_url: 'https://platform.moonshot.cn',
    base_url: 'https://api.moonshot.cn/v1',
    default_model: 'moonshot-v1-8k',
    capabilities: {
      supported_categories: ['general_text'],
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'zhipu',
    label: '智谱 GLM',
    name: 'Zhipu GLM (智谱)',
    kind: 'openai_compatible',
    website_url: 'https://open.bigmodel.cn',
    base_url: 'https://open.bigmodel.cn/api/paas/v4',
    default_model: 'glm-4-plus',
    capabilities: {
      supported_categories: ['general_text', 'reasoning'],
      supports_tool_calling: true,
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'openai',
    label: 'OpenAI',
    name: 'OpenAI',
    kind: 'openai',
    website_url: 'https://platform.openai.com',
    base_url: 'https://api.openai.com/v1',
    default_model: 'gpt-4.1',
  },
  {
    id: 'anthropic',
    label: 'Claude',
    name: 'Anthropic',
    kind: 'anthropic',
    website_url: 'https://console.anthropic.com',
    base_url: 'https://api.anthropic.com/v1',
    default_model: 'claude-sonnet-4-20250514',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    name: 'Google Gemini',
    kind: 'gemini',
    website_url: 'https://aistudio.google.com',
    base_url: 'https://generativelanguage.googleapis.com/v1beta',
    default_model: 'gemini-2.5-pro',
  },
  {
    id: 'groq',
    label: 'Groq',
    name: 'Groq',
    kind: 'openai_compatible',
    website_url: 'https://console.groq.com',
    base_url: 'https://api.groq.com/openai/v1',
    default_model: 'llama-3.3-70b-versatile',
    capabilities: {
      supported_categories: ['general_text', 'reasoning'],
      supports_tool_calling: true,
      supports_json_mode: true,
      supports_usage_reporting: true,
      source: 'preset',
    },
  },
  {
    id: 'ollama',
    label: 'Ollama',
    name: 'Ollama (Local)',
    kind: 'ollama',
    website_url: 'https://ollama.com',
    base_url: 'http://127.0.0.1:11434',
    default_model: 'qwen3:4b',
    streaming_protocol: 'ndjson',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio',
    name: 'LM Studio (Local)',
    kind: 'openai_compatible',
    website_url: 'https://lmstudio.ai',
    base_url: 'http://127.0.0.1:1234/v1',
    default_model: 'local-model',
    capabilities: {
      supported_categories: ['general_text'],
      source: 'preset',
    },
  },
];

export function defaultCapabilitiesForKind(kind: ProviderKind): ProviderCapabilities {
  switch (kind) {
    case 'openai':
      return {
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
      };
    case 'anthropic':
      return {
        supported_categories: ['general_text', 'reasoning', 'vision'],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: false,
        supports_vision_input: true,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      };
    case 'gemini':
      return {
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
      };
    case 'ollama':
      return {
        supported_categories: ['general_text', 'reasoning', 'vision', 'embeddings'],
        supports_streaming: true,
        supports_tool_calling: true,
        supports_json_mode: true,
        supports_vision_input: false,
        supports_system_prompt: true,
        supports_usage_reporting: true,
        source: 'preset',
      };
    case 'openai_compatible':
      return {
        supported_categories: ['general_text'],
        supports_streaming: true,
        supports_tool_calling: false,
        supports_json_mode: false,
        supports_vision_input: false,
        supports_system_prompt: true,
        supports_usage_reporting: false,
        source: 'preset',
      };
    case 'custom_http':
      return {
        supported_categories: ['general_text'],
        supports_streaming: false,
        supports_tool_calling: false,
        supports_json_mode: false,
        supports_vision_input: false,
        supports_system_prompt: true,
        supports_usage_reporting: false,
        source: 'preset',
      };
  }
}

const FORBIDDEN_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'proxy-authorization',
  'authorization',
  'x-api-key',
  'x-goog-api-key',
]);

const BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.com',
  'metadata.internal',
  'instance-data',
]);

function isLoopbackHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '[::1]'
  );
}

function isPrivateIpv4(hostname: string): boolean {
  const m = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isMetadataOrBlockedIp(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_HOSTS.has(h)) return true;
  if (h.startsWith('169.254.') || h.startsWith('fe80:')) return true;
  if (h === '0.0.0.0' || h === '::') return true;
  const cgnat = h.match(/^100\.(\d{1,3})\./);
  if (cgnat && Number(cgnat[1]) >= 64 && Number(cgnat[1]) <= 127) return true;
  if (h.startsWith('::ffff:')) {
    const tail = h.slice(7);
    if (isMetadataOrBlockedIp(tail)) return true;
  }
  return false;
}

/**
 * Mirrors `aura-providers::security::validate_endpoint_url_syntax` for instant
 * client-side UX validation. Rust enforces the authoritative policy before I/O.
 */
export function validateProviderEndpointUrl(
  rawUrl: string,
  allowPrivateLan: boolean,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return 'Enter a valid HTTP or HTTPS base URL.';
  }

  if (parsed.username || parsed.password) {
    return 'Endpoint URLs must not contain embedded credentials.';
  }

  const scheme = parsed.protocol.replace(/:$/, '').toLowerCase();
  if (scheme !== 'https' && scheme !== 'http') {
    return `Disallowed scheme "${scheme}". Use HTTPS (or HTTP only for loopback/opted-in LAN).`;
  }

  if (isMetadataOrBlockedIp(parsed.hostname)) {
    return `Blocked host "${parsed.hostname}": cloud metadata and link-local addresses are denied.`;
  }

  const loopback = isLoopbackHost(parsed.hostname);
  const privateIp = isPrivateIpv4(parsed.hostname);

  if (privateIp && !allowPrivateLan) {
    return `Private LAN IP "${parsed.hostname}" is blocked unless "Allow Private LAN" is enabled.`;
  }

  if (scheme === 'http' && !loopback && !allowPrivateLan) {
    return 'Remote endpoints must use HTTPS. HTTP is only allowed for localhost or opted-in private LAN servers.';
  }

  return null;
}

export function validateCustomHeadersClient(headers: ProviderHeader[]): string | null {
  for (const h of headers) {
    const name = h.name.trim();
    if (!name && !h.value.trim()) continue;
    if (!name || /[\s:\r\n]/.test(name)) {
      return `Invalid header name "${name}".`;
    }
    if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
      return `Header "${name}" is forbidden. Store API keys in the secure API Key field instead.`;
    }
    if (/[\r\n]/.test(h.value)) {
      return `Header "${name}" contains illegal newline characters.`;
    }
  }
  return null;
}

/**
 * Validates an optional official provider website / console URL.
 * Mirrors `aura-core::providers::validate_website_url`.
 */
export function validateWebsiteUrlClient(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/[\s<>"'`\\;|&$\u0000-\u001F\u007F]/.test(trimmed)) {
    return 'Official website URL cannot contain whitespace, control characters, or shell symbols.';
  }
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('https://') && !lower.startsWith('http://')) {
    return 'Official website URL must start with https:// or http://.';
  }
  const rest = lower.startsWith('https://') ? trimmed.slice(8) : trimmed.slice(7);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd);
  if (!authority || authority.includes('@')) {
    return 'Official website URL must have a valid host and no embedded credentials.';
  }
  try {
    new URL(trimmed);
  } catch {
    return 'Enter a valid official website URL (e.g. https://platform.deepseek.com).';
  }
  return null;
}

/**
 * Normalizes a provider API request base URL by trimming whitespace and
 * trailing slashes, and stripping pasted OpenAI endpoint suffixes.
 */
export function normalizeProviderBaseUrlClient(
  rawUrl: string,
  kind: ProviderKind,
): string {
  let normalized = rawUrl.trim().replace(/\/+$/, '');
  if (kind === 'openai' || kind === 'openai_compatible') {
    const lower = normalized.toLowerCase();
    for (const suffix of ['/chat/completions', '/completions', '/models']) {
      if (lower.endsWith(suffix)) {
        normalized = normalized.slice(0, -suffix.length).replace(/\/+$/, '');
        break;
      }
    }
  }
  return normalized;
}

export function slugifyProviderId(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return base || `provider-${Date.now()}`;
}

export function createBlankProvider(kind: ProviderKind = 'openai_compatible'): ProviderProfile {
  const meta = PROVIDER_KIND_META[kind];
  return {
    id: '',
    name: '',
    kind,
    website_url: meta.defaultWebsiteUrl,
    base_url: meta.defaultBaseUrl,
    default_model: meta.defaultModel,
    category_models: {},
    custom_headers: [],
    timeout_ms: 30000,
    streaming: {
      enabled: meta.defaultProtocol !== 'none',
      protocol: meta.defaultProtocol,
    },
    options:
      kind === 'anthropic'
        ? { anthropic_version: '2023-06-01' }
        : kind === 'custom_http'
          ? {
              custom_endpoint_path: 'generate',
              health_path: 'health',
              auth_header_name: 'Authorization',
              auth_prefix: 'Bearer ',
              response_text_path: 'text',
            }
          : {},
    capabilities: defaultCapabilitiesForKind(kind),
    auto_connect: true,
    enabled: true,
  };
}

export function resolveEffectiveCategoryModel(
  profile: ProviderProfile,
  category: ModelCategory,
): string {
  const mapped = profile.category_models[category];
  return mapped && mapped.trim() ? mapped.trim() : profile.default_model;
}
