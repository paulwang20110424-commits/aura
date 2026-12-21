import type { VoiceState } from '@/types/aura';
import { cn } from '@/lib/utils';

interface VoiceWaveformProps {
  bars: number[];
  state: VoiceState;
  muted: boolean;
  className?: string;
}

export function VoiceWaveform({
  bars,
  state,
  muted,
  className,
}: VoiceWaveformProps) {
  const normalized =
    bars.length >= 32
      ? bars.slice(0, 32)
      : [...bars, ...Array.from({ length: 32 - bars.length }, () => 0)];

  const barColor = muted
    ? 'bg-[var(--fg-tertiary)]/40'
    : state === 'speaking'
      ? 'bg-emerald-500'
      : state === 'interrupted'
        ? 'bg-amber-500'
        : state === 'error'
          ? 'bg-rose-500'
          : state === 'reconnecting'
            ? 'bg-amber-400'
            : state === 'processing'
              ? 'bg-[var(--orb-c2)]'
              : 'bg-[var(--accent)]';

  return (
    <div
      role="img"
      aria-label={`Live audio waveform (${muted ? 'muted' : state})`}
      className={cn(
        'flex h-16 w-full items-center justify-center gap-[3px] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 px-4',
        className,
      )}
    >
      {normalized.map((level, idx) => {
        const clamped = Math.max(0.08, Math.min(1, muted ? 0.08 : level));
        const heightPct = Math.round(clamped * 100);
        return (
          <span
            key={idx}
            className={cn(
              'w-[4px] rounded-full transition-[height,opacity] duration-100',
              barColor,
              muted || state === 'idle' ? 'opacity-45' : 'opacity-90',
            )}
            style={{ height: `${Math.max(12, heightPct)}%` }}
          />
        );
      })}
    </div>
  );
}
