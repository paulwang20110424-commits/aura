import { useEffect, useState } from 'react';
import {
  Bell,
  Download,
  EyeOff,
  Keyboard,
  MicOff,
  Minus,
  Monitor,
  Moon,
  Orbit,
  RotateCcw,
  Shield,
  Sun,
  Power,
  Upload,
} from 'lucide-react';
import type {
  AccentPreset,
  AuraSettings,
  CompanionPreferences,
  CompanionSnapshot,
  OrbPositionPreset,
  OrbSize,
  RuntimeSnapshot,
  SafetyPolicyTier,
  ShortcutConfig,
  ThemeMode,
} from '@/types/aura';
import { MobileCompanionPanel } from './MobileCompanionPanel';
import { exportSafeSettingsJson, parseSafeSettingsJson } from '@/lib/settingsBackup';
import { cn, formatShortcutDisplay } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface SettingsViewProps {
  settings: AuraSettings;
  snapshot: RuntimeSnapshot;
  companionSnapshot: CompanionSnapshot;
  isMac: boolean;
  isTauri: boolean;
  onUpdateSettings: (next: AuraSettings) => void;
  onResetSettings: () => void;
  onUpdateShortcuts: (config: ShortcutConfig) => Promise<void>;
  onSetLaunchAtLogin: (enabled: boolean) => Promise<void>;
  onSetGlobalMicDisabled: (disabled: boolean) => Promise<void>;
  onSetOrbLayout: (
    size: OrbSize,
    preset: OrbPositionPreset,
    x?: number | null,
    y?: number | null,
  ) => Promise<void>;
  onSetMainAlwaysOnTop: (pinned: boolean) => Promise<void>;
  onHideAssistant: () => Promise<void>;
  onMinimizeWindow: () => void;
  onRequestQuit: () => void;
  onStartCompanionGateway: () => Promise<void>;
  onStopCompanionGateway: () => Promise<void>;
  onCreatePairingOffer: () => Promise<void>;
  onDisconnectCompanionDevice: (deviceId: string) => Promise<void>;
  onRevokeCompanionDevice: (deviceId: string) => Promise<void>;
  onSelectPhoneCamera: (deviceId?: string | null) => Promise<void>;
  onStopPhoneCamera: () => Promise<void>;
  onUpdateCompanionPrefs: (prefs: CompanionPreferences) => Promise<void>;
}

const ACCENT_OPTIONS: Array<{ id: AccentPreset; label: string; swatch: string }> = [
  { id: 'aurora', label: 'Aurora', swatch: 'from-[#4da3ff] via-[#8a63ff] to-[#4ce3e0]' },
  { id: 'sapphire', label: 'Sapphire', swatch: 'from-[#0ea5e9] to-[#2563eb]' },
  { id: 'graphite', label: 'Graphite', swatch: 'from-[#9ca3af] to-[#4b5563]' },
  { id: 'emerald', label: 'Emerald', swatch: 'from-[#10b981] to-[#06b6d4]' },
];

const SAFETY_TIERS: Array<{ id: SafetyPolicyTier; label: string; detail: string }> = [
  {
    id: 'ask_every_time',
    label: 'Ask Every Time',
    detail: 'Confirm every desktop action, file write, or shell command.',
  },
  {
    id: 'session_scoped',
    label: 'Session Scoped',
    detail: 'Allow approved read/write actions for the duration of a single task.',
  },
  {
    id: 'read_only',
    label: 'Read Only',
    detail: 'Block synthetic input, file mutations, and command execution.',
  },
];

