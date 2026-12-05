import * as React from 'react';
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
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      aria-valuetext={valueText ?? `${Math.round(clamped)}%`}
      className={cn(
        'relative w-full overflow-hidden rounded-full',
        tone === 'feature' ? 'bg-feature-accent/25' : 'bg-muted',
        SIZE_CLASS[size],
        className,
      )}
      {...props}
    >
      <div
        className={cn('h-full rounded-full transition-all duration-300 ease-out', TONE_CLASS[tone])}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}
