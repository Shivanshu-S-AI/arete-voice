import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-link)] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        // App / nav controls: tight 6px square (rounded.sm)
        default: 'rounded-[6px] bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]',
        outline: 'rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]',
        ghost: 'rounded-full text-[var(--color-body)] hover:bg-[var(--color-hairline-soft)] hover:text-[var(--color-ink)]',
        // Marketing / hero CTAs: pill (100px)
        pill: 'rounded-[100px] bg-[var(--color-primary)] text-[var(--color-on-primary)] hover:bg-[var(--color-primary-hover)]',
        pillOutline: 'rounded-[100px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] text-[var(--color-ink)] hover:bg-[var(--color-hairline-soft)]',
      },
      size: {
        default: 'h-9 px-3 text-sm leading-5',
        sm: 'h-8 px-2.5 text-sm leading-5',
        lg: 'h-11 px-4 text-base leading-5',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />
  )
);
Button.displayName = 'Button';
