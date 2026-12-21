import { useState } from 'react';
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Eye,
  Keyboard,
  Mic,
  Orbit,
  Power,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ASSISTANT_MODES,
  ASSISTANT_MODE_LABELS,
  type AssistantMode,
  type AuraSettings,
  type NavSectionId,
  type ProviderRuntimeStatus,
  type RuntimeSnapshot,
} from '@/types/aura';
import { cn, formatShortcutDisplay } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AuraOrbMark } from '@/components/shell/AuraOrbMark';

interface HomeViewProps {
  settings: AuraSettings;
  snapshot: RuntimeSnapshot;
  providerStatuses: ProviderRuntimeStatus[];
  isMac: boolean;
  onNavigate: (section: NavSectionId) => void;
  onToggleOrb: () => void;
  onSetOrbPinned: (pinned: boolean) => void;
  onSetMode: (mode: AssistantMode) => void;
  onAutoConnectAll: () => Promise<void>;
}

export function HomeView({
  settings,
  snapshot,
  providerStatuses,
  isMac,
  onNavigate,
  onToggleOrb,
  onSetOrbPinned,
  onSetMode,
  onAutoConnectAll,
}: HomeViewProps) {
  const [connecting, setConnecting] = useState(false);
  const activeProvider = settings.providers.find(
    (p) => p.id === settings.active_provider_id,
  );
  const activeStatus = providerStatuses.find(
    (s) => s.profile.id === settings.active_provider_id,
  );
  const connectedStatus =
    (activeStatus?.last_test?.ok ? activeStatus : null) ??
    providerStatuses.find((s) => s.last_test?.ok) ??
    null;

  const handleAutoConnect = async () => {
    setConnecting(true);
    try {
      await onAutoConnectAll();
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Hero surface with living orb */}
      <Card className="relative overflow-hidden p-6 sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full opacity-25 blur-3xl"
          style={{
            background:
              'radial-gradient(circle, var(--orb-c1) 0%, var(--orb-c2) 55%, transparent 75%)',
          }}
        />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-5">
            <AuraOrbMark mode={snapshot.assistant_mode} size="lg" />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[26px] font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
                  AURA Desktop
                </h2>
                <Badge variant="accent">v1.1.0</Badge>
                <Badge variant={connectedStatus ? 'success' : 'warning'}>
                  {connectedStatus ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" />
                      Connected · {connectedStatus.profile.name}
                    </>
                  ) : (
                    'Not Connected'
                  )}
                </Badge>
              </div>
              <p className="max-w-lg text-[13.5px] leading-relaxed text-[var(--fg-secondary)]">
                Native Tauri 2 shell running on{' '}
                <span className="font-medium text-[var(--fg-primary)]">
                  {snapshot.platform.os} ({snapshot.platform.arch})
                </span>
                . Add any AI provider URL and API key to auto-connect voice, vision, computer control, and autonomous agents.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {connectedStatus ? (
                  <Button onClick={() => onNavigate('assistant')}>
                    <Sparkles className="h-3.5 w-3.5" />
                    Open Assistant
                  </Button>
                ) : (
                  <Button onClick={() => onNavigate('providers')}>
                    <Cpu className="h-3.5 w-3.5" />
                    Connect AI Provider
                  </Button>
                )}
                {!connectedStatus && (
                  <Button
                    variant="secondary"
                    disabled={connecting}
                    onClick={() => void handleAutoConnect()}
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', connecting && 'animate-spin')} />
                    {connecting ? 'Connecting…' : 'Auto-Connect'}
                  </Button>
                )}
                <Button variant="secondary" onClick={onToggleOrb}>
                  <Orbit className="h-3.5 w-3.5" />
                  {snapshot.orb_visible ? 'Hide Floating Orb' : 'Show Floating Orb'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => onSetOrbPinned(!snapshot.orb_always_on_top)}
                >
                  {snapshot.orb_always_on_top ? 'Unpin Orb' : 'Pin Orb Above Windows'}
                </Button>
              </div>
            </div>
          </div>
        </div>

        {/* Interactive assistant orb state switcher */}
        <div className="relative mt-6 flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-4">
          <span className="mr-1 text-[11.5px] font-medium text-[var(--fg-tertiary)]">
            Orb state preview:
          </span>
          {ASSISTANT_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onSetMode(mode)}
              className={cn(
                'rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-all cursor-pointer border',
                snapshot.assistant_mode === mode
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-transparent'
                  : 'bg-transparent text-[var(--fg-secondary)] border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]',
              )}
            >
              {ASSISTANT_MODE_LABELS[mode]}
            </button>
          ))}
        </div>
      </Card>

      {/* Live system status strip */}
      <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-[var(--fg-tertiary)]">
            <span className="text-[11.5px] font-medium">Floating Orb</span>
            <Orbit className="h-4 w-4" />
          </div>
          <div className="mt-2 text-[17px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
            {snapshot.orb_visible ? 'Visible' : 'Hidden'}
          </div>
          <div className="mt-1 text-[11.5px] text-[var(--fg-secondary)]">
            {snapshot.orb_always_on_top ? 'Pinned always on top' : 'Standard window layer'}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[var(--fg-tertiary)]">
            <span className="text-[11.5px] font-medium">Global Hotkey</span>
            <Keyboard className="h-4 w-4" />
          </div>
          <div className="mt-2 font-mono text-[15px] font-semibold text-[var(--fg-primary)]">
            {formatShortcutDisplay(settings.shortcuts.toggle_orb, isMac)}
          </div>
          <div className="mt-1 text-[11.5px] text-[var(--fg-secondary)]">
            {snapshot.shortcuts.some((s) => s.registered)
              ? 'Registered with OS'
              : 'Requires native shell'}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-[var(--fg-tertiary)]">
            <span className="text-[11.5px] font-medium">Launch at Login</span>
            <Power className="h-4 w-4" />
          </div>
          <div className="mt-2 text-[17px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
            {settings.window.launch_at_login ? 'Enabled' : 'Disabled'}
          </div>
          <div className="mt-1 text-[11.5px] text-[var(--fg-secondary)]">
            {settings.window.close_to_tray ? 'Keeps running in tray' : 'Quits on window close'}
          </div>
        </Card>

        <Card
          role="button"
          tabIndex={0}
          onClick={() => onNavigate('providers')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onNavigate('providers');
            }
          }}
          className="p-4 cursor-pointer hover:border-[var(--accent)]/45 transition-colors"
        >
          <div className="flex items-center justify-between text-[var(--fg-tertiary)]">
            <span className="text-[11.5px] font-medium">Active Provider</span>
            <Cpu className="h-4 w-4" />
          </div>
          <div className="mt-2 text-[15.5px] font-semibold tracking-[-0.015em] text-[var(--fg-primary)] truncate">
            {activeProvider?.name ?? 'Unassigned'}
          </div>
          <div className="mt-1 font-mono text-[11px] text-[var(--fg-secondary)] truncate">
            {activeStatus?.last_test?.ok
              ? `Connected · ${activeStatus.last_test.latency_ms} ms`
              : `${activeProvider?.default_model ?? '—'} · Click to connect`}
          </div>
        </Card>
      </div>

      {/* Quick jump cards */}
      <div className="grid gap-3.5 md:grid-cols-2">
        <Card className="p-5">
          <CardHeader className="mb-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              Platform Diagnostics
            </CardTitle>
            <CardDescription>
              Runtime session: <span className="font-mono">{snapshot.platform.session_type}</span>
            </CardDescription>
          </CardHeader>
          <ul className="space-y-1.5 text-[12.5px] text-[var(--fg-secondary)]">
            {snapshot.platform.notes.map((note) => (
              <li key={note} className="leading-relaxed">
                {note}
              </li>
            ))}
          </ul>
          <div className="mt-3.5 border-t border-[var(--border-hairline)] pt-3 text-[11.5px] text-[var(--fg-tertiary)]">
            Settings file:{' '}
            <span className="font-mono text-[var(--fg-secondary)] break-all">
              {snapshot.settings_path}
            </span>
          </div>
        </Card>

        <Card className="p-5">
          <CardHeader className="mb-2">
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[var(--accent)]" />
              Workspace Modules
            </CardTitle>
            <CardDescription>
              Jump directly into voice, vision, computer control, autonomous agents, or provider setup.
            </CardDescription>
          </CardHeader>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {[
              { id: 'assistant' as NavSectionId, label: 'Assistant', icon: Sparkles },
              { id: 'voice' as NavSectionId, label: 'Live Voice', icon: Mic },
              { id: 'vision' as NavSectionId, label: 'Vision', icon: Eye },
              { id: 'providers' as NavSectionId, label: 'Model Providers', icon: Cpu },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60 px-3 py-2.5 text-[12.5px] font-medium text-[var(--fg-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Icon className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {item.label}
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 text-[var(--fg-tertiary)]" />
                </button>
              );
            })}
          </div>
        </Card>
      </div>
    </div>
  );
}
