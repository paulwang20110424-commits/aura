import { useId, useState } from 'react';
import {
  AlertCircle,
  Hand,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Square,
  Volume2,
  Waves,
} from 'lucide-react';
import {
  VOICE_STATE_LABELS,
  type AudioDeviceInfo,
  type AuraSettings,
  type ListeningMode,
  type VoicePipelineMode,
  type VoicePreferences,
  type VoiceSnapshot,
  type VoiceState,
} from '@/types/aura';
import { AuraOrbMark } from '@/components/shell/AuraOrbMark';
import { VoiceWaveform } from './VoiceWaveform';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface LiveVoiceViewProps {
  settings: AuraSettings;
  voiceSnapshot: VoiceSnapshot;
  audioDevices: AudioDeviceInfo[];
  isTauri: boolean;
  onRefreshDevices: () => void;
  onStart: () => Promise<void>;
  onStop: () => Promise<void>;
  onSetMuted: (muted: boolean) => Promise<void>;
  onInterrupt: () => Promise<void>;
  onPushToTalk: (active: boolean) => Promise<void>;
  onUpdateVoicePrefs: (voice: VoicePreferences) => Promise<void>;
  onSetGlobalMicDisabled?: (disabled: boolean) => Promise<void>;
}

const VOICE_PRESETS = ['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse'];

function mapVoiceToOrbMode(state: VoiceState) {
  switch (state) {
    case 'listening':
    case 'interrupted':
      return 'listening' as const;
    case 'processing':
    case 'reconnecting':
      return 'thinking' as const;
    case 'speaking':
      return 'speaking' as const;
    case 'error':
      return 'paused' as const;
    default:
      return 'idle' as const;
  }
}

function stateBadgeVariant(state: VoiceState) {
  if (state === 'speaking' || state === 'listening') return 'success' as const;
  if (state === 'interrupted' || state === 'reconnecting' || state === 'error') {
    return 'warning' as const;
  }
  if (state === 'processing') return 'accent' as const;
  return 'neutral' as const;
}

