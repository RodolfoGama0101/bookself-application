import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: Readonly<React.HTMLAttributes<HTMLDivElement>>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-pulse rounded-lg bg-muted/80', className)}
      {...props}
    />
  );
}
