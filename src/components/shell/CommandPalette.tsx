import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Cpu,
  Globe,
  Keyboard,
  MicOff,
  Moon,
  Orbit,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  NAV_ITEMS,
  type AuraSettings,
  type NavSectionId,
  type ThemeMode,
} from '@/types/aura';
import { cn } from '@/lib/utils';

interface PaletteItem {
  id: string;
  group: 'Actions' | 'Navigation' | 'Providers';
  label: string;
  subtitle?: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: AuraSettings;
  isMac: boolean;
  onNavigate: (section: NavSectionId) => void;
  onAutoConnectAll: () => void;
  onToggleOrb: () => void;
  onToggleGlobalMic: () => void;
  onSetTheme: (theme: ThemeMode) => void;
  onSelectProvider: (providerId: string) => void;
  onQuickTask: (goal: string) => void;
  onQuickScreenshot: () => void;
  onShowShortcuts?: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  settings,
  isMac,
  onNavigate,
  onAutoConnectAll,
  onToggleOrb,
  onToggleGlobalMic,
  onSetTheme,
  onSelectProvider,
  onQuickTask,
  onQuickScreenshot,
  onShowShortcuts,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIndex(0);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const close = (fn: () => void) => () => {
      onOpenChange(false);
      fn();
    };

    const actions: PaletteItem[] = [
      {
        id: 'action-autoconnect',
        group: 'Actions',
        label: 'Auto-Connect All AI Providers',
        subtitle: 'Probe configured endpoints and activate default routing',
        keywords: 'connect probe model hub api key',
        icon: RefreshCw,
        onSelect: close(onAutoConnectAll),
      },
      {
        id: 'action-open-safari',
        group: 'Actions',
        label: 'Open Safari (Computer Control)',
        subtitle: 'Launch Safari via native macOS adapter',
        keywords: 'browser launch mac safari',
        icon: Globe,
        onSelect: close(() => onQuickTask('Open Safari')),
      },
      {
        id: 'action-open-chrome',
        group: 'Actions',
        label: 'Open Chrome (Computer Control)',
        subtitle: 'Launch Google Chrome via native adapter',
        keywords: 'browser launch chrome',
        icon: Globe,
        onSelect: close(() => onQuickTask('Open Chrome')),
      },
      {
        id: 'action-screenshot',
        group: 'Actions',
        label: 'Quick Screenshot Analysis',
        subtitle: 'Capture screen and analyze with Vision model',
        keywords: 'capture ocr vision screen',
        icon: Camera,
        onSelect: close(onQuickScreenshot),
      },
      {
        id: 'action-orb',
        group: 'Actions',
        label: 'Toggle Floating Orb',
        subtitle: 'Show or hide the always-on-top assistant orb',
        keywords: 'window floating hide show',
        icon: Orbit,
        onSelect: close(onToggleOrb),
      },
      {
        id: 'action-mic',
        group: 'Actions',
        label: 'Toggle Global Microphone Kill Switch',
        subtitle: settings.voice.global_mic_disabled ? 'Currently disabled' : 'Currently enabled',
        keywords: 'mute voice audio privacy',
        icon: MicOff,
        onSelect: close(onToggleGlobalMic),
      },
      {
        id: 'action-theme-dark',
        group: 'Actions',
        label: 'Switch Theme: Dark',
        icon: Moon,
        onSelect: close(() => onSetTheme('dark')),
      },
      {
        id: 'action-theme-light',
        group: 'Actions',
        label: 'Switch Theme: Light',
        icon: Sun,
        onSelect: close(() => onSetTheme('light')),
      },
      {
        id: 'action-theme-system',
        group: 'Actions',
        label: 'Switch Theme: System',
        icon: Sparkles,
        onSelect: close(() => onSetTheme('system')),
      },
      ...(onShowShortcuts
        ? [
            {
              id: 'action-shortcuts',
              group: 'Actions' as const,
              label: 'Show Keyboard Shortcuts',
              subtitle: 'View global and in-app shortcut cheat sheet (?)',
              keywords: 'hotkey keys help cheat sheet ?',
              icon: Keyboard,
              onSelect: close(onShowShortcuts),
            },
          ]
        : []),
    ];

    const nav: PaletteItem[] = NAV_ITEMS.map((n) => ({
      id: `nav-${n.id}`,
      group: 'Navigation',
      label: n.label,
      subtitle: n.description,
      keywords: n.id,
      icon: Sparkles,
      onSelect: close(() => onNavigate(n.id)),
    }));

    const providers: PaletteItem[] = settings.providers.map((p) => ({
      id: `prov-${p.id}`,
      group: 'Providers',
      label: `Use Provider: ${p.name}`,
      subtitle: `${p.default_model} · ${p.base_url}`,
      keywords: `${p.kind} ${p.default_model}`,
      icon: Cpu,
      onSelect: close(() => onSelectProvider(p.id)),
    }));

    return [...actions, ...nav, ...providers];
  }, [
    onAutoConnectAll,
    onNavigate,
    onOpenChange,
    onQuickScreenshot,
    onQuickTask,
    onSelectProvider,
    onSetTheme,
    onShowShortcuts,
    onToggleGlobalMic,
    onToggleOrb,
    settings.providers,
    settings.voice.global_mic_disabled,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      `${item.label} ${item.subtitle ?? ''} ${item.keywords ?? ''} ${item.group}`
        .toLowerCase()
        .includes(q),
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) return null;

  const activeIdx = Math.min(selectedIndex, Math.max(0, filtered.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onOpenChange(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      e.preventDefault();
      filtered[activeIdx].onSelect();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command Palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 px-4 pt-[12vh] backdrop-blur-sm"
    >
      <div
        onKeyDown={handleKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border-hairline)] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-[var(--fg-tertiary)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands, pages, or AI providers…"
            aria-label="Search commands"
            className="flex-1 bg-transparent text-[13.5px] text-[var(--fg-primary)] placeholder:text-[var(--fg-tertiary)] focus:outline-none"
          />
          <kbd className="rounded border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--fg-tertiary)]">
            {isMac ? '⌘K' : 'Ctrl+K'}
          </kbd>
        </div>

        <div className="aura-scroll max-h-[360px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[var(--fg-secondary)]">
              No matching commands for “{query}”.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const selected = idx === activeIdx;
              const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
              return (
                <div key={item.id}>
                  {prevGroup !== item.group && (
                    <div className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
                      {item.group}
                    </div>
                  )}
                  <button
                    type="button"
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={item.onSelect}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer',
                      selected
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]',
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0 opacity-80" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium">{item.label}</div>
                      {item.subtitle && (
                        <div className="truncate text-[11px] text-[var(--fg-tertiary)]">
                          {item.subtitle}
                        </div>
                      )}
                    </div>
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
