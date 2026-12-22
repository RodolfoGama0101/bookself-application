import type * as React from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className, ...props }: Readonly<React.HTMLAttributes<HTMLDivElement>>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('skeleton-shimmer rounded-lg bg-surface-subtle', className)}
      {...props}
    />
  );
}
