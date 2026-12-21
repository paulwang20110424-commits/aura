import { useEffect, useState } from 'react';
import {
  Camera,
  EyeOff,
  Maximize2,
  Mic,
  MicOff,
  OctagonX,
  Pin,
  PinOff,
  Play,
  Send,
  Sparkles,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  ASSISTANT_MODES,
  ASSISTANT_MODE_LABELS,
  DEFAULT_SETTINGS,
  VOICE_STATE_LABELS,
  type AssistantMode,
  type AuraSettings,
  type DesktopNotification,
  type OrbSize,
  type TaskSnapshot,
  type VisionSnapshot,
  type VoiceSnapshot,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { applyTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { AuraOrbMark } from '@/components/shell/AuraOrbMark';

const ORB_BUTTON_SIZE: Record<OrbSize, string> = {
  compact: 'h-[88px] w-[88px]',
  standard: 'h-[116px] w-[116px]',
  large: 'h-[140px] w-[140px]',
};

const ORB_MARK_SIZE: Record<OrbSize, 'md' | 'lg' | 'xl'> = {
  compact: 'md',
  standard: 'lg',
  large: 'xl',
};

export function OrbApp() {
  const [settings, setSettings] = useState<AuraSettings>(DEFAULT_SETTINGS);
  const [mode, setMode] = useState<AssistantMode>('idle');
  const [voice, setVoice] = useState<VoiceSnapshot | null>(null);
  const [vision, setVision] = useState<VisionSnapshot | null>(null);
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [notifications, setNotifications] = useState<DesktopNotification[]>([]);
  const [pinned, setPinned] = useState(true);
  const [hovered, setHovered] = useState(false);
  const [quickTaskOpen, setQuickTaskOpen] = useState(false);
  const [quickTaskText, setQuickTaskText] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!actionError) return;
    const t = setTimeout(() => setActionError(null), 4500);
    return () => clearTimeout(t);
  }, [actionError]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      auraIpc.getSettings(),
      auraIpc.getRuntimeSnapshot(),
      auraIpc.getVoiceSnapshot(),
      auraIpc.getVisionSnapshot(),
      auraIpc.getTaskSnapshot(),
      auraIpc.listNotifications(),
    ])
      .then(([s, snap, vs, vis, tk, notifs]) => {
        if (cancelled) return;
        setSettings(s);
        setMode(snap.assistant_mode);
        setPinned(snap.orb_always_on_top);
        setVoice(vs);
        setVision(vis);
        setTask(tk);
        setNotifications(notifs);
        applyTheme(s.theme, s.accent, s.window.reduce_motion);
      })
      .catch(() => {});

    let unlistenSettings: (() => void) | undefined;
    let unlistenRuntime: (() => void) | undefined;
    let unlistenVoice: (() => void) | undefined;
    let unlistenVision: (() => void) | undefined;
    let unlistenTask: (() => void) | undefined;
    let unlistenNotifs: (() => void) | undefined;

    void auraIpc.listenSettingsChanged((next) => {
      if (!cancelled) {
        setSettings(next);
        applyTheme(next.theme, next.accent, next.window.reduce_motion);
      }
    }).then((fn) => {
      unlistenSettings = fn;
    });

    void auraIpc.listenRuntimeChanged((snap) => {
      if (!cancelled) {
        setMode(snap.assistant_mode);
        setPinned(snap.orb_always_on_top);
      }
    }).then((fn) => {
      unlistenRuntime = fn;
    });

    void auraIpc.listenVoiceState((vs) => {
      if (!cancelled) setVoice(vs);
    }).then((fn) => {
      unlistenVoice = fn;
    });

    void auraIpc.listenVisionState((vis) => {
      if (!cancelled) setVision(vis);
    }).then((fn) => {
      unlistenVision = fn;
    });

    void auraIpc.listenTaskState((tk) => {
      if (!cancelled) setTask(tk);
    }).then((fn) => {
      unlistenTask = fn;
    });

    void auraIpc.listenNotificationsChanged((list) => {
      if (!cancelled) setNotifications(list);
    }).then((fn) => {
      unlistenNotifs = fn;
    });

    return () => {
      cancelled = true;
      unlistenSettings?.();
      unlistenRuntime?.();
      unlistenVoice?.();
      unlistenVision?.();
      unlistenTask?.();
      unlistenNotifs?.();
    };
  }, []);

  const micGloballyDisabled = Boolean(
    settings.voice.global_mic_disabled || voice?.mic_globally_disabled,
  );
  const micCapturing = Boolean(voice?.active && !voice.muted && !micGloballyDisabled);
  const latestNotif = settings.notifications.show_on_orb
    ? notifications.find((n) => !n.dismissed)
    : undefined;

  const cycleMode = async () => {
    const idx = ASSISTANT_MODES.indexOf(mode);
    const nextMode = ASSISTANT_MODES[(idx + 1) % ASSISTANT_MODES.length];
    setMode(nextMode);
    await auraIpc.setAssistantMode(nextMode);
  };

  const togglePin = async () => {
    const next = !pinned;
    setPinned(next);
    await auraIpc.setOrbAlwaysOnTop(next);
  };

  const handleQuickVoice = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      if (voice?.active) {
        await auraIpc.stopVoiceSession();
      } else {
        await auraIpc.startVoiceSession();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleGlobalMic = async () => {
    await auraIpc.setGlobalMicDisabled(!micGloballyDisabled);
  };

  const handleQuickScreenshot = async () => {
    if (busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      await auraIpc.quickScreenshotAnalysis('Briefly describe what is on my screen.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickTaskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const goal = quickTaskText.trim();
    if (!goal || busyAction) return;
    setBusyAction(true);
    setActionError(null);
    try {
      await auraIpc.startComputerTask(goal);
      setQuickTaskText('');
      setQuickTaskOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(false);
    }
  };

  const orbSize = settings.window.orb_size ?? 'standard';

  return (
    <div
      className="flex h-screen w-screen flex-col items-center justify-center gap-2.5 p-2"
      data-orb-size={orbSize}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
    >
      {/* Draggable luminous orb */}
      <button
        type="button"
        aria-label={`AURA orb — ${ASSISTANT_MODE_LABELS[mode]}. Click to cycle state, drag to move.`}
        onPointerDown={(e) => {
          if (e.button === 0 && e.detail === 1) {
            void auraIpc.startWindowDragging();
          }
        }}
        onDoubleClick={() => void auraIpc.showMainWindow()}
        onClick={() => void cycleMode()}
        className={cn(
          'group relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] cursor-grab active:cursor-grabbing',
          ORB_BUTTON_SIZE[orbSize],
        )}
      >
        <AuraOrbMark mode={mode} size={ORB_MARK_SIZE[orbSize]} />

        {/* Always-visible hardware microphone status indicator */}
        {micGloballyDisabled ? (
          <span
            aria-label="Microphone globally disabled"
            className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-white shadow"
          >
            <MicOff className="h-2.5 w-2.5" />
            OFF
          </span>
        ) : micCapturing ? (
          <span
            aria-label="Microphone capturing"
            className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-white shadow"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
            MIC
          </span>
        ) : null}

        {(vision?.camera_active || vision?.screen_capture_active) && (
          <span
            aria-label="Visual capture active"
            className="absolute right-1 top-1 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-white shadow"
          >
            {vision.camera_active ? 'CAM' : 'SCR'}
          </span>
        )}
        <span
          className={cn(
            'pointer-events-none absolute -bottom-1 rounded-full bg-black/75 px-2.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-md transition-opacity duration-150',
            hovered ? 'opacity-100' : 'opacity-85',
          )}
        >
          {micGloballyDisabled
            ? 'MIC OFF'
            : voice && voice.active
              ? VOICE_STATE_LABELS[voice.state]
              : ASSISTANT_MODE_LABELS[mode]}
        </span>
      </button>

      {/* Compact translucent control pill (wraps cleanly on compact orb size) */}
      <div
        className={cn(
          'flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-2xl border border-white/18 bg-neutral-950/82 px-2 py-1 text-white shadow-xl backdrop-blur-xl transition-all duration-150',
          hovered || quickTaskOpen
            ? 'opacity-100 translate-y-0'
            : 'opacity-0 translate-y-1 pointer-events-none',
        )}
      >
        <button
          type="button"
          onClick={() => void handleQuickVoice()}
          disabled={micGloballyDisabled}
          aria-label="Quick voice interaction"
          title={
            micGloballyDisabled
              ? 'Microphone globally disabled'
              : voice?.active
                ? 'Stop voice'
                : 'Quick voice'
          }
          className={cn(
            'rounded-full p-1.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed',
            voice?.active ? 'bg-emerald-500/35 text-emerald-200' : 'hover:bg-white/15',
          )}
        >
          <Mic className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void auraIpc.setVoiceMuted(!(voice?.muted ?? false))}
          aria-label={voice?.muted ? 'Unmute microphone' : 'Mute microphone'}
          aria-pressed={Boolean(voice?.muted)}
          title={voice?.muted ? 'Unmute turn audio' : 'Mute turn audio'}
          className={cn(
            'rounded-full p-1.5 cursor-pointer',
            voice?.muted ? 'bg-amber-500/35 text-amber-200' : 'hover:bg-white/15',
          )}
        >
          {voice?.muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void handleToggleGlobalMic()}
          aria-label={
            micGloballyDisabled ? 'Enable microphone globally' : 'Disable microphone globally'
          }
          aria-pressed={micGloballyDisabled}
          title={micGloballyDisabled ? 'Re-enable microphone' : 'Disable microphone globally'}
          className={cn(
            'rounded-full p-1.5 cursor-pointer',
            micGloballyDisabled ? 'bg-rose-500/40 text-rose-100' : 'hover:bg-rose-500/25',
          )}
        >
          <MicOff className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void handleQuickScreenshot()}
          aria-label="Quick screenshot analysis"
          title="Quick screenshot analysis"
          className="rounded-full p-1.5 hover:bg-sky-500/30 hover:text-sky-200 cursor-pointer"
        >
          <Camera className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setQuickTaskOpen((prev) => !prev)}
          aria-label="Quick task execution"
          aria-expanded={quickTaskOpen}
          title="Run quick task"
          className={cn(
            'rounded-full p-1.5 cursor-pointer',
            quickTaskOpen ? 'bg-[var(--accent)]/40 text-white' : 'hover:bg-white/15',
          )}
        >
          <Play className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => void auraIpc.interruptVoice()}
          aria-label="Interrupt speaking"
          title="Interrupt (barge-in)"
          className="rounded-full p-1.5 hover:bg-amber-500/30 hover:text-amber-200 cursor-pointer"
        >
          <Square className="h-3 w-3" />
        </button>
        {(task?.status === 'running' ||
          task?.status === 'paused' ||
          task?.status === 'awaiting_approval') && (
          <button
            type="button"
            onClick={() =>
              void auraIpc.triggerEmergencyStop('Emergency stop triggered from floating orb')
            }
            aria-label="Emergency Stop active task"
            title="Emergency Stop computer use"
            className="rounded-full bg-rose-500/35 p-1.5 text-rose-200 hover:bg-rose-600 hover:text-white cursor-pointer"
          >
            <OctagonX className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => void auraIpc.showMainWindow()}
          aria-label="Open AURA Studio"
          title="Open AURA Studio"
          className="rounded-full p-1.5 hover:bg-white/15 cursor-pointer"
        >
          <Maximize2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void cycleMode()}
          aria-label="Cycle orb state"
          title="Cycle orb state"
          className="rounded-full p-1.5 hover:bg-white/15 cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => void togglePin()}
          aria-label={pinned ? 'Unpin orb' : 'Pin orb above windows'}
          aria-pressed={pinned}
          title={pinned ? 'Always on top (On)' : 'Always on top (Off)'}
          className={cn(
            'rounded-full p-1.5 cursor-pointer',
            pinned ? 'bg-sky-500/30 text-sky-200' : 'hover:bg-white/15',
          )}
        >
          {pinned ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => void auraIpc.setOrbVisible(false)}
          aria-label="Hide floating orb"
          title="Hide floating orb"
          className="rounded-full p-1.5 hover:bg-rose-500/30 hover:text-rose-200 cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Inline Quick Task bar */}
      {quickTaskOpen && (
        <form
          onSubmit={handleQuickTaskSubmit}
          className="flex w-full max-w-[220px] items-center gap-1 rounded-full border border-white/20 bg-neutral-950/88 px-2.5 py-1 text-white shadow-xl backdrop-blur-xl"
        >
          <input
            type="text"
            value={quickTaskText}
            onChange={(e) => setQuickTaskText(e.target.value)}
            placeholder="Run quick task…"
            aria-label="Quick task command"
            className="min-w-0 flex-1 bg-transparent text-[11px] text-white placeholder:text-white/50 focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Submit quick task"
            className="rounded-full p-1 hover:bg-white/15 cursor-pointer"
          >
            <Send className="h-3 w-3" />
          </button>
        </form>
      )}

      {/* Action error feedback toast */}
      {actionError && (
        <div
          role="alert"
          className="flex w-full max-w-[224px] items-start gap-2 rounded-xl border border-rose-400/50 bg-rose-950/90 px-2.5 py-1.5 text-[10.5px] text-rose-100 shadow-lg backdrop-blur-xl"
        >
          <span className="min-w-0 flex-1 line-clamp-2">{actionError}</span>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setActionError(null)}
            className="shrink-0 rounded p-0.5 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Persistent task notification toast */}
      {latestNotif && (
        <div
          role="status"
          className={cn(
            'flex w-full max-w-[224px] items-start gap-2 rounded-xl border px-2.5 py-1.5 text-[10.5px] text-white shadow-lg backdrop-blur-xl',
            latestNotif.severity === 'error'
              ? 'border-rose-400/40 bg-rose-950/85'
              : latestNotif.severity === 'warning'
                ? 'border-amber-400/40 bg-amber-950/85'
                : latestNotif.severity === 'success'
                  ? 'border-emerald-400/40 bg-emerald-950/85'
                  : 'border-white/18 bg-neutral-950/85',
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="font-semibold leading-tight truncate">{latestNotif.title}</div>
            <div className="mt-0.5 line-clamp-2 text-[9.5px] text-white/80">
              {latestNotif.body}
            </div>
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => void auraIpc.dismissNotification(latestNotif.id)}
            className="shrink-0 rounded p-0.5 hover:bg-white/15 cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <span className="sr-only">{settings.accent}</span>
    </div>
  );
}