export function SettingsView({
  settings,
  snapshot,
  companionSnapshot,
  isMac,
  isTauri,
  onUpdateSettings,
  onResetSettings,
  onUpdateShortcuts,
  onSetLaunchAtLogin,
  onSetGlobalMicDisabled,
  onSetOrbLayout,
  onSetMainAlwaysOnTop,
  onHideAssistant,
  onMinimizeWindow,
  onRequestQuit,
  onStartCompanionGateway,
  onStopCompanionGateway,
  onCreatePairingOffer,
  onDisconnectCompanionDevice,
  onRevokeCompanionDevice,
  onSelectPhoneCamera,
  onStopPhoneCamera,
  onUpdateCompanionPrefs,
}: SettingsViewProps) {
  const [orbShortcut, setOrbShortcut] = useState(settings.shortcuts.toggle_orb);
  const [mainShortcut, setMainShortcut] = useState(settings.shortcuts.toggle_main);
  const [quickVoiceShortcut, setQuickVoiceShortcut] = useState(
    settings.shortcuts.quick_voice ?? 'Alt+Shift+V',
  );
  const [quickShotShortcut, setQuickShotShortcut] = useState(
    settings.shortcuts.quick_screenshot ?? 'Alt+Shift+S',
  );
  const [toggleMicShortcut, setToggleMicShortcut] = useState(
    settings.shortcuts.toggle_mic ?? 'Alt+Shift+M',
  );
  const [shortcutFeedback, setShortcutFeedback] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);
  const [savingShortcuts, setSavingShortcuts] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    kind: 'ok' | 'error';
    message: string;
  } | null>(null);

  const handleExportSettings = () => {
    try {
      const json = exportSafeSettingsJson(settings);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aura-settings-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupFeedback({
        kind: 'ok',
        message: 'Exported non-secret settings to aura-settings-backup.json.',
      });
    } catch (err) {
      setBackupFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleImportSettingsFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseSafeSettingsJson(String(reader.result ?? ''));
        onUpdateSettings(parsed);
        setBackupFeedback({
          kind: 'ok',
          message: `Imported settings from ${file.name}. Re-enter API keys in Model Hub if needed.`,
        });
      } catch (err) {
        setBackupFeedback({
          kind: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    };
    reader.onerror = () => {
      setBackupFeedback({ kind: 'error', message: 'Failed to read selected file.' });
    };
    reader.readAsText(file);
  };

  useEffect(() => {
    setOrbShortcut(settings.shortcuts.toggle_orb);
    setMainShortcut(settings.shortcuts.toggle_main);
    setQuickVoiceShortcut(settings.shortcuts.quick_voice ?? 'Alt+Shift+V');
    setQuickShotShortcut(settings.shortcuts.quick_screenshot ?? 'Alt+Shift+S');
    setToggleMicShortcut(settings.shortcuts.toggle_mic ?? 'Alt+Shift+M');
  }, [
    settings.shortcuts.toggle_orb,
    settings.shortcuts.toggle_main,
    settings.shortcuts.quick_voice,
    settings.shortcuts.quick_screenshot,
    settings.shortcuts.toggle_mic,
  ]);

  const setWindowPref = <K extends keyof AuraSettings['window']>(
    key: K,
    value: AuraSettings['window'][K],
  ) => {
    onUpdateSettings({
      ...settings,
      window: { ...settings.window, [key]: value },
    });
  };

  const handleSaveShortcuts = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingShortcuts(true);
    setShortcutFeedback(null);
    try {
      await onUpdateShortcuts({
        toggle_orb: orbShortcut.trim(),
        toggle_main: mainShortcut.trim(),
        quick_voice: quickVoiceShortcut.trim(),
        quick_screenshot: quickShotShortcut.trim(),
        toggle_mic: toggleMicShortcut.trim(),
      });
      setShortcutFeedback({
        kind: 'ok',
        message: 'Shortcuts validated and saved.',
      });
    } catch (err) {
      setShortcutFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingShortcuts(false);
    }
  };

  const themeOptions: Array<{
    id: ThemeMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'system', label: 'System', icon: Monitor },
    { id: 'light', label: 'Light', icon: Sun },
    { id: 'dark', label: 'Dark', icon: Moon },
  ];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
            Settings
          </h2>
          <p className="mt-1 text-[13px] text-[var(--fg-secondary)]">
            Native desktop behavior, appearance, global shortcuts, and safety defaults.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onResetSettings}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Defaults
          </Button>
          <Button variant="ghost" size="sm" onClick={onRequestQuit}>
            <Power className="h-3.5 w-3.5" />
            Quit AURA
          </Button>
        </div>
      </div>

      <Tabs defaultValue="appearance">
        <TabsList>
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="window">Window &amp; Startup</TabsTrigger>
          <TabsTrigger value="shortcuts">Shortcuts</TabsTrigger>
          <TabsTrigger value="safety">Safety</TabsTrigger>
          <TabsTrigger value="companion">Mobile Companion</TabsTrigger>
        </TabsList>

        <TabsContent value="appearance" className="space-y-4">
          <Card className="p-5 space-y-5">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                Theme
              </h3>
              <p className="mt-0.5 text-[12.5px] text-[var(--fg-secondary)]">
                Automatically follows your operating system preference or locks to light or dark mode.
              </p>
              <div className="mt-3 grid grid-cols-3 gap-2.5 max-w-md">
                {themeOptions.map((opt) => {
                  const Icon = opt.icon;
                  const active = settings.theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateSettings({ ...settings, theme: opt.id })}
                      className={cn(
                        'flex flex-col items-center gap-2 rounded-xl border p-3 text-[12.5px] font-medium transition-all cursor-pointer',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]',
                      )}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator />

            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--fg-primary)]">
                Accent &amp; Orb Palette
              </h3>
              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {ACCENT_OPTIONS.map((preset) => {
                  const active = settings.accent === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        onUpdateSettings({ ...settings, accent: preset.id })
                      }
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-[12.5px] font-medium transition-all cursor-pointer',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)]',
                      )}
                    >
                      <span
                        className={cn(
                          'h-4 w-4 rounded-full bg-gradient-to-br shrink-0',
                          preset.swatch,
                        )}
                      />
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Separator />

            <SettingToggleRow
              label="Reduce motion"
              description="Disables continuous orb breathing and view transition animations."
              checked={settings.window.reduce_motion}
              onCheckedChange={(checked) => setWindowPref('reduce_motion', checked)}
            />
          </Card>
        </TabsContent>

        <TabsContent value="window" className="space-y-4">
          <Card className="divide-y divide-[var(--border-hairline)] p-0 overflow-hidden">
            <div className="p-5">
              <SettingToggleRow
                label="Show floating assistant orb"
                description="Displays the compact translucent companion orb independently of the Studio window."
                checked={settings.window.orb_enabled}
                onCheckedChange={(checked) => setWindowPref('orb_enabled', checked)}
                icon={Orbit}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Keep floating orb above other windows"
                description="Pins the orb window on the always-on-top layer across desktop workspaces."
                checked={settings.window.orb_always_on_top}
                onCheckedChange={(checked) => setWindowPref('orb_always_on_top', checked)}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Keep running in menu bar / system tray"
                description="Closing the main window hides it instead of quitting so global hotkeys stay active."
                checked={settings.window.close_to_tray}
                onCheckedChange={(checked) => setWindowPref('close_to_tray', checked)}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label={isMac ? 'Show in macOS Dock' : 'Show in taskbar'}
                description={
                  isMac
                    ? 'When disabled, AURA runs as a menu bar accessory app.'
                    : 'Controls whether the Studio window appears in the system taskbar.'
                }
                checked={settings.window.show_in_dock}
                onCheckedChange={(checked) => setWindowPref('show_in_dock', checked)}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Launch at login"
                description="Automatically start AURA when you sign in to your computer."
                checked={settings.window.launch_at_login}
                onCheckedChange={(checked) => {
                  void onSetLaunchAtLogin(checked);
                }}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Start minimized to tray"
                description="Launches silently in the background with only the menu bar icon and orb."
                checked={settings.window.start_minimized}
                onCheckedChange={(checked) => setWindowPref('start_minimized', checked)}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Confirm before quitting"
                description="Prompts a confirmation dialog when quitting AURA from inside Studio."
                checked={settings.window.confirm_on_quit}
                onCheckedChange={(checked) => setWindowPref('confirm_on_quit', checked)}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Keep Studio window above other windows"
                description="Pins the main AURA Studio window above other applications when enabled."
                checked={Boolean(settings.window.main_always_on_top)}
                onCheckedChange={(checked) => {
                  void onSetMainAlwaysOnTop(checked);
                }}
              />
            </div>
            <div className="p-5 space-y-3">
              <div>
                <h3 className="text-[13.5px] font-medium text-[var(--fg-primary)]">
                  Floating Orb Size
                </h3>
                <p className="mt-0.5 text-[12.5px] text-[var(--fg-secondary)]">
                  Adjusts the floating assistant orb footprint on screen.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-2 max-w-sm">
                {(
                  [
                    { id: 'compact', label: 'Compact' },
                    { id: 'standard', label: 'Standard' },
                    { id: 'large', label: 'Large' },
                  ] as Array<{ id: OrbSize; label: string }>
                ).map((opt) => {
                  const active = (settings.window.orb_size ?? 'standard') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        void onSetOrbLayout(
                          opt.id,
                          settings.window.orb_position_preset ?? 'bottom_right',
                          settings.window.orb_x ?? null,
                          settings.window.orb_y ?? null,
                        )
                      }
                      className={cn(
                        'rounded-xl border px-3 py-2 text-[12.5px] font-medium transition-all cursor-pointer',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[13.5px] font-medium text-[var(--fg-primary)]">
                    Floating Orb Position
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-[var(--fg-secondary)]">
                    Choose a default screen corner or drag the orb freely to save custom coordinates.
                  </p>
                </div>
                {settings.window.orb_position_preset === 'custom' && (
                  <Badge variant="neutral">
                    Custom ({settings.window.orb_x ?? 0}, {settings.window.orb_y ?? 0})
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(
                  [
                    { id: 'bottom_right', label: 'Bottom Right' },
                    { id: 'bottom_left', label: 'Bottom Left' },
                    { id: 'top_right', label: 'Top Right' },
                    { id: 'top_left', label: 'Top Left' },
                  ] as Array<{ id: OrbPositionPreset; label: string }>
                ).map((preset) => {
                  const active = (settings.window.orb_position_preset ?? 'bottom_right') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        void onSetOrbLayout(settings.window.orb_size ?? 'standard', preset.id, null, null)
                      }
                      className={cn(
                        'rounded-xl border px-3 py-2 text-[12px] font-medium transition-all cursor-pointer',
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]',
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="p-5 flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => void onHideAssistant()}>
                <EyeOff className="h-3.5 w-3.5" />
                Hide Assistant Now
              </Button>
              <Button variant="outline" size="sm" onClick={onMinimizeWindow}>
                <Minus className="h-3.5 w-3.5" />
                Minimize Window
              </Button>
            </div>
          </Card>

          <Card className="divide-y divide-[var(--border-hairline)] p-0 overflow-hidden">
            <div className="p-5 bg-rose-500/5">
              <SettingToggleRow
                label="Disable microphone globally"
                description="Hardware kill switch: stops active voice capture immediately and refuses listening until re-enabled."
                checked={Boolean(settings.voice.global_mic_disabled)}
                onCheckedChange={(checked) => {
                  void onSetGlobalMicDisabled(checked);
                }}
                icon={MicOff}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Background voice availability"
                description="Allows low-power standby voice listening while working in other apps (automatically blocked when mic is disabled)."
                checked={Boolean(settings.voice.background_voice_enabled)}
                onCheckedChange={(checked) =>
                  onUpdateSettings({
                    ...settings,
                    voice: { ...settings.voice, background_voice_enabled: checked },
                  })
                }
              />
            </div>
            <div className="p-5 space-y-3">
              <SettingToggleRow
                label="Optional wake-word detection"
                description="Only activate full voice processing after hearing the configured wake phrase."
                checked={settings.voice.wake_word_enabled}
                onCheckedChange={(checked) =>
                  onUpdateSettings({
                    ...settings,
                    voice: { ...settings.voice, wake_word_enabled: checked },
                  })
                }
              />
              {settings.voice.wake_word_enabled && (
                <label className="block max-w-xs space-y-1">
                  <span className="text-[11.5px] font-medium text-[var(--fg-secondary)]">
                    Wake word phrase
                  </span>
                  <input
                    type="text"
                    value={settings.voice.wake_word_phrase}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...settings,
                        voice: { ...settings.voice, wake_word_phrase: e.target.value },
                      })
                    }
                    className="h-8.5 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 text-[12.5px] text-[var(--fg-primary)]"
                    placeholder="aura"
                  />
                </label>
              )}
            </div>
          </Card>

          <Card className="divide-y divide-[var(--border-hairline)] p-0 overflow-hidden">
            <div className="p-5">
              <SettingToggleRow
                label="Persistent task notifications"
                description="Shows task completion, failure, and approval alerts in the notification center."
                checked={Boolean(settings.notifications?.enabled ?? true)}
                onCheckedChange={(checked) =>
                  onUpdateSettings({
                    ...settings,
                    notifications: { ...settings.notifications, enabled: checked },
                  })
                }
                icon={Bell}
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Persist until dismissed"
                description="Keep important notifications visible until you explicitly dismiss them."
                checked={Boolean(settings.notifications?.persist_until_dismissed ?? true)}
                onCheckedChange={(checked) =>
                  onUpdateSettings({
                    ...settings,
                    notifications: {
                      ...settings.notifications,
                      persist_until_dismissed: checked,
                    },
                  })
                }
              />
            </div>
            <div className="p-5">
              <SettingToggleRow
                label="Show task notifications on floating orb"
                description="Displays compact persistent notification toasts alongside the floating orb."
                checked={Boolean(settings.notifications?.show_on_orb ?? true)}
                onCheckedChange={(checked) =>
                  onUpdateSettings({
                    ...settings,
                    notifications: { ...settings.notifications, show_on_orb: checked },
                  })
                }
              />
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="shortcuts" className="space-y-4">
          <Card className="p-5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Keyboard className="h-4 w-4 text-[var(--accent)]" />
                Global Keyboard Shortcuts
              </CardTitle>
              <CardDescription>
                Use modifiers such as <code className="font-mono">CommandOrControl</code>,{' '}
                <code className="font-mono">Alt</code>, <code className="font-mono">Shift</code>, or{' '}
                <code className="font-mono">Control</code> joined by <code className="font-mono">+</code>.
              </CardDescription>
            </CardHeader>

            <form onSubmit={handleSaveShortcuts} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                    <span>Toggle Floating Orb</span>
                    <span className="aura-kbd">
                      {formatShortcutDisplay(orbShortcut, isMac)}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={orbShortcut}
                    onChange={(e) => setOrbShortcut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12.5px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    placeholder="Alt+Space"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                    <span>Toggle AURA Studio</span>
                    <span className="aura-kbd">
                      {formatShortcutDisplay(mainShortcut, isMac)}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={mainShortcut}
                    onChange={(e) => setMainShortcut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12.5px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    placeholder="CommandOrControl+Shift+A"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                    <span>Quick Voice</span>
                    <span className="aura-kbd">
                      {formatShortcutDisplay(quickVoiceShortcut, isMac)}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={quickVoiceShortcut}
                    onChange={(e) => setQuickVoiceShortcut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12.5px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    placeholder="Alt+Shift+V"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                    <span>Quick Screenshot</span>
                    <span className="aura-kbd">
                      {formatShortcutDisplay(quickShotShortcut, isMac)}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={quickShotShortcut}
                    onChange={(e) => setQuickShotShortcut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12.5px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    placeholder="Alt+Shift+S"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="flex items-center justify-between text-[12px] font-medium text-[var(--fg-secondary)]">
                    <span>Toggle Microphone</span>
                    <span className="aura-kbd">
                      {formatShortcutDisplay(toggleMicShortcut, isMac)}
                    </span>
                  </span>
                  <input
                    type="text"
                    value={toggleMicShortcut}
                    onChange={(e) => setToggleMicShortcut(e.target.value)}
                    className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] px-3 font-mono text-[12.5px] text-[var(--fg-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    placeholder="Alt+Shift+M"
                  />
                </label>
              </div>

              <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3.5">
                {snapshot.shortcuts.map((status) => (
                  <div
                    key={status.id}
                    className="flex flex-wrap items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="text-[var(--fg-secondary)]">{status.label}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={status.registered ? 'success' : 'warning'}>
                        {status.registered ? 'Registered' : 'Inactive'}
                      </Badge>
                      {status.error && (
                        <span className="text-[11px] text-[var(--fg-tertiary)] max-w-xs truncate">
                          {status.error}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {shortcutFeedback && (
                <p
                  role="status"
                  className={cn(
                    'text-[12.5px]',
                    shortcutFeedback.kind === 'ok'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400',
                  )}
                >
                  {shortcutFeedback.message}
                </p>
              )}

              <div className="flex justify-end">
                <Button type="submit" disabled={savingShortcuts}>
                  {savingShortcuts ? 'Applying…' : 'Apply Shortcuts'}
                </Button>
              </div>
            </form>
          </Card>
        </TabsContent>

        <TabsContent value="safety" className="space-y-4">
          <Card className="p-5 space-y-4">
            <CardHeader className="mb-1">
              <CardTitle className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-[var(--accent)]" />
                Action Approval Policy
              </CardTitle>
              <CardDescription>
                Controls how future Computer Control and Autonomous Agent actions request permission.
              </CardDescription>
            </CardHeader>

            <div className="grid gap-3 sm:grid-cols-3">
              {SAFETY_TIERS.map((tier) => {
                const active = settings.safety_policy === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      onUpdateSettings({ ...settings, safety_policy: tier.id })
                    }
                    className={cn(
                      'flex flex-col items-start rounded-xl border p-3.5 text-left transition-all cursor-pointer',
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)]',
                    )}
                  >
                    <span className="text-[13px] font-semibold text-[var(--fg-primary)]">
                      {tier.label}
                    </span>
                    <span className="mt-1 text-[12px] leading-relaxed text-[var(--fg-secondary)]">
                      {tier.detail}
                    </span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="p-5 space-y-4">
            <CardHeader className="mb-1">
              <CardTitle className="flex items-center gap-2">
                <Download className="h-4 w-4 text-[var(--accent)]" />
                Backup &amp; Restore (Non-Secret)
              </CardTitle>
              <CardDescription>
                Export or restore preferences, shortcuts, and provider profiles as portable JSON. API keys stay strictly inside OS Keychain / Credential Manager and are never included.
              </CardDescription>
            </CardHeader>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button type="button" variant="secondary" size="sm" onClick={handleExportSettings}>
                <Download className="h-3.5 w-3.5" />
                Export Settings JSON
              </Button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-[12.5px] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)] transition-colors">
                <Upload className="h-3.5 w-3.5" />
                <span>Import Settings JSON</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportSettingsFile}
                  className="sr-only"
                />
              </label>
            </div>

            {backupFeedback && (
              <p
                role="status"
                className={cn(
                  'text-[12.5px]',
                  backupFeedback.kind === 'ok'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400',
                )}
              >
                {backupFeedback.message}
              </p>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="companion" className="space-y-4">
          <MobileCompanionPanel
            settings={settings}
            companionSnapshot={companionSnapshot}
            isTauri={isTauri}
            onStartGateway={onStartCompanionGateway}
            onStopGateway={onStopCompanionGateway}
            onCreatePairingOffer={onCreatePairingOffer}
            onDisconnectDevice={onDisconnectCompanionDevice}
            onRevokeDevice={onRevokeCompanionDevice}
            onSelectPhoneCamera={onSelectPhoneCamera}
            onStopPhoneCamera={onStopPhoneCamera}
            onUpdateCompanionPrefs={onUpdateCompanionPrefs}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

interface SettingToggleRowProps {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  icon?: React.ComponentType<{ className?: string }>;
}

function SettingToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
  icon: Icon,
}: SettingToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--fg-primary)]">
          {Icon && <Icon className="h-4 w-4 text-[var(--accent)]" />}
          <span>{label}</span>
        </div>
        <p className="mt-0.5 text-[12.5px] text-[var(--fg-secondary)]">
          {description}
        </p>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label={label} />
    </div>
  );
}
