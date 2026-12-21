import { useEffect, useId, useRef, useState } from 'react';
import {
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Plus,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  MODEL_CATEGORIES,
  type ModelCategory,
  type ProviderHeader,
  type ProviderKind,
  type ProviderProfile,
  type StreamingProtocol,
} from '@/types/aura';
import {
  PROVIDER_KIND_META,
  QUICK_PROVIDER_PRESETS,
  type QuickProviderPreset,
  createBlankProvider,
  defaultCapabilitiesForKind,
  normalizeProviderBaseUrlClient,
  slugifyProviderId,
  validateCustomHeadersClient,
  validateProviderEndpointUrl,
  validateWebsiteUrlClient,
} from './providerPresets';
import { auraIpc } from '@/lib/ipc';
import { AuraDialog } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';

interface ProviderEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingProfile: ProviderProfile | null;
  hasStoredKey: boolean;
  storedKeyHint: string | null;
  credentialBackend: string;
  onSave: (profile: ProviderProfile, apiKey: string | null) => Promise<void>;
  onClearApiKey: (providerId: string) => Promise<void>;
}

export function ProviderEditorDialog({
  open,
  onOpenChange,
  existingProfile,
  hasStoredKey,
  storedKeyHint,
  credentialBackend,
  onSave,
  onClearApiKey,
}: ProviderEditorDialogProps) {
  const isEditing = Boolean(existingProfile);
  const idPrefix = useId();
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const [draft, setDraft] = useState<ProviderProfile>(() => createBlankProvider());
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrorTarget, setFieldErrorTarget] = useState<'name' | 'website' | 'url' | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDraft(
      existingProfile
        ? {
            ...structuredClone(existingProfile),
            website_url: existingProfile.website_url ?? '',
            auto_connect: existingProfile.auto_connect ?? true,
          }
        : createBlankProvider('openai_compatible'),
    );
    setApiKeyInput('');
    setShowKey(false);
    setError(null);
    setFieldErrorTarget(null);
  }, [open, existingProfile]);

  const allowPrivateLan = Boolean(draft.options.allow_private_lan);

  const handleApplyPreset = (preset: QuickProviderPreset) => {
    const baseCaps = defaultCapabilitiesForKind(preset.kind);
    const protocol =
      preset.streaming_protocol ?? PROVIDER_KIND_META[preset.kind].defaultProtocol;
    setDraft((prev) => ({
      ...prev,
      name: preset.name,
      kind: preset.kind,
      website_url: preset.website_url,
      base_url: preset.base_url,
      default_model: preset.default_model,
      streaming: {
        enabled: protocol !== 'none',
        protocol,
      },
      capabilities: {
        ...baseCaps,
        ...(preset.capabilities ?? {}),
      },
      auto_connect: true,
      enabled: true,
    }));
    setError(null);
    setFieldErrorTarget(null);
  };

  const handleKindChange = (kind: ProviderKind) => {
    const meta = PROVIDER_KIND_META[kind];
    setDraft((prev) => ({
      ...prev,
      kind,
      website_url: isEditing ? prev.website_url : meta.defaultWebsiteUrl ?? '',
      base_url: isEditing ? prev.base_url : meta.defaultBaseUrl,
      default_model: isEditing ? prev.default_model : meta.defaultModel,
      streaming: {
        enabled: meta.defaultProtocol !== 'none',
        protocol: meta.defaultProtocol,
      },
      capabilities: defaultCapabilitiesForKind(kind),
    }));
  };

  const toggleCategory = (cat: ModelCategory) => {
    setDraft((prev) => {
      const exists = prev.capabilities.supported_categories.includes(cat);
      const nextCats = exists
        ? prev.capabilities.supported_categories.filter((c) => c !== cat)
        : [...prev.capabilities.supported_categories, cat];
      return {
        ...prev,
        capabilities: {
          ...prev.capabilities,
          supported_categories: nextCats,
          source: 'user_configured',
        },
      };
    });
  };

  const setOption = (key: string, value: string | number | boolean | null) => {
    setDraft((prev) => {
      const nextOptions = { ...prev.options };
      if (value === '' || value === null || value === false) {
        if (key === 'allow_private_lan' && value === false) {
          delete nextOptions[key];
        } else if (value === '' || value === null) {
          delete nextOptions[key];
        } else {
          nextOptions[key] = value;
        }
      } else {
        nextOptions[key] = value;
      }
      return { ...prev, options: nextOptions };
    });
  };

  const addHeaderRow = () => {
    setDraft((prev) => ({
      ...prev,
      custom_headers: [...prev.custom_headers, { name: '', value: '' }],
    }));
  };

  const updateHeaderRow = (idx: number, patch: Partial<ProviderHeader>) => {
    setDraft((prev) => ({
      ...prev,
      custom_headers: prev.custom_headers.map((h, i) =>
        i === idx ? { ...h, ...patch } : h,
      ),
    }));
  };

  const removeHeaderRow = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      custom_headers: prev.custom_headers.filter((_, i) => i !== idx),
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setFieldErrorTarget(null);

    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      setError('Display name is required.');
      setFieldErrorTarget('name');
      nameInputRef.current?.focus();
      return;
    }

    const rawWebsite = (draft.website_url ?? '').trim();
    if (rawWebsite) {
      const siteErr = validateWebsiteUrlClient(rawWebsite);
      if (siteErr) {
        setError(siteErr);
        setFieldErrorTarget('website');
        return;
      }
    }

    const normalizedBaseUrl = normalizeProviderBaseUrlClient(draft.base_url, draft.kind);
    const urlErr = validateProviderEndpointUrl(normalizedBaseUrl, allowPrivateLan);
    if (urlErr) {
      setError(urlErr);
      setFieldErrorTarget('url');
      urlInputRef.current?.focus();
      return;
    }

    if (!draft.default_model.trim()) {
      setError('Default model identifier is required.');
      return;
    }

    if (draft.timeout_ms < 1000 || draft.timeout_ms > 300000) {
      setError('Request timeout must be between 1,000 ms and 300,000 ms.');
      return;
    }

    const cleanedHeaders = draft.custom_headers.filter(
      (h) => h.name.trim().length > 0 || h.value.trim().length > 0,
    );
    const hdrErr = validateCustomHeadersClient(cleanedHeaders);
    if (hdrErr) {
      setError(hdrErr);
      return;
    }

    const profile: ProviderProfile = {
      ...draft,
      id: existingProfile ? existingProfile.id : slugifyProviderId(trimmedName),
      name: trimmedName,
      website_url: rawWebsite || null,
      base_url: normalizedBaseUrl,
      default_model: draft.default_model.trim(),
      auto_connect: draft.auto_connect ?? true,
      custom_headers: cleanedHeaders.map((h) => ({
        name: h.name.trim(),
        value: h.value.trim(),
      })),
    };

    setSaving(true);
    try {
      await onSave(profile, apiKeyInput.trim() ? apiKeyInput.trim() : null);
      setApiKeyInput('');
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <AuraDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? `Edit ${existingProfile?.name}` : 'Add AI Provider'}
      description="Non-secret configuration saves to local settings; API keys go straight to OS secure storage."
      className="max-w-2xl"
    >
      <form
        onSubmit={handleSubmit}
        method="POST"
        className="aura-scroll max-h-[72vh] space-y-5 overflow-y-auto pr-1"
      >
        {error && (
          <div
            role="alert"
            aria-live="assertive"
            className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-[12.5px] text-rose-700 dark:text-rose-200"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!isEditing && (
          <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-3">
            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--fg-secondary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span>Quick Setup Presets — click to auto-fill website, API URL &amp; model</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROVIDER_PRESETS.map((preset) => {
                const selected = draft.name === preset.name && draft.base_url === preset.base_url;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className={
                      selected
                        ? 'rounded-lg border border-[var(--accent)]/50 bg-[var(--accent-soft)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--accent)] transition-colors cursor-pointer'
                        : 'rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)] transition-colors cursor-pointer'
                    }
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-name`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Display name <span aria-hidden="true">*</span>
            </label>
            <input
              ref={nameInputRef}
              id={`${idPrefix}-name`}
              name="name"
              type="text"
              required
              aria-invalid={fieldErrorTarget === 'name' || undefined}
              value={draft.name}
              onChange={(e) => {
                setDraft((p) => ({ ...p, name: e.target.value }));
                if (fieldErrorTarget === 'name') setError(null);
              }}
              placeholder="e.g. OpenRouter Work"
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[13px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-kind`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Provider adapter
            </label>
            <select
              id={`${idPrefix}-kind`}
              name="kind"
              value={draft.kind}
              onChange={(e) => handleKindChange(e.target.value as ProviderKind)}
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[13px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {(Object.keys(PROVIDER_KIND_META) as ProviderKind[]).map((k) => (
                <option key={k} value={k}>
                  {PROVIDER_KIND_META[k].label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Official Website URL */}
        <div className="flex flex-col gap-1">
          <label
            htmlFor={`${idPrefix}-website`}
            className="flex items-center gap-1.5 text-[12px] font-medium text-[var(--fg-secondary)]"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Official website URL</span>
          </label>
          <div className="flex items-center gap-2">
            <input
              id={`${idPrefix}-website`}
              name="website_url"
              type="url"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={fieldErrorTarget === 'website' || undefined}
              value={draft.website_url ?? ''}
              onChange={(e) => {
                setDraft((p) => ({ ...p, website_url: e.target.value }));
                if (fieldErrorTarget === 'website') setError(null);
              }}
              placeholder="https://platform.deepseek.com"
              className="h-9 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={
                !(draft.website_url ?? '').trim() ||
                Boolean(validateWebsiteUrlClient(draft.website_url ?? ''))
              }
              onClick={() => {
                const target = (draft.website_url ?? '').trim();
                if (!target) return;
                void auraIpc.openExternalUrl(target).catch((err) => {
                  setError(err instanceof Error ? err.message : String(err));
                });
              }}
              aria-label="Open official website"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open
            </Button>
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-url`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              API base URL <span aria-hidden="true">*</span>
            </label>
            <input
              ref={urlInputRef}
              id={`${idPrefix}-url`}
              name="base_url"
              type="url"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={fieldErrorTarget === 'url' || undefined}
              value={draft.base_url}
              onChange={(e) => {
                setDraft((p) => ({ ...p, base_url: e.target.value }));
                if (fieldErrorTarget === 'url') setError(null);
              }}
              placeholder="https://api.openai.com/v1"
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
            <span className="text-[11px] text-[var(--fg-tertiary)]">
              Trailing <code className="font-mono">/chat/completions</code> is normalized automatically.
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-model`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Default model identifier <span aria-hidden="true">*</span>
            </label>
            <input
              id={`${idPrefix}-model`}
              name="default_model"
              type="text"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={draft.default_model}
              onChange={(e) =>
                setDraft((p) => ({ ...p, default_model: e.target.value }))
              }
              placeholder="gpt-4.1"
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
          </div>
        </div>

        {/* Secure API key input */}
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`${idPrefix}-apikey`}
              className="text-[12px] font-medium text-[var(--fg-primary)]"
            >
              API Key ({credentialBackend})
            </label>
            {hasStoredKey && (
              <div className="flex items-center gap-2">
                <Badge variant="success">Stored {storedKeyHint ?? '••••'}</Badge>
                {existingProfile && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void onClearApiKey(existingProfile.id)}
                  >
                    Clear Key
                  </Button>
                )}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              id={`${idPrefix}-apikey`}
              name="api_key"
              type={showKey ? 'text' : 'password'}
              autoComplete="new-password"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              placeholder={
                hasStoredKey
                  ? 'Leave blank to keep stored key'
                  : PROVIDER_KIND_META[draft.kind].requiresApiKey
                    ? 'Paste API key (stored in OS Keychain)'
                    : 'Optional for local endpoints'
              }
              className="h-9 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            />
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-pressed={showKey}
              aria-label={showKey ? 'Hide API key' : 'Show API key'}
              onClick={() => setShowKey((s) => !s)}
            >
              {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Timeout & Streaming */}
        <div className="grid gap-3.5 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-timeout`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Timeout (ms)
            </label>
            <input
              id={`${idPrefix}-timeout`}
              name="timeout_ms"
              type="number"
              min={1000}
              max={300000}
              step={1000}
              value={draft.timeout_ms}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  timeout_ms: Number(e.target.value) || 30000,
                }))
              }
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)] tabular-nums"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-protocol`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Streaming protocol
            </label>
            <select
              id={`${idPrefix}-protocol`}
              name="streaming_protocol"
              value={draft.streaming.protocol}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  streaming: {
                    ...p.streaming,
                    protocol: e.target.value as StreamingProtocol,
                    enabled: e.target.value !== 'none',
                  },
                }))
              }
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[13px] text-[var(--fg-primary)]"
            >
              <option value="sse">SSE (Server-Sent Events)</option>
              <option value="ndjson">NDJSON (Ollama style)</option>
              <option value="none">Disabled (JSON only)</option>
            </select>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 px-3 pt-1">
            <span className="text-[12px] font-medium text-[var(--fg-secondary)]">
              Enable streaming
            </span>
            <Switch
              checked={draft.streaming.enabled}
              onCheckedChange={(checked) =>
                setDraft((p) => ({
                  ...p,
                  streaming: { ...p.streaming, enabled: checked },
                }))
              }
              aria-label="Enable streaming"
            />
          </div>
        </div>

        {/* Provider capability registry overrides */}
        <fieldset className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] p-3.5">
          <legend className="px-1.5 text-[12px] font-semibold text-[var(--fg-primary)]">
            Declared Model Capabilities
          </legend>
          <p className="text-[11.5px] text-[var(--fg-secondary)]">
            Generic OpenAI-compatible and custom HTTP endpoints default conservatively to General Text. Only enable categories your endpoint actually supports.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {MODEL_CATEGORIES.map((cat) => {
              const checked = draft.capabilities.supported_categories.includes(cat.id);
              return (
                <label
                  key={cat.id}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-2 text-[12px] text-[var(--fg-primary)] cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(cat.id)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  <span className="truncate">{cat.label}</span>
                </label>
              );
            })}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4 text-[11.5px]">
            {(
              [
                ['supports_tool_calling', 'Tool calling'],
                ['supports_json_mode', 'JSON mode'],
                ['supports_vision_input', 'Vision input'],
                ['supports_usage_reporting', 'Token usage'],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center gap-1.5 text-[var(--fg-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.capabilities[key]}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      capabilities: {
                        ...p.capabilities,
                        [key]: e.target.checked,
                        source: 'user_configured',
                      },
                    }))
                  }
                  className="h-3.5 w-3.5 accent-[var(--accent)]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {/* Custom HTTP Headers */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[var(--fg-primary)]">
              Custom Headers
            </span>
            <Button type="button" variant="secondary" size="sm" onClick={addHeaderRow}>
              <Plus className="h-3.5 w-3.5" />
              Add Header
            </Button>
          </div>
          {draft.custom_headers.length === 0 ? (
            <p className="text-[11.5px] text-[var(--fg-tertiary)]">
              Optional non-secret headers (e.g. HTTP-Referer, X-Title). Auth headers are blocked here for security.
            </p>
          ) : (
            <div className="space-y-2">
              {draft.custom_headers.map((header, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={header.name}
                    onChange={(e) => updateHeaderRow(idx, { name: e.target.value })}
                    placeholder="Header-Name"
                    aria-label={`Custom header name ${idx + 1}`}
                    className="h-8.5 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px] text-[var(--fg-primary)]"
                  />
                  <input
                    type="text"
                    value={header.value}
                    onChange={(e) => updateHeaderRow(idx, { value: e.target.value })}
                    placeholder="Value"
                    aria-label={`Custom header value ${idx + 1}`}
                    className="h-8.5 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px] text-[var(--fg-primary)]"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove header ${idx + 1}`}
                    onClick={() => removeHeaderRow(idx)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Provider-Specific Options */}
        <details className="rounded-xl border border-[var(--border-hairline)] p-3.5">
          <summary className="cursor-pointer text-[12px] font-semibold text-[var(--fg-primary)]">
            Provider-Specific Options &amp; Network Security
          </summary>
          <div className="mt-3 space-y-3">
            {draft.kind === 'openai' && (
              <label className="flex flex-col gap-1">
                <span className="text-[11.5px] text-[var(--fg-secondary)]">
                  OpenAI Organization ID (optional)
                </span>
                <input
                  type="text"
                  value={String(draft.options.organization ?? '')}
                  onChange={(e) => setOption('organization', e.target.value)}
                  className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                />
              </label>
            )}

            {draft.kind === 'anthropic' && (
              <label className="flex flex-col gap-1">
                <span className="text-[11.5px] text-[var(--fg-secondary)]">
                  anthropic-version header
                </span>
                <input
                  type="text"
                  value={String(draft.options.anthropic_version ?? '2023-06-01')}
                  onChange={(e) => setOption('anthropic_version', e.target.value)}
                  className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                />
              </label>
            )}

            {draft.kind === 'custom_http' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-[var(--fg-secondary)]">
                    Completion path
                  </span>
                  <input
                    type="text"
                    value={String(draft.options.custom_endpoint_path ?? 'generate')}
                    onChange={(e) => setOption('custom_endpoint_path', e.target.value)}
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-[var(--fg-secondary)]">
                    Health probe path
                  </span>
                  <input
                    type="text"
                    value={String(draft.options.health_path ?? 'health')}
                    onChange={(e) => setOption('health_path', e.target.value)}
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-[var(--fg-secondary)]">
                    Auth header name
                  </span>
                  <input
                    type="text"
                    value={String(draft.options.auth_header_name ?? 'Authorization')}
                    onChange={(e) => setOption('auth_header_name', e.target.value)}
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[11.5px] text-[var(--fg-secondary)]">
                    Response text JSON dot-path
                  </span>
                  <input
                    type="text"
                    value={String(draft.options.response_text_path ?? 'text')}
                    onChange={(e) => setOption('response_text_path', e.target.value)}
                    placeholder="choices.0.message.content"
                    className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 font-mono text-[12px]"
                  />
                </label>
              </div>
            )}

            <div className="flex items-start justify-between gap-4 rounded-lg border border-amber-500/25 bg-amber-500/8 p-3">
              <div>
                <div className="text-[12px] font-medium text-[var(--fg-primary)]">
                  Allow Private LAN HTTP (SSRF Opt-In)
                </div>
                <p className="mt-0.5 text-[11.5px] text-[var(--fg-secondary)]">
                  Enable only for trusted RFC1918 local model servers (e.g. 192.168.x.x). Cloud metadata IPs (169.254.169.254) stay permanently blocked.
                </p>
              </div>
              <Switch
                checked={allowPrivateLan}
                onCheckedChange={(checked) => setOption('allow_private_lan', checked)}
                aria-label="Allow Private LAN"
              />
            </div>
          </div>
        </details>

        {/* Auto-connect preference */}
        <div className="flex items-center justify-between gap-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/45 px-3.5 py-2.5">
          <div>
            <div className="text-[12px] font-medium text-[var(--fg-primary)]">
              Auto-Connect on save &amp; startup
            </div>
            <p className="text-[11px] text-[var(--fg-secondary)]">
              Automatically probes this API endpoint, discovers models, and activates routing if no other provider is connected.
            </p>
          </div>
          <Switch
            checked={draft.auto_connect ?? true}
            onCheckedChange={(checked) =>
              setDraft((p) => ({ ...p, auto_connect: checked }))
            }
            aria-label="Auto-connect provider"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--fg-tertiary)]">
            <RefreshCw className="h-3 w-3" />
            {(draft.auto_connect ?? true)
              ? 'Auto-connects immediately on save'
              : 'Manual connection test only'}
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving & Connecting…' : isEditing ? 'Save Provider' : 'Add Provider'}
            </Button>
          </div>
        </div>
      </form>
    </AuraDialog>
  );
}
