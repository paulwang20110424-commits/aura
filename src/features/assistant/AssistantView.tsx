import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  BookmarkPlus,
  Check,
  Copy,
  Cpu,
  ImagePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AuraSettings,
  ChatMessage,
  ImageAttachment,
  InferenceResponse,
  ModelCategory,
  NavSectionId,
  ProviderRuntimeStatus,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import {
  createEmptySession,
  deriveSessionTitle,
  loadChatSessions,
  saveChatSessions,
  type ChatSession,
  type DisplayedTurn,
} from '@/lib/chatStore';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { MarkdownMessage } from '@/components/ui/MarkdownMessage';

interface AssistantViewProps {
  settings: AuraSettings;
  providerStatuses: ProviderRuntimeStatus[];
  isTauri: boolean;
  onNavigate: (section: NavSectionId) => void;
  onAutoConnectAll: () => Promise<void>;
  onUsageUpdated: () => void;
}

const STARTER_PROMPTS = [
  'Explain how Rust ownership prevents memory bugs simply',
  'Draft a concise, polite follow-up email after a project meeting',
  'Give me a 5-step checklist to optimize a desktop app startup time',
  'Use my phone camera',
];

function fileToAttachment(file: File): Promise<ImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      const base64 = comma >= 0 ? result.slice(comma + 1) : result;
      resolve({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mime_type: file.type || 'image/png',
        data_base64: base64,
        label: file.name || 'image',
      });
    };
    reader.readAsDataURL(file);
  });
}

