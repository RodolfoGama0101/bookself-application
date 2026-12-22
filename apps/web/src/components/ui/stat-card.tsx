import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export type StatCardTone = 'primary' | 'info' | 'success' | 'warning';

const TONE_ICON_STYLES: Record<StatCardTone, string> = {
  primary: 'bg-surface-subtle text-muted-foreground',
  info: 'bg-info-subtle text-info-foreground',
  success: 'bg-success-subtle text-success-foreground',
  warning: 'bg-warning-subtle text-warning-foreground',
};

export interface StatCardProps {
  label: string;
  value: string | number;
  icon: LucideIcon;
  tone?: StatCardTone;
  subtitle?: string;
  children?: React.ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  icon: Icon,
  tone = 'primary',
  subtitle,
  children,
  className,
}: StatCardProps) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      <CardHeader className="pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <div
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
              TONE_ICON_STYLES[tone],
            )}
          >
            <Icon className="h-4 w-4" />
          </div>
        </div>
        <p className="font-metric pt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {value}
        </p>
      </CardHeader>
      <CardContent className="space-y-2 text-xs text-muted-foreground">
        {children}
        {subtitle ? <p className="leading-relaxed">{subtitle}</p> : null}
      </CardContent>
    </Card>
  );
}
