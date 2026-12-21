import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  Camera,
  Copy,
  Cpu,
  EyeOff,
  Mic,
  MicOff,
  Minus,
  Monitor,
  OctagonX,
  Orbit,
  Search,
  Smartphone,
  Square,
  X,
} from 'lucide-react';
import {
  ASSISTANT_MODE_LABELS,
  NAV_ITEMS,
  type AssistantMode,
  type DesktopNotification,
  type NavSectionId,
  type TaskStatus,
} from '@/types/aura';
import { cn, formatShortcutDisplay } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

interface TitleBarProps {
  activeSection: NavSectionId;
  assistantMode: AssistantMode;
  orbVisible: boolean;
  orbShortcut: string;
  micActive: boolean;
  micGloballyDisabled: boolean;
  cameraActive: boolean;
  screenCaptureActive: boolean;
  phoneCameraActive: boolean;
  taskStatus: TaskStatus;
  emergencyStopActive: boolean;
  notifications: DesktopNotification[];
  connectedProviderName: string | null;
  isMac: boolean;
  isMaximized: boolean;
  isTauri: boolean;
  onToggleOrb: () => void;
  onToggleGlobalMic: () => void;
  onStopVisionCapture: () => void;
  onStopPhoneCamera: () => void;
  onEmergencyStop: () => void;
  onHideAssistant: () => void;
  onDismissNotification: (id: string) => void;
  onClearNotifications: () => void;
  onOpenCommandPalette: () => void;
  onNavigate: (section: NavSectionId) => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onClose: () => void;
}