export function AssistantView({
  settings,
  providerStatuses,
  isTauri,
  onNavigate,
  onAutoConnectAll,
  onUsageUpdated,
}: AssistantViewProps) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadChatSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(
    () => loadChatSessions()[0]?.id ?? createEmptySession().id,
  );
  const [category, setCategory] = useState<ModelCategory>('general_text');
  const [providerOverride, setProviderOverride] = useState<string>('');
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ImageAttachment[]>([]);
  const [streamingText, setStreamingText] = useState('');
  const [streamingReasoning, setStreamingReasoning] = useState('');
  const [sending, setSending] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [savedTurnId, setSavedTurnId] = useState<string | null>(null);

  const activeReqIdRef = useRef<string | null>(null);
  const streamingTextRef = useRef('');
  const streamingReasoningRef = useRef('');
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? createEmptySession();
  const turns = activeSession.turns;

  useEffect(() => {
    saveChatSessions(sessions);
  }, [sessions]);

  useEffect(() => {
    if (!sessions.some((s) => s.id === activeSessionId) && sessions[0]) {
      setActiveSessionId(sessions[0].id);
    }
  }, [sessions, activeSessionId]);

  useEffect(() => {
    streamingTextRef.current = streamingText;
  }, [streamingText]);

  useEffect(() => {
    streamingReasoningRef.current = streamingReasoning;
  }, [streamingReasoning]);

  useEffect(() => {
    if (typeof transcriptEndRef.current?.scrollIntoView === 'function') {
      transcriptEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, streamingText, streamingReasoning]);

  const route = settings.model_routing.routes[category];
  const resolvedProviderId =
    providerOverride || route?.provider_id || settings.active_provider_id;
  const resolvedProvider = settings.providers.find((p) => p.id === resolvedProviderId);
  const resolvedStatus = providerStatuses.find((s) => s.profile.id === resolvedProviderId);
  const isResolvedConnected = Boolean(resolvedStatus?.last_test?.ok);
  const resolvedModel = providerOverride
    ? resolvedProvider?.category_models[category] || resolvedProvider?.default_model
    : route?.model || resolvedProvider?.default_model;

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void auraIpc
      .listenInferenceDelta((chunk) => {
        if (chunk.request_id !== activeReqIdRef.current) return;
        if (chunk.delta_text) {
          setStreamingText((prev) => prev + chunk.delta_text);
        }
        if (chunk.delta_reasoning) {
          setStreamingReasoning((prev) => prev + chunk.delta_reasoning);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => {
      unlisten?.();
    };
  }, []);

  const updateSessionTurns = (
    sessionId: string,
    updater: (prev: DisplayedTurn[]) => DisplayedTurn[],
    maybeTitle?: string,
  ) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextTurns = updater(s.turns);
        return {
          ...s,
          title:
            maybeTitle && s.title === 'New Chat'
              ? deriveSessionTitle(maybeTitle)
              : s.title,
          updatedAtMs: Date.now(),
          turns: nextTurns,
        };
      }),
    );
  };

  const handleNewChat = () => {
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev].slice(0, 12));
    setActiveSessionId(fresh.id);
    setError(null);
    setAttachments([]);
    setStreamingText('');
    setStreamingReasoning('');
    textareaRef.current?.focus();
  };

  const handleClearChat = () => {
    updateSessionTurns(activeSession.id, () => []);
    setError(null);
    setStreamingText('');
    setStreamingReasoning('');
  };

  const handleDeleteChat = () => {
    if (sessions.length <= 1) {
      handleClearChat();
      return;
    }
    const remaining = sessions.filter((s) => s.id !== activeSession.id);
    setSessions(remaining);
    setActiveSessionId(remaining[0].id);
    setError(null);
  };

  const handleQuickConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      await onAutoConnectAll();
    } finally {
      setConnecting(false);
    }
  };

  const handleAttachFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (list.length === 0) return;
    try {
      const added = await Promise.all(list.slice(0, 4).map(fileToAttachment));
      setAttachments((prev) => [...prev, ...added].slice(0, 4));
      if (category === 'general_text') {
        setCategory('vision');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleStopStreaming = () => {
    if (!activeReqIdRef.current) return;
    const stoppedId = activeReqIdRef.current;
    activeReqIdRef.current = null;
    const partial = streamingTextRef.current;
    const partialReasoning = streamingReasoningRef.current;
    setStreamingText('');
    setStreamingReasoning('');
    setSending(false);
    if (partial.trim() || partialReasoning.trim()) {
      updateSessionTurns(activeSession.id, (prev) => [
        ...prev,
        {
          id: `${stoppedId}-stopped`,
          role: 'assistant',
          text: partial.trim() ? `${partial} *(stopped)*` : '*(stopped)*',
          reasoning: partialReasoning.trim() || null,
          createdAtMs: Date.now(),
        },
      ]);
    }
  };

  const submitPrompt = async (
    overrideText?: string,
    baseTurnsOverride?: DisplayedTurn[],
    overrideImages?: ImageAttachment[],
  ) => {
    const trimmed = (overrideText ?? prompt).trim();
    const activeImages = overrideImages ?? attachments;
    if ((!trimmed && activeImages.length === 0) || sending) return;

    const targetSessionId = activeSession.id;
    const effectiveText = trimmed || 'Describe the attached image(s).';

    setError(null);
    const requestId = `req-${Date.now()}`;
    activeReqIdRef.current = requestId;
    setStreamingText('');
    setStreamingReasoning('');

    const currentTurns = baseTurnsOverride ?? turns;
    const userTurn: DisplayedTurn = {
      id: `${requestId}-user`,
      role: 'user',
      text: effectiveText,
      images:
        activeImages.length > 0
          ? activeImages.map((img) => ({
              id: img.id,
              label: img.label ?? null,
              mime_type: img.mime_type,
              preview_data_url: `data:${img.mime_type};base64,${img.data_base64}`,
            }))
          : undefined,
      createdAtMs: Date.now(),
    };
    const nextTurns = [...currentTurns, userTurn];
    updateSessionTurns(targetSessionId, () => nextTurns, effectiveText);
    if (overrideText === undefined) {
      setPrompt('');
      setAttachments([]);
    }
    setSending(true);

    // Handle natural-language "Use my phone camera" intent directly without faking a camera feed.
    const lower = effectiveText.toLowerCase();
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
        updateSessionTurns(targetSessionId, (prev) => [
          ...prev,
          {
            id: `${requestId}-assistant`,
            role: 'assistant',
            text: activeDev
              ? `Switched visual input to ${activeDev.device_name} (Mobile Companion). Adaptive streaming is active while the phone app stays in the foreground.`
              : 'Switched visual input to your paired phone camera.',
            createdAtMs: Date.now(),
          },
        ]);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        updateSessionTurns(targetSessionId, (prev) => [
          ...prev,
          {
            id: `${requestId}-assistant`,
            role: 'assistant',
            text: `Unable to activate phone camera: ${msg}`,
            createdAtMs: Date.now(),
          },
        ]);
      } finally {
        activeReqIdRef.current = null;
        setSending(false);
      }
      return;
    }

    const messages: ChatMessage[] = nextTurns.map((t, idx) => ({
      role: t.role,
      content: t.text,
      images: idx === nextTurns.length - 1 && activeImages.length > 0 ? activeImages : undefined,
    }));

    const effectiveCategory: ModelCategory =
      activeImages.length > 0 && category === 'general_text' ? 'vision' : category;

    try {
      const resp: InferenceResponse = await auraIpc.runAssistantPrompt({
        request_id: requestId,
        category: effectiveCategory,
        provider_id: providerOverride || null,
        messages,
        stream: true,
      });

      if (activeReqIdRef.current !== requestId) {
        return;
      }

      updateSessionTurns(targetSessionId, (prev) => [
        ...prev,
        {
          id: `${requestId}-assistant`,
          role: 'assistant',
          text: resp.text,
          reasoning: resp.reasoning_text ?? (streamingReasoningRef.current.trim() || null),
          meta: {
            providerId: resp.provider_id,
            model: resp.model,
            latencyMs: resp.latency_ms,
            usage: resp.usage,
            usedFallback: resp.used_fallback,
          },
          createdAtMs: Date.now(),
        },
      ]);
      setStreamingText('');
      setStreamingReasoning('');
      onUsageUpdated();
    } catch (err) {
      if (activeReqIdRef.current === requestId) {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (activeReqIdRef.current === requestId) {
        activeReqIdRef.current = null;
        setSending(false);
      }
    }
  };

  const handleCopyTurn = (turn: DisplayedTurn) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(turn.text).then(() => {
        setCopiedTurnId(turn.id);
        setTimeout(() => setCopiedTurnId((cur) => (cur === turn.id ? null : cur)), 1500);
      });
    }
  };

  const handleSaveToMemory = async (turn: DisplayedTurn) => {
    try {
      await auraIpc.saveMemory({
        kind: 'conversation_summary',
        title: deriveSessionTitle(turn.text),
        content: turn.text.slice(0, 600),
        tags: ['assistant'],
        source: 'assistant_chat',
      });
      setSavedTurnId(turn.id);
      setTimeout(() => setSavedTurnId((cur) => (cur === turn.id ? null : cur)), 1800);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRegenerateLast = () => {
    if (sending || turns.length === 0) return;
    const lastUserIdx = [...turns].map((t) => t.role).lastIndexOf('user');
    if (lastUserIdx < 0) return;
    const lastUser = turns[lastUserIdx];
    const prior = turns.slice(0, lastUserIdx);
    void submitPrompt(lastUser.text, prior, []);
  };

  const lastAssistantIdx = [...turns].map((t) => t.role).lastIndexOf('assistant');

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
            <option value="vision">Vision</option>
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

      {/* Persistent session toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 px-3 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <select
            aria-label="Chat session"
            value={activeSession.id}
            onChange={(e) => {
              setActiveSessionId(e.target.value);
              setError(null);
            }}
            className="h-7 max-w-[240px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 text-[12px] text-[var(--fg-primary)] truncate"
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} ({s.turns.length})
              </option>
            ))}
          </select>
          <Button type="button" variant="ghost" size="sm" onClick={handleNewChat}>
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </Button>
        </div>
        <div className="flex items-center gap-1">
          {turns.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={handleClearChat}>
              Clear
            </Button>
          )}
          {sessions.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Delete session"
              onClick={handleDeleteChat}
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          )}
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

      <div className="aura-scroll flex-1 space-y-3 overflow-y-auto py-1 pr-1">
        {turns.length === 0 && !streamingText && !streamingReasoning && (
          <Card className="p-7 text-center space-y-4">
            <p className="text-[13.5px] text-[var(--fg-secondary)]">
              Send a prompt to chat via your configured{' '}
              <span className="font-medium text-[var(--fg-primary)]">
                {resolvedProvider?.name ?? 'AI provider'}
              </span>{' '}
              route. Conversations stay saved locally across restarts.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => {
                    setPrompt(chip);
                    textareaRef.current?.focus();
                  }}
                  className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1.5 text-[12px] text-[var(--fg-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--fg-primary)] cursor-pointer transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>
          </Card>
        )}

        {turns.map((turn, idx) => (
          <div
            key={turn.id}
            className={
              turn.role === 'user'
                ? 'ml-auto max-w-[82%] space-y-2 rounded-2xl bg-[var(--accent)] px-4 py-2.5 text-[13.5px] text-[var(--accent-fg)]'
                : 'mr-auto max-w-[92%] space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3 text-[13.5px] text-[var(--fg-primary)]'
            }
          >
            {turn.role === 'user' ? (
              <>
                {turn.images && turn.images.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {turn.images.map((img) =>
                      img.preview_data_url ? (
                        <img
                          key={img.id}
                          src={img.preview_data_url}
                          alt={img.label ?? 'attached image'}
                          className="h-20 max-w-[140px] rounded-lg object-cover border border-white/25"
                        />
                      ) : (
                        <span
                          key={img.id}
                          className="rounded-md bg-white/15 px-2 py-0.5 text-[11px]"
                        >
                          {img.label ?? img.mime_type}
                        </span>
                      ),
                    )}
                  </div>
                )}
                <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>
              </>
            ) : (
              <>
                {turn.reasoning && (
                  <details className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-2 text-[12px] text-[var(--fg-secondary)]">
                    <summary className="cursor-pointer font-medium">
                      Reasoning / Thinking
                    </summary>
                    <div className="mt-1.5 whitespace-pre-wrap leading-relaxed font-mono text-[11.5px]">
                      {turn.reasoning}
                    </div>
                  </details>
                )}

                <MarkdownMessage content={turn.text} />

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 text-[11px] text-[var(--fg-tertiary)]">
                  <div className="flex flex-wrap items-center gap-2">
                    {turn.meta && (
                      <>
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
                      </>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleCopyTurn(turn)}
                      aria-label="Copy response"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      {copiedTurnId === turn.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveToMemory(turn)}
                      aria-label="Save response to memory"
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
                    >
                      {savedTurnId === turn.id ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          Saved
                        </>
                      ) : (
                        <>
                          <BookmarkPlus className="h-3 w-3" />
                          Save
                        </>
                      )}
                    </button>
                    {idx === lastAssistantIdx && !sending && (
                      <button
                        type="button"
                        onClick={handleRegenerateLast}
                        aria-label="Regenerate response"
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Retry
                      </button>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        ))}

        {(streamingText || streamingReasoning) && (
          <div className="mr-auto max-w-[92%] space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-4 py-3 text-[13.5px] text-[var(--fg-primary)]">
            {streamingReasoning && (
              <details open className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-3 py-2 text-[12px] text-[var(--fg-secondary)]">
                <summary className="cursor-pointer font-medium">
                  Thinking…
                </summary>
                <div className="mt-1.5 whitespace-pre-wrap leading-relaxed font-mono text-[11.5px]">
                  {streamingReasoning}
                </div>
              </details>
            )}
            {streamingText && <MarkdownMessage content={streamingText} />}
          </div>
        )}
        <div ref={transcriptEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt();
        }}
        className="aura-surface space-y-2 rounded-2xl p-2.5"
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1">
            {attachments.map((img) => (
              <span
                key={img.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2 py-1 text-[11.5px] text-[var(--fg-primary)]"
              >
                <span className="max-w-[140px] truncate">{img.label ?? 'image'}</span>
                <button
                  type="button"
                  aria-label={`Remove ${img.label ?? 'image'}`}
                  onClick={() =>
                    setAttachments((prev) => prev.filter((item) => item.id !== img.id))
                  }
                  className="text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void handleAttachFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Attach image"
            title="Attach image (or paste from clipboard)"
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus className="h-4 w-4" />
          </Button>
          <label htmlFor="aura-assistant-prompt" className="sr-only">
            Prompt message
          </label>
          <textarea
            ref={textareaRef}
            id="aura-assistant-prompt"
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onPaste={(e) => {
              const items = Array.from(e.clipboardData.files).filter((f) =>
                f.type.startsWith('image/'),
              );
              if (items.length > 0) {
                e.preventDefault();
                void handleAttachFiles(items);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void submitPrompt();
              }
            }}
            placeholder="Message AURA via your configured provider route… (Enter to send, paste images supported)"
            className="flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[13.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none"
          />
          {sending ? (
            <Button
              type="button"
              variant="destructive"
              size="icon"
              aria-label="Stop generation"
              onClick={handleStopStreaming}
            >
              <Square className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button
              type="submit"
              size="icon"
              disabled={!prompt.trim() && attachments.length === 0}
              aria-label="Send prompt"
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
