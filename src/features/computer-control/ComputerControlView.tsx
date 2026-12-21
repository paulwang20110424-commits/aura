import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Globe,
  OctagonX,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import {
  DESKTOP_COMMAND_PRESETS,
  HIGH_RISK_RULES,
  type AuraSettings,
  type AutomationPreferences,
  type DesktopEnvironmentStatus,
  type NavSectionId,
  type SafetyPolicyTier,
  type TaskSnapshot,
} from '@/types/aura';
import { auraIpc } from '@/lib/ipc';
import { formatShortcutDisplay } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';

interface ComputerControlViewProps {
  settings: AuraSettings;
  taskSnapshot: TaskSnapshot;
  environment: DesktopEnvironmentStatus | null;
  isMac: boolean;
  isTauri: boolean;
  onStartTask: (goal: string) => Promise<void>;
  onRefreshEnvironment: () => void;
  onUpdateSettings: (next: AuraSettings) => void;
  onUpdateAutomationPrefs: (prefs: AutomationPreferences) => Promise<void>;
  onEmergencyStop: () => void;
  onResetEmergencyStop: () => void;
  onNavigate: (section: NavSectionId) => void;
}

const POLICY_OPTIONS: Array<{
  id: SafetyPolicyTier;
  label: string;
  description: string;
}> = [
  {
    id: 'ask_every_time',
    label: 'Ask Every Time',
    description: 'Prompt before UI input, filesystem edits, and all 6 high-risk categories.',
  },
  {
    id: 'session_scoped',
    label: 'Session Scoped',
    description: 'Allow routine UI steps; still ALWAYS ask for all 6 high-risk categories.',
  },
  {
    id: 'read_only',
    label: 'Read Only',
    description: 'Observation only — blocks UI input, writes, and high-risk actions.',
  },
];

