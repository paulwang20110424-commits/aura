import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import type { AuraSettings } from '@/types/aura';
import { formatShortcutDisplay } from '@/lib/utils';
import { Button } from '@/components/ui/button';

interface ShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: AuraSettings;
  isMac: boolean;
}

interface ShortcutRow {
  label: string;
  keys: string;
}

export function ShortcutsModal({
  open,
  onOpenChange,
  settings,
  isMac,
}: ShortcutsModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  if (!open) return null;

  const mod = isMac ? '⌘' : 'Ctrl+';

  const globalRows: ShortcutRow[] = [
    {
      label: 'Toggle Floating Orb',
      keys: formatShortcutDisplay(settings.shortcuts.toggle_orb, isMac),
    },
    {
      label: 'Toggle AURA Studio',
      keys: formatShortcutDisplay(settings.shortcuts.toggle_main, isMac),
    },
    {
      label: 'Quick Voice',
      keys: formatShortcutDisplay(settings.shortcuts.quick_voice ?? 'Alt+Shift+V', isMac),
    },
    {
      label: 'Quick Screenshot Analysis',
      keys: formatShortcutDisplay(
        settings.shortcuts.quick_screenshot ?? 'Alt+Shift+S',
        isMac,
      ),
    },
    {
      label: 'Toggle Microphone Kill Switch',
      keys: formatShortcutDisplay(settings.shortcuts.toggle_mic ?? 'Alt+Shift+M', isMac),
    },
    {
      label: 'Emergency Stop Computer Use',
      keys: formatShortcutDisplay(settings.automation.emergency_stop_shortcut, isMac),
    },
  ];

  const appRows: ShortcutRow[] = [
    { label: 'Spotlight Command Palette', keys: `${mod}K` },
    { label: 'Keyboard Shortcuts Cheat Sheet', keys: '?' },
    { label: 'Home', keys: `${mod}1` },
    { label: 'Assistant', keys: `${mod}2` },
    { label: 'Live Voice', keys: `${mod}3` },
    { label: 'Vision', keys: `${mod}4` },
    { label: 'Computer Control', keys: `${mod}5` },
    { label: 'Tasks', keys: `${mod}6` },
    { label: 'Agents', keys: `${mod}7` },
    { label: 'Memory', keys: `${mod}8` },
    { label: 'Model Providers', keys: `${mod}9` },
    { label: 'Settings', keys: `${mod},` },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard Shortcuts"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onOpenChange(false);
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Keyboard className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--fg-primary)]">
              Keyboard Shortcuts
            </h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close keyboard shortcuts"
            onClick={() => onOpenChange(false)}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid gap-6 p-5 sm:grid-cols-2 max-h-[70vh] overflow-y-auto">
          <div className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
              Global Desktop
            </h3>
            <ul className="space-y-1.5">
              {globalRows.map((row) => (
                <li
                  key={row.label}
                  className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-subtle)]/60 px-3 py-2 text-[12.5px]"
                >
                  <span className="text-[var(--fg-secondary)]">{row.label}</span>
                  <kbd className="aura-kbd shrink-0">{row.keys}</kbd>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
              In-App Navigation
            </h3>
            <ul className="space-y-1.5">
              {appRows.map((row) => (
                <li
                  key={row.label}
                  className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-subtle)]/60 px-3 py-2 text-[12.5px]"
                >
                  <span className="text-[var(--fg-secondary)]">{row.label}</span>
                  <kbd className="aura-kbd shrink-0">{row.keys}</kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/35 px-5 py-2.5 text-[11.5px] text-[var(--fg-tertiary)]">
          <span>Customize global bindings in Settings → Shortcuts</span>
          <span>Press Esc to close</span>
        </div>
      </div>
    </div>
  );
}
