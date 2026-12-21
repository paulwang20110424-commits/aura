import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-[13px] font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-canvas)] disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm hover:brightness-105 active:scale-[0.985]',
        secondary:
          'bg-[var(--bg-subtle)] text-[var(--fg-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] active:scale-[0.985]',
        outline:
          'bg-transparent text-[var(--fg-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]',
        ghost:
          'bg-transparent text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-subtle)]',
        destructive:
          'bg-rose-600 text-white hover:bg-rose-500 active:scale-[0.985]',
      },
      size: {
        default: 'h-8.5 px-3.5',
        sm: 'h-7.5 px-2.5 text-[12px] rounded-md',
        lg: 'h-10 px-5 text-[14px] rounded-xl',
        icon: 'h-8 w-8 rounded-lg',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
