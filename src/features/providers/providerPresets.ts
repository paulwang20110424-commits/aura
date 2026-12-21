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
    defaultBaseUrl: string;
    defaultModel: string;
    defaultProtocol: StreamingProtocol;
    requiresApiKey: boolean;
  }
> = {
  ollama: {
    label: 'Ollama (Local)',
    description: 'Local inference server running on loopback (no API key required).',
    defaultBaseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen3:4b',
    defaultProtocol: 'ndjson',
    requiresApiKey: false,
  },
  openai: {
    label: 'OpenAI',
    description: 'Official OpenAI API supporting chat, reasoning, vision, audio, and embeddings.',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  anthropic: {
    label: 'Anthropic',
    description: 'Anthropic Messages API with thinking stream and vision support.',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-20250514',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  gemini: {
    label: 'Google Gemini',
    description: 'Gemini REST/SSE API authenticated strictly via x-goog-api-key header.',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-pro',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  openai_compatible: {
    label: 'OpenAI-Compatible',
    description: 'OpenRouter, vLLM, LM Studio, Together, or self-hosted OpenAI-style endpoints.',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    defaultProtocol: 'sse',
    requiresApiKey: true,
  },
  custom_http: {
    label: 'Custom HTTP API',
    description: 'Configurable JSON endpoint with custom auth header and response dot-path.',
    defaultBaseUrl: 'https://api.example.com/v1',
    defaultModel: 'custom-model',
    defaultProtocol: 'none',
    requiresApiKey: true,
  },
};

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
