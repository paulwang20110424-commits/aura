import { DEFAULT_SETTINGS, type AuraSettings } from '@/types/aura';

export const SETTINGS_BACKUP_SCHEMA = 'aura-settings-backup-v1' as const;

export const FORBIDDEN_SECRET_KEYS = new Set([
  'api_key',
  'apikey',
  'auth_token',
  'password',
  'private_key',
  'secret',
  'access_token',
  'refresh_token',
  'bearer_token',
]);

interface SettingsBackupEnvelope {
  schema: typeof SETTINGS_BACKUP_SCHEMA;
  exported_at: string;
  settings: AuraSettings;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Recursively strips any forbidden credential/secret key names so exported
 * backups never leak secrets even if a caller passes an unexpected object.
 */
function stripSecretKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(stripSecretKeys);
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      continue;
    }
    clean[key] = stripSecretKeys(val);
  }
  return clean;
}

/**
 * Recursively finds any forbidden secret key path inside an untrusted JSON payload.
 */
function findForbiddenSecretKey(value: unknown, path = '$'): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findForbiddenSecretKey(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  if (!isPlainObject(value)) {
    return null;
  }
  for (const [key, val] of Object.entries(value)) {
    const nextPath = `${path}.${key}`;
    if (FORBIDDEN_SECRET_KEYS.has(key.toLowerCase())) {
      return nextPath;
    }
    const hit = findForbiddenSecretKey(val, nextPath);
    if (hit) return hit;
  }
  return null;
}

/**
 * Serializes non-secret AURA settings into a portable versioned JSON backup.
 * API keys and tokens remain strictly inside OS Keychain / Credential Manager.
 */
export function exportSafeSettingsJson(settings: AuraSettings): string {
  const sanitized = stripSecretKeys(settings) as AuraSettings;
  const envelope: SettingsBackupEnvelope = {
    schema: SETTINGS_BACKUP_SCHEMA,
    exported_at: new Date().toISOString(),
    settings: sanitized,
  };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Validates and parses an imported settings backup JSON string, merging safely
 * over `DEFAULT_SETTINGS`. Rejects malformed JSON, wrong schema, or any payload
 * containing secret/credential field names.
 */
export function parseSafeSettingsJson(raw: string): AuraSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON file. Please select a valid AURA settings backup.');
  }

  if (!isPlainObject(parsed)) {
    throw new Error('Backup root must be a JSON object.');
  }

  const secretPath = findForbiddenSecretKey(parsed);
  if (secretPath) {
    throw new Error(
      `Import rejected for security: forbidden credential field found at ${secretPath}. API keys must be stored in OS Keychain / Credential Manager.`,
    );
  }

  if (parsed.schema !== SETTINGS_BACKUP_SCHEMA) {
    throw new Error(
      `Unsupported backup schema. Expected "${SETTINGS_BACKUP_SCHEMA}".`,
    );
  }

  const payload = parsed.settings;
  if (!isPlainObject(payload)) {
    throw new Error('Backup is missing the "settings" object.');
  }

  for (const requiredKey of ['theme', 'accent', 'window', 'shortcuts', 'providers'] as const) {
    if (!(requiredKey in payload)) {
      throw new Error(`Backup is missing required field "${requiredKey}".`);
    }
  }

  if (
    payload.theme !== 'system' &&
    payload.theme !== 'light' &&
    payload.theme !== 'dark'
  ) {
    throw new Error('Backup contains an invalid "theme" value.');
  }

  if (
    payload.accent !== 'aurora' &&
    payload.accent !== 'sapphire' &&
    payload.accent !== 'graphite' &&
    payload.accent !== 'emerald'
  ) {
    throw new Error('Backup contains an invalid "accent" value.');
  }

  if (!isPlainObject(payload.window) || !isPlainObject(payload.shortcuts)) {
    throw new Error('Backup "window" and "shortcuts" fields must be objects.');
  }

  if (!Array.isArray(payload.providers)) {
    throw new Error('Backup "providers" field must be an array.');
  }

  const merged: AuraSettings = {
    ...DEFAULT_SETTINGS,
    ...(payload as Partial<AuraSettings>),
    window: {
      ...DEFAULT_SETTINGS.window,
      ...(payload.window as Partial<AuraSettings['window']>),
    },
    shortcuts: {
      ...DEFAULT_SETTINGS.shortcuts,
      ...(payload.shortcuts as Partial<AuraSettings['shortcuts']>),
    },
    notifications: {
      ...DEFAULT_SETTINGS.notifications,
      ...(isPlainObject(payload.notifications)
        ? (payload.notifications as Partial<AuraSettings['notifications']>)
        : {}),
    },
    voice: {
      ...DEFAULT_SETTINGS.voice,
      ...(isPlainObject(payload.voice)
        ? (payload.voice as Partial<AuraSettings['voice']>)
        : {}),
    },
    vision: {
      ...DEFAULT_SETTINGS.vision,
      ...(isPlainObject(payload.vision)
        ? (payload.vision as Partial<AuraSettings['vision']>)
        : {}),
    },
    automation: {
      ...DEFAULT_SETTINGS.automation,
      ...(isPlainObject(payload.automation)
        ? (payload.automation as Partial<AuraSettings['automation']>)
        : {}),
    },
    companion: {
      ...DEFAULT_SETTINGS.companion,
      ...(isPlainObject(payload.companion)
        ? (payload.companion as Partial<AuraSettings['companion']>)
        : {}),
    },
    agents: {
      ...DEFAULT_SETTINGS.agents,
      ...(isPlainObject(payload.agents)
        ? (payload.agents as Partial<AuraSettings['agents']>)
        : {}),
    },
    memory: {
      ...DEFAULT_SETTINGS.memory,
      ...(isPlainObject(payload.memory)
        ? (payload.memory as Partial<AuraSettings['memory']>)
        : {}),
    },
    mcp: {
      ...DEFAULT_SETTINGS.mcp,
      ...(isPlainObject(payload.mcp)
        ? (payload.mcp as Partial<AuraSettings['mcp']>)
        : {}),
    },
    model_routing: {
      ...DEFAULT_SETTINGS.model_routing,
      ...(isPlainObject(payload.model_routing)
        ? (payload.model_routing as Partial<AuraSettings['model_routing']>)
        : {}),
    },
    providers: payload.providers as AuraSettings['providers'],
  };

  return merged;
}