export function LiveVoiceView({
  settings,
  voiceSnapshot,
  audioDevices,
  isTauri,
  onRefreshDevices,
  onStart,
  onStop,
  onSetMuted,
  onInterrupt,
  onPushToTalk,
  onUpdateVoicePrefs,
  onSetGlobalMicDisabled,
}: LiveVoiceViewProps) {
  const idPrefix = useId();
  const [actionError, setActionError] = useState<string | null>(null);
  const voice = settings.voice;

  const updatePref = <K extends keyof VoicePreferences>(
    key: K,
    value: VoicePreferences[K],
  ) => {
    setActionError(null);
    void onUpdateVoicePrefs({ ...voice, [key]: value }).catch((err) => {
      setActionError(err instanceof Error ? err.message : String(err));
    });
  };

  const handleStart = async () => {
    setActionError(null);
    try {
      await onStart();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    }
  };

  const formatMs = (v: number | null) => (v === null ? '—' : `${v} ms`);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Waves className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
                Live Voice
              </h2>
              <Badge variant={stateBadgeVariant(voiceSnapshot.state)}>
                {VOICE_STATE_LABELS[voiceSnapshot.state]}
              </Badge>
              {voiceSnapshot.active && (
                <Badge variant="neutral">
                  gen #{voiceSnapshot.active_generation_id}
                </Badge>
              )}
            </div>
            <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
              Full-duplex voice assistant with adaptive VAD, echo-guarded barge-in interruption, instant output buffer flush, and dual Realtime S2S / STT→LLM→TTS pipelines.
            </p>
          </div>
        </div>
      </div>

      {!isTauri && (
        <Card className="bg-[var(--bg-subtle)]/70 p-3.5 shadow-none text-[12px] text-[var(--fg-secondary)]">
          Live <code className="font-mono">cpal</code> microphone capture, speaker output, adaptive VAD, and Realtime WebSocket streaming execute inside the compiled Tauri 2 Rust backend (<code className="font-mono">crates/aura-audio</code>). Prerecorded audio simulation is intentionally disabled.
        </Card>
      )}

      {(actionError || voiceSnapshot.last_error) && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-[12.5px] text-amber-900 dark:text-amber-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{actionError ?? voiceSnapshot.last_error}</span>
        </div>
      )}

      {(voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled) && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3.5 text-[12.5px] text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-center gap-2">
            <MicOff className="h-4 w-4 shrink-0" />
            <span>
              <strong>Microphone globally disabled.</strong> Hardware capture and background listening are blocked until you re-enable the microphone.
            </span>
          </div>
          {onSetGlobalMicDisabled && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void onSetGlobalMicDisabled(false)}
            >
              Re-enable Microphone
            </Button>
          )}
        </div>
      )}

      {/* Primary Voice Stage */}
      <Card className="p-6 space-y-5">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="relative flex items-center justify-center">
            <AuraOrbMark
              mode={mapVoiceToOrbMode(voiceSnapshot.state)}
              size="lg"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-center gap-2 text-[13px] font-medium text-[var(--fg-primary)]">
              {voiceSnapshot.state === 'listening' && (
                <>
                  <Mic className="h-4 w-4 text-emerald-500" />
                  <span>Listening for speech…</span>
                </>
              )}
              {voiceSnapshot.state === 'speaking' && (
                <>
                  <Volume2 className="h-4 w-4 text-emerald-500" />
                  <span>Speaking — speak anytime to barge in</span>
                </>
              )}
              {voiceSnapshot.state === 'interrupted' && (
                <span>Interrupted — stale audio flushed, listening…</span>
              )}
              {voiceSnapshot.state === 'processing' && (
                <span>Processing utterance…</span>
              )}
              {voiceSnapshot.state === 'reconnecting' && (
                <span>
                  Reconnecting (attempt {voiceSnapshot.reconnect_attempt})…
                </span>
              )}
              {voiceSnapshot.state === 'error' && (
                <span>Voice pipeline encountered an error</span>
              )}
              {voiceSnapshot.state === 'idle' && (
                <span className="text-[var(--fg-secondary)]">
                  Ready for real-time voice conversation
                </span>
              )}
            </div>
            <p className="text-[11.5px] font-mono text-[var(--fg-tertiary)] tabular-nums">
              input {Math.round(voiceSnapshot.input_level * 100)}% · output{' '}
              {Math.round(voiceSnapshot.output_level * 100)}% · noise floor{' '}
              {voiceSnapshot.noise_floor.toFixed(4)}
            </p>
          </div>

          <VoiceWaveform
            bars={voiceSnapshot.waveform}
            state={voiceSnapshot.state}
            muted={voiceSnapshot.muted}
          />

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {!voiceSnapshot.active ? (
              <Button
                size="lg"
                disabled={Boolean(voice.global_mic_disabled || voiceSnapshot.mic_globally_disabled)}
                onClick={() => void handleStart()}
              >
                <Mic className="h-4 w-4" />
                Start Conversation
              </Button>
            ) : (
              <Button
                variant="destructive"
                size="lg"
                onClick={() => void onStop()}
              >
                <PhoneOff className="h-4 w-4" />
                End Conversation
              </Button>
            )}

            <Button
              variant="secondary"
              aria-pressed={voiceSnapshot.muted}
              onClick={() => void onSetMuted(!voiceSnapshot.muted)}
            >
              {voiceSnapshot.muted ? (
                <MicOff className="h-4 w-4 text-rose-500" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
              {voiceSnapshot.muted ? 'Unmute' : 'Mute'}
            </Button>

            <Button
              variant="outline"
              onClick={() => void onInterrupt()}
            >
              <Square className="h-3.5 w-3.5" />
              Interrupt
            </Button>

            {voice.listening_mode === 'push_to_talk' && (
              <Button
                variant={voiceSnapshot.push_to_talk_active ? 'default' : 'secondary'}
                onPointerDown={() => void onPushToTalk(true)}
                onPointerUp={() => void onPushToTalk(false)}
                onPointerLeave={() => {
                  if (voiceSnapshot.push_to_talk_active) {
                    void onPushToTalk(false);
                  }
                }}
              >
                <Hand className="h-4 w-4" />
                {voiceSnapshot.push_to_talk_active ? 'Release to Send' : 'Hold to Talk'}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Audio Latency Telemetry */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'VAD → STT', value: formatMs(voiceSnapshot.latency.vad_to_stt_ms) },
          { label: 'STT', value: formatMs(voiceSnapshot.latency.stt_ms) },
          { label: 'LLM TTFT', value: formatMs(voiceSnapshot.latency.llm_ttft_ms) },
          { label: 'TTS First Audio', value: formatMs(voiceSnapshot.latency.tts_first_audio_ms) },
          { label: 'Barge-In Stop', value: formatMs(voiceSnapshot.latency.barge_in_stop_ms) },
        ].map((metric) => (
          <Card key={metric.label} className="p-3.5">
            <div className="text-[11px] font-medium text-[var(--fg-tertiary)]">
              {metric.label}
            </div>
            <div className="mt-1 font-mono text-[16px] font-semibold tabular-nums text-[var(--fg-primary)]">
              {metric.value}
            </div>
          </Card>
        ))}
      </div>

      {/* Configuration Grid */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5 space-y-4">
          <CardHeader className="mb-1">
            <CardTitle>Input &amp; Detection</CardTitle>
            <CardDescription>
              Microphone selection, listening trigger, VAD sensitivity, and noise handling.
            </CardDescription>
          </CardHeader>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-mic`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Microphone device
            </label>
            <div className="flex items-center gap-2">
              <select
                id={`${idPrefix}-mic`}
                value={voice.input_device_id ?? ''}
                onChange={(e) =>
                  updatePref('input_device_id', e.target.value || null)
                }
                className="h-9 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] text-[var(--fg-primary)]"
              >
                <option value="">System default microphone</option>
                {audioDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.sample_rate} Hz, {d.channels}ch)
                  </option>
                ))}
              </select>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                aria-label="Refresh microphones"
                onClick={onRefreshDevices}
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-mode`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Listening mode
            </label>
            <select
              id={`${idPrefix}-mode`}
              value={voice.listening_mode}
              onChange={(e) => {
                const mode = e.target.value as ListeningMode;
                void onUpdateVoicePrefs({
                  ...voice,
                  listening_mode: mode,
                  wake_word_enabled: mode === 'wake_word' ? true : voice.wake_word_enabled,
                });
              }}
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] text-[var(--fg-primary)]"
            >
              <option value="hands_free">Hands-free (continuous VAD)</option>
              <option value="push_to_talk">Push-to-talk</option>
              <option value="wake_word">Wake word activated</option>
            </select>
          </div>

          {(voice.listening_mode === 'wake_word' || voice.wake_word_enabled) && (
            <div className="flex flex-col gap-1">
              <label
                htmlFor={`${idPrefix}-wake`}
                className="text-[12px] font-medium text-[var(--fg-secondary)]"
              >
                Wake word phrase
              </label>
              <input
                id={`${idPrefix}-wake`}
                type="text"
                value={voice.wake_word_phrase}
                onChange={(e) => updatePref('wake_word_phrase', e.target.value)}
                placeholder="aura"
                className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--fg-primary)]"
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-vad`}
              className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              <span>VAD sensitivity</span>
              <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                {voice.vad_sensitivity.toFixed(2)}
              </span>
            </label>
            <input
              id={`${idPrefix}-vad`}
              type="range"
              min={0.1}
              max={0.95}
              step={0.05}
              value={voice.vad_sensitivity}
              onChange={(e) =>
                updatePref('vad_sensitivity', Number(e.target.value))
              }
              className="w-full accent-[var(--accent)]"
            />
          </div>

          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[12.5px] font-medium text-[var(--fg-primary)]">
                  Immediate barge-in interruption
                </div>
                <div className="text-[11.5px] text-[var(--fg-secondary)]">
                  Flush speaker buffer &amp; cancel generation when you speak.
                </div>
              </div>
              <Switch
                checked={voice.barge_in_enabled}
                onCheckedChange={(checked) => updatePref('barge_in_enabled', checked)}
                aria-label="Enable barge-in interruption"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[12.5px] font-medium text-[var(--fg-primary)]">
                  Noise handling (high-pass &amp; adaptive floor)
                </div>
                <div className="text-[11.5px] text-[var(--fg-secondary)]">
                  Rejects DC offset, fan hum, and steady background noise.
                </div>
              </div>
              <Switch
                checked={voice.noise_suppression_enabled}
                onCheckedChange={(checked) =>
                  updatePref('noise_suppression_enabled', checked)
                }
                aria-label="Enable noise handling"
              />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <CardHeader className="mb-1">
            <CardTitle>Pipeline &amp; Speech Output</CardTitle>
            <CardDescription>
              Choose Realtime Speech-to-Speech or universal STT → LLM → TTS routing.
            </CardDescription>
          </CardHeader>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-pipeline`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Voice pipeline
            </label>
            <select
              id={`${idPrefix}-pipeline`}
              value={voice.pipeline_mode}
              onChange={(e) =>
                updatePref('pipeline_mode', e.target.value as VoicePipelineMode)
              }
              className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-2.5 text-[12.5px] text-[var(--fg-primary)]"
            >
              <option value="auto">Auto (prefer Realtime S2S, fallback STT→LLM→TTS)</option>
              <option value="realtime_s2s">Native Speech-to-Speech (Realtime WS)</option>
              <option value="stt_llm_tts">STT → LLM → Streaming TTS</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor={`${idPrefix}-voice`}
              className="text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              Voice identifier
            </label>
            <div className="flex gap-2">
              <input
                id={`${idPrefix}-voice`}
                list={`${idPrefix}-voice-list`}
                type="text"
                value={voice.voice_id}
                onChange={(e) => updatePref('voice_id', e.target.value)}
                className="h-9 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12px] text-[var(--fg-primary)]"
              />
              <datalist id={`${idPrefix}-voice-list`}>
                {VOICE_PRESETS.map((v) => (
                  <option key={v} value={v} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={`${idPrefix}-speed`}
              className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]"
            >
              <span>Speaking speed</span>
              <span className="font-mono tabular-nums text-[var(--fg-primary)]">
                {voice.speaking_speed.toFixed(2)}×
              </span>
            </label>
            <input
              id={`${idPrefix}-speed`}
              type="range"
              min={0.5}
              max={2.0}
              step={0.05}
              value={voice.speaking_speed}
              onChange={(e) =>
                updatePref('speaking_speed', Number(e.target.value))
              }
              className="w-full accent-[var(--accent)]"
            />
          </div>

          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[12.5px] font-medium text-[var(--fg-primary)]">
                  Automatic reconnection
                </div>
                <div className="text-[11.5px] text-[var(--fg-secondary)]">
                  Exponential backoff up to {voice.max_reconnect_attempts} attempts on network drops.
                </div>
              </div>
              <Switch
                checked={voice.auto_reconnect}
                onCheckedChange={(checked) => updatePref('auto_reconnect', checked)}
                aria-label="Enable automatic reconnection"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[12.5px] font-medium text-[var(--fg-primary)]">
                  Require wake word in hands-free mode
                </div>
                <div className="text-[11.5px] text-[var(--fg-secondary)]">
                  Only respond when transcripts contain &ldquo;{voice.wake_word_phrase}&rdquo;.
                </div>
              </div>
              <Switch
                checked={voice.wake_word_enabled}
                onCheckedChange={(checked) => updatePref('wake_word_enabled', checked)}
                aria-label="Enable wake word"
              />
            </div>
          </div>
        </Card>
      </div>

      {/* Live Conversation Context */}
      <Card className="p-5 space-y-3">
        <CardHeader className="mb-0">
          <CardTitle>Conversation Context</CardTitle>
          <CardDescription>
            Interrupted turns are tagged explicitly so follow-up speech retains coherent context.
          </CardDescription>
        </CardHeader>

        {voiceSnapshot.transcripts.length === 0 ? (
          <p className="text-[12.5px] text-[var(--fg-tertiary)] py-2">
            No voice turns yet in this session.
          </p>
        ) : (
          <div className="space-y-2.5">
            {voiceSnapshot.transcripts.map((entry) => (
              <div
                key={entry.id}
                className={cn(
                  'rounded-xl border px-3.5 py-2.5 text-[12.5px]',
                  entry.role === 'user'
                    ? 'border-[var(--accent)]/25 bg-[var(--accent-soft)]/50'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50',
                )}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--fg-tertiary)]">
                  <span className="font-semibold uppercase tracking-[0.04em]">
                    {entry.role} · gen #{entry.generation_id}
                  </span>
                  {entry.interrupted && (
                    <Badge variant="warning">Interrupted</Badge>
                  )}
                </div>
                <p className="mt-1 text-[var(--fg-primary)] leading-relaxed">
                  {entry.text || '[no audio spoken before interruption]'}
                </p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
