import { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowUp, Cpu, RefreshCw, Sparkles } from 'lucide-react';
import type {
  AuraSettings,
  ChatMessage,
  InferenceResponse,
  ModelCategory,
  NavSectionId,
  ProviderRuntimeStatus,
  TokenUsage,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

interface AssistantViewProps {
  settings: AuraSettings;
  providerStatuses: ProviderRuntimeStatus[];
  isTauri: boolean;
  onNavigate: (section: NavSectionId) => void;
  onAutoConnectAll: () => Promise<void>;
  onUsageUpdated: () => void;
}

interface DisplayedTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  reasoning?: string | null;
  meta?: {
    providerId: string;
    model: string;
    latencyMs: number;
    usage: TokenUsage | null;
    usedFallback: boolean;
  };
}

export function AssistantView({
  settings,
  providerStatuses,
  isTauri,
  onNavigate,
  onAutoConnectAll,
  onUsageUpdated,
}: AssistantViewProps) {
  const [category, setCategory] = useState<ModelCategory>('general_text');
  const [providerOverride, setProviderOverride] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [turns, setTurns] = useState<DisplayedTurn[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [sending, setSending] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeReqIdRef = useRef<string | null>(null);

  const route = settings.model_routing.routes[category];
  const resolvedProviderId =
    providerOverride || route?.provider_id || settings.active_provider_id;
  const resolvedProvider = settings.providers.find((p) => p.id === resolvedProviderId);
  const resolvedStatus = providerStatuses.find((s) => s.profile.id === resolvedProviderId);
  const isResolvedConnected = Boolean(resolvedStatus?.last_test?.ok);
  const resolvedModel = providerOverride
    ? resolvedProvider?.category_models[category] || resolvedProvider?.default_model
    : route?.model || resolvedProvider?.default_model;

  const handleQuickConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await onAutoConnectAll();
    } finally {
      setConnecting(false);
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void auraIpc
      .listenInferenceDelta((chunk) => {
        if (chunk.request_id !== activeReqIdRef.current) return;
        if (chunk.delta_text) {
          setStreamingText((prev) => prev + chunk.delta_text);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  const submitPrompt = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || sending) return;

    setError(null);
    const requestId = `req-${Date.now()}`;
    activeReqIdRef.current = requestId;
    setStreamingText('');

    const userTurn: DisplayedTurn = {
      id: `${requestId}-user`,
      role: 'user',
      text: trimmed,
    };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    setPrompt('');
    setSending(true);

    // Handle natural-language "Use my phone camera" intent directly without faking a camera feed.
    const lower = trimmed.toLowerCase();
    const wantsPhoneCam =
      lower.includes('use my phone camera') ||
      lower.includes('switch to phone camera') ||
      lower.includes('switch to my phone camera') ||
      lower.includes('use phone camera') ||
      lower.includes('use mobile camera') ||
      lower.includes('use my mobile camera');

    if (wantsPhoneCam) {
      try {
        const snap = await auraIpc.selectPhoneCamera();
        const activeDev = snap.devices.find(
          (d) => d.device_id === snap.active_camera_device_id,
        );
        setTurns((prev) => [
          ...prev,
          {
            id: `${requestId}-assistant`,
            role: 'assistant',
            text: activeDev
              ? `Switched visual input to ${activeDev.device_name} (Mobile Companion). Adaptive streaming is active while the phone app stays in the foreground.`
              : 'Switched visual input to your paired phone camera.',
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setTurns((prev) => [
          ...prev,
          {
            id: `${requestId}-assistant`,
            role: 'assistant',
            text: `Unable to activate phone camera: ${msg}`,
          },
        ]);
      } finally {
        activeReqIdRef.current = null;
        setSending(false);
      }
      return;
    }

    const messages: ChatMessage[] = nextTurns.map((t) => ({
      role: t.role,
      content: t.text,
    }));

    try {
      const resp: InferenceResponse = await auraIpc.runAssistantPrompt({
        request_id: requestId,
        category,
        provider_id: providerOverride || null,
        messages,
        stream: true,
      });

      setTurns((prev) => [
        ...prev,
        {
          id: `${requestId}-assistant`,
          role: 'assistant',
          text: resp.text,
          reasoning: resp.reasoning_text,
          meta: {
            providerId: resp.provider_id,
            model: resp.model,
            latencyMs: resp.latency_ms,
            usage: resp.usage,
            usedFallback: resp.used_fallback,
          },
        },
      ]);
      setStreamingText('');
      onUsageUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      activeReqIdRef.current = null;
      setSending(false);
    }
  };

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
              Assistant
            </h2>
            <p className="text-[12px] text-[var(--fg-secondary)]">
              Routed via Model Hub:{' '}
              <span className="font-medium text-[var(--fg-primary)]">
                {resolvedProvider?.name ?? 'Unassigned'}
              </span>{' '}
              · <span className="font-mono">{resolvedModel ?? '—'}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Task category"
            value={category}
            onChange={(e) => setCategory(e.target.value as ModelCategory)}
            className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--fg-primary)]"
          >
            <option value="general_text">General Text</option>
            <option value="reasoning">Reasoning</option>
          </select>

          <select
            aria-label="Provider override"
            value={providerOverride}
            onChange={(e) => setProviderOverride(e.target.value)}
            className="h-8.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-[12px] text-[var(--fg-primary)]"
          >
            <option value="">Use Category Route</option>
            {settings.providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {!p.enabled ? ' [disabled]' : ''}
              </option>
            ))}
          </select>

          <Button
            variant="secondary"
            size="sm"
            onClick={() => onNavigate('providers')}
          >
            <Cpu className="h-3.5 w-3.5" />
            Model Hub
          </Button>
        </div>
      </div>

      {!isTauri && (
        <Card className="bg-[var(--bg-subtle)]/70 p-3.5 shadow-none text-[12px] text-[var(--fg-secondary)]">
          Live inference executes inside the Rust <code className="font-mono">aura-providers</code> backend so credentials never enter browser DevTools. Build and launch the Tauri desktop binary to stream real model responses.
        </Card>
      )}

      {isTauri && !isResolvedConnected && (
        <Card className="flex flex-wrap items-center justify-between gap-3 border-amber-500/30 bg-amber-500/8 p-3.5 shadow-none text-[12px] text-[var(--fg-primary)]">
          <div className="space-y-0.5">
            <div className="font-medium">
              {resolvedProvider
                ? `${resolvedProvider.name} is not connected yet`
                : 'No AI provider configured'}
            </div>
            <p className="text-[11.5px] text-[var(--fg-secondary)]">
              Add your provider website URL, API Key, and API request URL in Model Hub — AURA will connect automatically.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              disabled={connecting}
              onClick={() => void handleQuickConnect()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', connecting && 'animate-spin')} />
              {connecting ? 'Connecting…' : 'Auto-Connect'}
            </Button>
            <Button size="sm" onClick={() => onNavigate('providers')}>
              <Cpu className="h-3.5 w-3.5" />
              Configure Provider
            </Button>
          </div>
        </Card>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-[12.5px] text-rose-700 dark:text-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('providers')}
          >
            Inspect Providers
          </Button>
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto py-1">
        {turns.length === 0 && !streamingText && (
          <Card className="p-8 text-center">
            <p className="text-[13.5px] text-[var(--fg-secondary)]">
              Send a prompt to test your configured{' '}
              <span className="font-medium text-[var(--fg-primary)]">
                {resolvedProvider?.name ?? 'AI provider'}
              </span>{' '}
              route. No mock replies are generated.
            </p>
          </Card>
        )}

        {turns.map((turn) => (
          <div
            key={turn.id}
            className={
              turn.role === 'user'
                ? 'ml-auto max-w-[82%] rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-[13.5px] text-[var(--accent-fg)]'
                : 'mr-auto max-w-[90%] space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3 text-[13.5px] text-[var(--fg-primary)]'
            }
          >
            <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>
            {turn.meta && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--fg-tertiary)]">
                <Badge variant="neutral">{turn.meta.providerId}</Badge>
                <span className="font-mono">{turn.meta.model}</span>
                <span>{turn.meta.latencyMs} ms</span>
                {turn.meta.usage && (
                  <span className="tabular-nums">
                    {turn.meta.usage.total_tokens} tok
                  </span>
                )}
                {turn.meta.usedFallback && (
                  <Badge variant="warning">Fallback used</Badge>
                )}
              </div>
            )}
          </div>
        ))}

        {streamingText && (
          <div className="mr-auto max-w-[90%] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3 text-[13.5px] text-[var(--fg-primary)] whitespace-pre-wrap leading-relaxed">
            {streamingText}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt();
        }}
        className="aura-surface flex items-end gap-2.5 rounded-2xl p-2.5"
      >
        <label htmlFor="aura-assistant-prompt" className="sr-only">
          Prompt message
        </label>
        <textarea
          id="aura-assistant-prompt"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void submitPrompt();
            }
          }}
          placeholder="Message AURA via your configured provider route… (Enter to send)"
          className="flex-1 resize-none bg-transparent px-2 py-1.5 text-[13.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none"
        />
        <Button
          type="submit"
          size="icon"
          disabled={sending || !prompt.trim()}
          aria-label="Send prompt"
        >
          <ArrowUp className="h-4 w-4" />
        </Button>
      </form>
    </div>
  );
}
