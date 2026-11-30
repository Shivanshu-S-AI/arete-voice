import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const badgeVariants = cva(
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-xs font-medium leading-4',
  {
    variants: {
      variant: {
        neutral: 'border-[var(--color-hairline)] bg-[var(--color-hairline-soft)] text-[var(--color-body)]',
        ok: 'border-[var(--color-link)]/30 bg-[var(--color-link-soft)] text-[var(--color-link-deep)]',
        warn: 'border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] text-[var(--color-warning-deep)]',
        error: 'border-[var(--color-error)]/30 bg-[var(--color-error-soft)] text-[var(--color-error-deep)]',
      },
    },
    defaultVariants: {
      variant: 'neutral',
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
