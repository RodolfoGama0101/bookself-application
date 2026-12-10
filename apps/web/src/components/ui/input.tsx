import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.ComponentPropsWithRef<'input'>;

export function Input({ className, type = 'text', ...props }: InputProps) {
  return (
    <input
      data-slot="input"
      type={type}
      className={cn(
        'block h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-base text-foreground shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 file:mr-2 file:rounded-md file:border-0 file:bg-secondary file:px-2 file:text-xs file:font-medium file:text-secondary-foreground sm:text-sm',
        className,
      )}
      {...props}
    />
  );
}