export function TitleBar({
  activeSection,
  assistantMode,
  orbVisible,
  orbShortcut,
  micActive,
  micGloballyDisabled,
  cameraActive,
  screenCaptureActive,
  phoneCameraActive,
  taskStatus,
  emergencyStopActive,
  notifications,
  connectedProviderName,
  isMac,
  isMaximized,
  isTauri,
  onToggleOrb,
  onToggleGlobalMic,
  onStopVisionCapture,
  onStopPhoneCamera,
  onEmergencyStop,
  onHideAssistant,
  onDismissNotification,
  onClearNotifications,
  onOpenCommandPalette,
  onNavigate,
  onMinimize,
  onToggleMaximize,
  onClose,
}: TitleBarProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notifOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNotifOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousedown', handlePointerDown);
    };
  }, [notifOpen]);
  const item = NAV_ITEMS.find((n) => n.id === activeSection);
  const taskActive =
    taskStatus === 'running' ||
    taskStatus === 'paused' ||
    taskStatus === 'awaiting_approval';
  const unreadNotifs = notifications.filter((n) => !n.dismissed);

  return (
    <header
      data-tauri-drag-region
      className="relative flex h-[48px] shrink-0 items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--bg-elevated)]/70 px-5 select-none"
      style={{ backdropFilter: 'blur(20px) saturate(150%)' }}
    >
      <div data-tauri-drag-region className="flex items-center gap-3 min-w-0">
        <h1 className="text-[14px] font-semibold tracking-[-0.015em] text-[var(--fg-primary)] truncate">
          {item?.label ?? 'AURA'}
        </h1>
        <Badge variant={assistantMode === 'paused' ? 'warning' : 'accent'}>
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              assistantMode === 'paused'
                ? 'bg-amber-500'
                : assistantMode === 'idle'
                  ? 'bg-[var(--accent)]'
                  : 'bg-emerald-500',
            )}
          />
          {ASSISTANT_MODE_LABELS[assistantMode]}
        </Badge>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {(taskActive || emergencyStopActive) && (
          <button
            type="button"
            onClick={onEmergencyStop}
            aria-label="Emergency Stop active computer use"
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-rose-500/45 bg-rose-500/15 px-2.5 text-[11.5px] font-semibold text-rose-700 dark:text-rose-200 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
          >
            <OctagonX className="h-3.5 w-3.5" />
            <span>{emergencyStopActive ? 'Stopped' : 'Emergency Stop'}</span>
          </button>
        )}

        {/* Spotlight Command Palette trigger */}
        <button
          type="button"
          onClick={onOpenCommandPalette}
          aria-label="Open command palette"
          title={`Quick commands (${isMac ? '⌘K' : 'Ctrl+K'})`}
          className="hidden sm:inline-flex h-7.5 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-2.5 text-[11.5px] font-medium text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] transition-colors cursor-pointer"
        >
          <Search className="h-3 w-3" />
          <span className="font-mono text-[10.5px] opacity-80">
            {isMac ? '⌘K' : '^K'}
          </span>
        </button>

        {/* Live AI Provider connection status pill */}
        <button
          type="button"
          onClick={() => onNavigate('providers')}
          aria-label={
            connectedProviderName
              ? `Connected to ${connectedProviderName}. Open Model Hub.`
              : 'No AI provider connected. Open Model Hub.'
          }
          title={
            connectedProviderName
              ? `Connected: ${connectedProviderName} (click to manage providers)`
              : 'Click to add or auto-connect an AI provider'
          }
          className={cn(
            'hidden sm:inline-flex h-7.5 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer',
            connectedProviderName
              ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-200 hover:bg-emerald-500/20'
              : 'border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20',
          )}
        >
          <span
            className={cn(
              'h-1.5 w-1.5 rounded-full',
              connectedProviderName ? 'bg-emerald-500' : 'bg-amber-500',
            )}
          />
          <Cpu className="h-3.5 w-3.5" />
          <span className="max-w-[130px] truncate">
            {connectedProviderName ?? 'Connect AI'}
          </span>
        </button>

        {/* Always-visible microphone indicator & global kill switch */}
        <button
          type="button"
          onClick={onToggleGlobalMic}
          aria-pressed={micGloballyDisabled}
          aria-label={
            micGloballyDisabled
              ? 'Microphone disabled globally. Click to re-enable.'
              : 'Global microphone disable switch'
          }
          title={
            micGloballyDisabled
              ? 'Microphone globally disabled — click to re-enable'
              : micActive
                ? 'Microphone is actively listening — click to disable globally'
                : 'Click to disable microphone listening globally'
          }
          className={cn(
            'inline-flex h-7.5 items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors cursor-pointer',
            micGloballyDisabled
              ? 'border-rose-500/45 bg-rose-500/15 text-rose-700 dark:text-rose-200'
              : micActive
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]',
          )}
        >
          {micGloballyDisabled ? (
            <MicOff className="h-3.5 w-3.5" />
          ) : (
            <>
              {micActive && (
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
              <Mic className="h-3.5 w-3.5" />
            </>
          )}
          <span className="hidden md:inline">
            {micGloballyDisabled ? 'Mic Disabled' : micActive ? 'Mic Live' : 'Mic Ready'}
          </span>
        </button>

        {phoneCameraActive && (
          <button
            type="button"
            onClick={onStopPhoneCamera}
            aria-label="Stop phone camera stream"
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/15 px-2.5 text-[11.5px] font-medium text-sky-700 dark:text-sky-200 hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-700 dark:hover:text-rose-200 transition-colors cursor-pointer"
          >
            <Smartphone className="h-3.5 w-3.5" />
            <span>Phone Cam · Stop</span>
          </button>
        )}

        {(cameraActive || screenCaptureActive) && (
          <button
            type="button"
            onClick={onStopVisionCapture}
            aria-label="Stop active visual capture"
            className="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[11.5px] font-medium text-emerald-700 dark:text-emerald-200 hover:bg-rose-500/20 hover:border-rose-500/40 hover:text-rose-700 dark:hover:text-rose-200 transition-colors cursor-pointer"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {cameraActive ? (
              <Camera className="h-3.5 w-3.5" />
            ) : (
              <Monitor className="h-3.5 w-3.5" />
            )}
            <span>
              {cameraActive && screenCaptureActive
                ? 'Cam + Screen · Stop'
                : cameraActive
                  ? 'Camera Live · Stop'
                  : 'Screen Live · Stop'}
            </span>
          </button>
        )}

        {/* Persistent Notifications Center */}
        <div ref={notifContainerRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label="Persistent notifications"
            aria-expanded={notifOpen}
            className="relative inline-flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] cursor-pointer"
            title="Task notifications"
          >
            <Bell className="h-3.5 w-3.5" />
            {unreadNotifs.length > 0 && (
              <span className="absolute -right-1 -top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9.5px] font-semibold text-white">
                {unreadNotifs.length}
              </span>
            )}
          </button>

          {notifOpen && (
            <div
              role="region"
              aria-label="Notifications panel"
              className="absolute right-0 top-9 z-40 w-80 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-3 shadow-2xl backdrop-blur-xl"
            >
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12px] font-semibold text-[var(--fg-primary)]">
                  Notifications ({unreadNotifs.length})
                </span>
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearNotifications}
                    className="text-[11px] text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>
              {unreadNotifs.length === 0 ? (
                <p className="py-4 text-center text-[12px] text-[var(--fg-tertiary)]">
                  No unread persistent notifications.
                </p>
              ) : (
                <div className="max-h-64 space-y-1.5 overflow-y-auto">
                  {unreadNotifs.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-start gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/70 p-2.5 text-[11.5px]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (n.action_section) {
                            onNavigate(n.action_section as NavSectionId);
                          }
                          setNotifOpen(false);
                        }}
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="font-semibold text-[var(--fg-primary)] truncate">
                          {n.title}
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--fg-secondary)]">
                          {n.body}
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Dismiss ${n.title}`}
                        onClick={() => onDismissNotification(n.id)}
                        className="rounded p-0.5 text-[var(--fg-tertiary)] hover:bg-[var(--bg-canvas)] hover:text-[var(--fg-primary)] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleOrb}
          className={cn(
            'inline-flex h-7.5 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-medium transition-all cursor-pointer',
            orbVisible
              ? 'border-transparent bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]',
          )}
          title={`Toggle floating orb (${formatShortcutDisplay(orbShortcut, isMac)})`}
        >
          <Orbit className="h-3.5 w-3.5" />
          <span>{orbVisible ? 'Orb On' : 'Orb Off'}</span>
          <span className="hidden sm:inline font-mono text-[10.5px] opacity-75">
            {formatShortcutDisplay(orbShortcut, isMac)}
          </span>
        </button>

        <button
          type="button"
          onClick={onHideAssistant}
          aria-label="Hide assistant"
          title="Hide assistant (keeps tray active)"
          className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] cursor-pointer"
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>

        {/* Native window controls rendered inside the header on Windows/Linux */}
        {!isMac && isTauri && (
          <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--border-hairline)] pl-2">
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize window"
              className="inline-flex h-7 w-8 items-center justify-center rounded-md text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onToggleMaximize}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              className="inline-flex h-7 w-8 items-center justify-center rounded-md text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              {isMaximized ? (
                <Copy className="h-3 w-3" />
              ) : (
                <Square className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close window"
              className="inline-flex h-7 w-8 items-center justify-center rounded-md text-[var(--fg-secondary)] hover:bg-rose-600 hover:text-white cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