export function ComputerControlView({
  settings,
  taskSnapshot,
  environment,
  isMac,
  isTauri,
  onStartTask,
  onRefreshEnvironment,
  onUpdateSettings,
  onUpdateAutomationPrefs,
  onEmergencyStop,
  onResetEmergencyStop,
  onNavigate,
}: ComputerControlViewProps) {
  const [command, setCommand] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const runGoal = async (goalText: string) => {
    setError(null);
    setSubmitting(true);
    try {
      await onStartTask(goalText);
      setCommand('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!command.trim()) return;
    void runGoal(command);
  };

  const updateAutomation = (patch: Partial<AutomationPreferences>) => {
    setError(null);
    void onUpdateAutomationPrefs({ ...settings.automation, ...patch }).catch((err) => {
      setError(err instanceof Error ? err.message : String(err));
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--fg-primary)]">
            Computer Control
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--fg-secondary)]">
            Launch native apps, manage files, automate browsers via Playwright, and enforce explicit safety approvals.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {taskSnapshot.emergency_stop_active ? (
            <Button variant="secondary" size="sm" onClick={onResetEmergencyStop}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Emergency Stop
            </Button>
          ) : (
            <Button
              variant="destructive"
              size="sm"
              onClick={onEmergencyStop}
              aria-label="Trigger Emergency Stop"
            >
              <OctagonX className="h-3.5 w-3.5" />
              Emergency Stop
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onNavigate('tasks')}>
            View Tasks
          </Button>
        </div>
      </div>

      {!isTauri && (
        <div
          role="note"
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-800 dark:text-amber-200"
        >
          <strong>Preview Harness Active:</strong> Real OS automation (macOS Accessibility, Windows UI Automation, Linux X11/Wayland, and Playwright) executes only inside the compiled Tauri 2 desktop binary. You can test safety classification, approval gates, pause/resume/cancel, and emergency stop here.
        </div>
      )}

      {taskSnapshot.emergency_stop_active && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13px] text-rose-700 dark:text-rose-200"
        >
          <div className="flex items-center gap-2">
            <OctagonX className="h-4 w-4 shrink-0" />
            <span>
              <strong>Emergency Stop is engaged.</strong> All computer-use tasks are halted and new tasks are blocked until you reset it.
            </span>
          </div>
          <Button variant="secondary" size="sm" onClick={onResetEmergencyStop}>
            Reset
          </Button>
        </div>
      )}

      {/* Command launcher */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent)]" />
            Desktop Command
          </CardTitle>
          <CardDescription>
            Commands run through the verified OBSERVE → PLAN → ACT → VERIFY → CONTINUE execution loop.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col gap-2.5 sm:flex-row">
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder='Try "Open Chrome and search the web for Tauri 2 docs"'
              aria-label="Desktop command instruction"
              className="flex-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[13.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <Button
              type="submit"
              disabled={submitting || !command.trim() || taskSnapshot.emergency_stop_active}
            >
              <Play className="h-3.5 w-3.5" />
              Run Task
            </Button>
          </form>

          {error && (
            <p role="alert" className="text-[12.5px] text-rose-600 dark:text-rose-300">
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {DESKTOP_COMMAND_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={submitting || taskSnapshot.emergency_stop_active}
                onClick={() => void runGoal(preset.command)}
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-3 py-1 text-[12px] font-medium text-[var(--fg-secondary)] hover:border-[var(--accent)]/40 hover:text-[var(--fg-primary)] disabled:opacity-50 cursor-pointer transition-colors"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Safety policy & 6 mandatory approval categories */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            Safety &amp; Explicit Approval Policy
          </CardTitle>
          <CardDescription>
            Emergency stop hotkey:{' '}
            <span className="font-mono text-[11.5px]">
              {formatShortcutDisplay(settings.automation.emergency_stop_shortcut, isMac)}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-2.5 sm:grid-cols-3">
            {POLICY_OPTIONS.map((opt) => {
              const active = settings.safety_policy === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      ...settings,
                      safety_policy: opt.id,
                    })
                  }
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-[var(--fg-primary)]">
                      {opt.label}
                    </span>
                    {active && <Badge variant="accent">Active</Badge>}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-snug text-[var(--fg-secondary)]">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {HIGH_RISK_RULES.map((rule) => (
              <div
                key={rule.id}
                className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-elevated)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--fg-primary)]">
                    {rule.label}
                  </span>
                  <Badge variant="warning">Always Ask</Badge>
                </div>
                <p className="mt-1 text-[11.5px] leading-snug text-[var(--fg-secondary)]">
                  {rule.description}
                </p>
              </div>
            ))}
          </div>

          <div className="grid gap-4 border-t border-[var(--border-hairline)] pt-4 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                  Verification Screenshots
                </div>
                <p className="text-[11.5px] text-[var(--fg-secondary)]">
                  Capture a desktop frame after UI actions when permission is granted.
                </p>
              </div>
              <Switch
                checked={settings.automation.capture_verification_screenshots}
                onCheckedChange={(checked) =>
                  updateAutomation({ capture_verification_screenshots: checked })
                }
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-[13px] font-medium text-[var(--fg-primary)]">
                  Headless Browser Mode
                </div>
                <p className="text-[11.5px] text-[var(--fg-secondary)]">
                  Keep off so Playwright actions remain visible on screen.
                </p>
              </div>
              <Switch
                checked={settings.automation.browser_headless}
                onCheckedChange={(checked) => updateAutomation({ browser_headless: checked })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Native OS Driver & Playwright Status */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <AppWindow className="h-4 w-4 text-[var(--accent)]" />
                Native OS Driver
              </CardTitle>
              <CardDescription>
                {environment
                  ? `${environment.driver_name} (${environment.os}/${environment.arch})`
                  : 'Inspecting platform adapter…'}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={onRefreshEnvironment} aria-label="Refresh environment">
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-[12.5px]">
            <div className="flex flex-wrap gap-2">
              <Badge variant={environment?.accessibility_granted ? 'success' : 'warning'}>
                Accessibility: {environment?.accessibility_granted ? 'Granted' : 'Not Granted'}
              </Badge>
              <Badge variant={environment?.screen_recording_granted ? 'success' : 'warning'}>
                Screen Recording: {environment?.screen_recording_granted ? 'Granted' : 'Not Granted'}
              </Badge>
              <Badge variant={environment?.input_control_available ? 'success' : 'neutral'}>
                Input Control: {environment?.input_control_available ? 'Ready' : 'Inactive'}
              </Badge>
            </div>

            {environment?.display_server && (
              <p className="text-[var(--fg-secondary)]">
                Display server: <span className="font-mono text-[11.5px]">{environment.display_server}</span>
              </p>
            )}

            {environment && environment.open_windows.length > 0 && (
              <div>
                <div className="mb-1.5 text-[11.5px] font-medium text-[var(--fg-secondary)]">
                  Open Windows ({environment.open_windows.length})
                </div>
                <ul className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/40 p-2">
                  {environment.open_windows.slice(0, 12).map((w, i) => (
                    <li key={`${w.app_name}-${i}`} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate font-medium text-[var(--fg-primary)]">
                        {w.app_name}
                        {w.window_title ? ` — ${w.window_title}` : ''}
                      </span>
                      {w.is_focused && <Badge variant="accent">Focused</Badge>}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {environment?.platform_guidance.map((tip, i) => (
              <p key={i} className="text-[11.5px] text-[var(--fg-secondary)]">
                • {tip}
              </p>
            ))}

            {isMac && (
              <div className="flex flex-wrap gap-2 border-t border-[var(--border-hairline)] pt-3">
                {!environment?.accessibility_granted && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void auraIpc.openSystemPrivacySettings('accessibility').catch((err) => {
                        setError(err instanceof Error ? err.message : String(err));
                      })
                    }
                  >
                    Open Accessibility Settings
                  </Button>
                )}
                {!environment?.screen_recording_granted && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      void auraIpc.openSystemPrivacySettings('screen_recording').catch((err) => {
                        setError(err instanceof Error ? err.message : String(err));
                      })
                    }
                  >
                    Open Screen Recording Settings
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void auraIpc.openSystemPrivacySettings('automation').catch((err) => {
                      setError(err instanceof Error ? err.message : String(err));
                    })
                  }
                >
                  Open Automation Settings
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--accent)]" />
              Playwright Browser Adapter
            </CardTitle>
            <CardDescription>
              Isolated Node worker (<code>scripts/browser-worker.mjs</code>) with SSRF URL blocking.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-[12.5px]">
            <div className="flex items-center gap-2">
              <Badge variant={environment?.playwright_available ? 'success' : 'warning'}>
                {environment?.playwright_available ? 'Playwright Ready' : 'Not Active'}
              </Badge>
            </div>
            <p className="text-[var(--fg-secondary)]">
              {environment?.playwright_status ?? 'Checking Playwright availability…'}
            </p>
            {environment && environment.limitations.length > 0 && (
              <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 p-3">
                <div className="mb-1 flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--fg-primary)]">
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                  Platform Notes &amp; Limitations
                </div>
                <ul className="space-y-1 text-[11.5px] text-[var(--fg-secondary)]">
                  {environment.limitations.map((item, idx) => (
                    <li key={idx}>• {item}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
