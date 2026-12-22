import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

export interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <Card className={cn('border-dashed border-border bg-card shadow-none', className)}>
      <div className="flex flex-col items-center justify-center px-6 py-10 text-center sm:px-8 sm:py-12">
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface-subtle text-muted-foreground">
          <Icon className="h-5 w-5" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted-foreground">
          {description}
        </p>
        {action ? <div className="mt-5">{action}</div> : null}
      </div>
    </Card>
  );
}
