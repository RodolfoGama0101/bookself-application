import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

export type AlertTone = 'error' | 'success' | 'info';

export interface AlertProps {
  tone?: AlertTone;
  children: React.ReactNode;
  className?: string;
}

const ALERT_STYLES: Record<AlertTone, string> = {
  error: 'border-destructive/30 bg-destructive-subtle text-destructive-foreground',
  success: 'border-success/30 bg-success-subtle text-success-foreground',
  info: 'border-info/30 bg-info-subtle text-info-foreground',
};

const ALERT_ICONS: Record<AlertTone, typeof Info> = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
};

export function Alert({ tone = 'info', children, className }: AlertProps) {
  const Icon = ALERT_ICONS[tone];
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium leading-relaxed',
        ALERT_STYLES[tone],
        className,
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="flex-1">{children}</div>
    </div>
  );
}
