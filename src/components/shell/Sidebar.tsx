import {
  Activity,
  Bot,
  Brain,
  Cpu,
  Eye,
  Home,
  Mic,
  MousePointerClick,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  ASSISTANT_MODE_LABELS,
  NAV_ITEMS,
  type AssistantMode,
  type NavSectionId,
} from '@/types/aura';
import { cn } from '@/lib/utils';
import { AuraOrbMark } from './AuraOrbMark';

const SECTION_ICONS: Record<NavSectionId, React.ComponentType<{ className?: string }>> = {
  home: Home,
  assistant: Sparkles,
  voice: Mic,
  vision: Eye,
  'computer-control': MousePointerClick,
  tasks: Activity,
  agents: Bot,
  memory: Brain,
  providers: Cpu,
  mcp: Plug,
  settings: Settings,
};

interface SidebarProps {
  activeSection: NavSectionId;
  onSelect: (section: NavSectionId) => void;
  compact: boolean;
  onToggleCompact: () => void;
  assistantMode: AssistantMode;
  isMac: boolean;
  isTauri: boolean;
}

export function Sidebar({
  activeSection,
  onSelect,
  compact,
  onToggleCompact,
  assistantMode,
  isMac,
  isTauri,
}: SidebarProps) {
  const coreItems = NAV_ITEMS.filter((i) => i.group === 'core');
  const executionItems = NAV_ITEMS.filter((i) => i.group === 'execution');
  const systemItems = NAV_ITEMS.filter((i) => i.group === 'system');
  const footerItems = NAV_ITEMS.filter((i) => i.group === 'footer');

  const renderItem = (item: (typeof NAV_ITEMS)[number]) => {
    const Icon = SECTION_ICONS[item.id];
    const active = activeSection === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelect(item.id)}
        aria-current={active ? 'page' : undefined}
        title={compact ? item.label : undefined}
        className={cn(
          'group flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] transition-all duration-150 cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]',
          active
            ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
            : 'text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)]',
          compact && 'justify-center px-0',
        )}
      >
        <Icon
          className={cn(
            'h-[16px] w-[16px] shrink-0 transition-transform duration-150',
            active ? 'text-[var(--accent)]' : 'text-[var(--fg-tertiary)] group-hover:text-[var(--fg-primary)]',
          )}
        />
        {!compact && (
          <>
            <span className="truncate flex-1 text-left">{item.label}</span>
            {item.shortcutHint && (
              <span className="text-[10.5px] font-mono text-[var(--fg-tertiary)] opacity-0 group-hover:opacity-100 transition-opacity">
                {isMac ? `⌘${item.shortcutHint}` : `^${item.shortcutHint}`}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-sidebar)] transition-[width] duration-200 select-none',
        compact ? 'w-[68px]' : 'w-[238px]',
      )}
      style={{ backdropFilter: 'blur(24px) saturate(150%)' }}
    >
      {/* Top drag spacer accounting for macOS overlay traffic lights */}
      <div
        data-tauri-drag-region
        className={cn(
          'flex items-center px-3.5 shrink-0',
          isMac ? 'h-[52px] pt-4' : 'h-[48px]',
          compact && 'justify-center px-2',
        )}
      >
        {!compact ? (
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <AuraOrbMark mode={assistantMode} size="xs" />
              <div className="min-w-0 leading-tight">
                <span className="block text-[13.5px] font-semibold tracking-[-0.02em] text-[var(--fg-primary)]">
                  AURA
                </span>
                <span className="block text-[10.5px] text-[var(--fg-tertiary)] truncate">
                  {ASSISTANT_MODE_LABELS[assistantMode]}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleCompact}
              aria-label="Collapse sidebar"
              className="rounded-lg p-1.5 text-[var(--fg-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
            >
              <PanelLeftClose className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onToggleCompact}
            aria-label="Expand sidebar"
            className="rounded-lg p-1.5 text-[var(--fg-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--fg-primary)] cursor-pointer"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Grouped navigation */}
      <nav className="aura-scroll flex-1 overflow-y-auto px-2.5 py-2 space-y-5">
        <div className="space-y-0.5">
          {!compact && (
            <div className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
              Studio
            </div>
          )}
          {coreItems.map(renderItem)}
        </div>

        <div className="space-y-0.5">
          {!compact && (
            <div className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
              Execution
            </div>
          )}
          {executionItems.map(renderItem)}
        </div>

        <div className="space-y-0.5">
          {!compact && (
            <div className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[var(--fg-tertiary)]">
              Intelligence
            </div>
          )}
          {systemItems.map(renderItem)}
        </div>
      </nav>

      {/* Footer: Settings + Runtime badge */}
      <div className="shrink-0 border-t border-[var(--border-hairline)] p-2.5 space-y-2">
        {footerItems.map(renderItem)}
        {!compact && (
          <div className="flex items-center justify-between px-2.5 py-1 text-[11px] text-[var(--fg-tertiary)]">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  isTauri ? 'bg-emerald-500' : 'bg-amber-500',
                )}
              />
              {isTauri ? 'Native Shell' : 'UI Preview'}
            </span>
            <span className="font-mono text-[10.5px]">v1.1.1</span>
          </div>
        )}
      </div>
    </aside>
  );
}
