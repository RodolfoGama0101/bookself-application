'use client';

import * as ProgressPrimitive from '@radix-ui/react-progress';
import type * as React from 'react';
import { cn } from '@/lib/utils';

export type ProgressTone = 'primary' | 'success' | 'info' | 'warning' | 'feature';
export type ProgressSize = 'sm' | 'md';

export interface ProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value: number;
  label: string;
  valueText?: string;
  tone?: ProgressTone;
  size?: ProgressSize;
}

const TONE_CLASS: Record<ProgressTone, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  info: 'bg-info',
  warning: 'bg-warning',
  feature: 'bg-feature-accent',
};

const SIZE_CLASS: Record<ProgressSize, string> = {
  sm: 'h-1.5',
  md: 'h-2.5',
};

export function Progress({
  value,
  label,
  valueText,
  tone = 'primary',
  size = 'md',
  className,
  ...props
}: ProgressProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      value={Math.round(clamped)}
      aria-label={label}
      getValueLabel={(current) => valueText ?? `${current}%`}
      className={cn(
        'relative w-full overflow-hidden rounded-full',
        tone === 'feature' ? 'bg-feature-accent/25' : 'bg-muted',
        SIZE_CLASS[size],
        className,
      )}
      {...props}
    >
      <ProgressPrimitive.Indicator
        data-slot="progress-indicator"
        className={cn(
          'h-full w-full rounded-full transition-transform duration-500 [transition-timing-function:var(--ease-editorial)]',
          clamped > 0 && clamped < 100 && 'progress-sheen',
          TONE_CLASS[tone],
        )}
        style={{ transform: `translateX(-${100 - clamped}%)` }}
      />
    </ProgressPrimitive.Root>
  );
}
