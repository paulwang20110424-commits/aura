import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium tracking-[-0.005em] whitespace-nowrap border',
  {
    variants: {
      variant: {
        neutral:
          'bg-[var(--bg-subtle)] text-[var(--fg-secondary)] border-[var(--border-hairline)]',
        accent:
          'bg-[var(--accent-soft)] text-[var(--accent)] border-transparent',
        success:
          'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/20',
        warning:
          'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/20',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
