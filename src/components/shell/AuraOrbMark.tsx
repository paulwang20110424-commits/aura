import type { AssistantMode } from '@/types/aura';
import { cn } from '@/lib/utils';

interface AuraOrbMarkProps {
  mode: AssistantMode;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AuraOrbMarkProps['size']>, string> = {
  xs: 'h-5 w-5',
  sm: 'h-8 w-8',
  md: 'h-16 w-16',
  lg: 'h-24 w-24',
  xl: 'h-28 w-28',
};

export function AuraOrbMark({ mode, size = 'md', className }: AuraOrbMarkProps) {
  const showPulseRing =
    mode === 'listening' || mode === 'speaking' || mode === 'acting';

  return (
    <div
      className={cn(
        'relative inline-flex items-center justify-center shrink-0',
        SIZE_CLASSES[size],
        className,
      )}
    >
      {showPulseRing && (
        <span
          aria-hidden="true"
          className="aura-orb-ring absolute inset-0 rounded-full border border-[var(--orb-c1)]/50"
        />
      )}
      <div
        data-mode={mode}
        aria-hidden="true"
        className="aura-orb-core h-full w-full overflow-hidden"
      >
        <div className="aura-orb-sheen" />
      </div>
    </div>
  );
}
