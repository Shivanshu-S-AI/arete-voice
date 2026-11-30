import * as React from 'react';
import { cn } from '@/lib/utils';

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn('block text-sm font-medium leading-5 tracking-[-0.28px] text-[var(--color-ink)]', className)}
      {...props}
    />
  )
);
Label.displayName = 'Label';
