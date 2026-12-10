import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

export interface AlertProps extends React.ComponentProps<'div'> {
  tone?: AlertTone;
  showIcon?: boolean;
}

const ALERT_STYLES: Record<AlertTone, string> = {
  error: 'border-destructive/30 bg-destructive-subtle text-destructive-foreground',
  warning: 'border-warning/35 bg-warning-subtle text-warning-foreground',
  success: 'border-success/30 bg-success-subtle text-success-foreground',
  info: 'border-info/30 bg-info-subtle text-info-foreground',
};

const ALERT_ICONS: Record<AlertTone, typeof Info> = {
  error: AlertCircle,
  warning: AlertTriangle,
  success: CheckCircle2,
  info: Info,
};

export function Alert({
  tone = 'info',
  children,
  className,
  showIcon = true,
  ...props
}: AlertProps) {
  const Icon = ALERT_ICONS[tone];
  return (
    <div
      data-slot="alert"
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-xl border px-4 py-3 text-xs font-medium leading-relaxed',
        showIcon && 'flex items-start gap-2.5',
        ALERT_STYLES[tone],
        className,
      )}
      {...props}
    >
      {showIcon ? (
        <>
          <Icon aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">{children}</div>
        </>
      ) : (
        children
      )}
    </div>
  );
}
