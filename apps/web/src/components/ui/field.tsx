import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export function Field({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      role="group"
      data-slot="field"
      className={cn('flex min-w-0 flex-col gap-1.5', className)}
      {...props}
    />
  );
}
