import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-9 w-full rounded-[6px] border border-[var(--color-hairline)] bg-[var(--color-canvas-elevated)] px-3 py-2 text-sm leading-5 text-[var(--color-ink)] placeholder:text-[var(--color-faint)] focus-visible:border-[var(--color-ink)] focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';
