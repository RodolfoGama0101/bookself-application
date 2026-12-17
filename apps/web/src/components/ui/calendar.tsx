'use client';

import { ptBR } from 'date-fns/locale';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import type { ComponentProps } from 'react';
import { DayPicker } from 'react-day-picker';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type CalendarProps = ComponentProps<typeof DayPicker>;

export function Calendar({
  className,
  classNames,
  showOutsideDays = true,
  locale = ptBR,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      locale={locale}
      className={cn('p-1', className)}
      classNames={{
        root: 'w-fit select-none',
        months: 'relative flex flex-col gap-4 sm:flex-row',
        month: 'flex w-full flex-col gap-3',
        month_caption: 'relative flex h-8 items-center justify-center px-8',
        caption_label: 'text-sm font-semibold capitalize text-foreground',
        nav: 'absolute inset-x-0 top-0 flex items-center justify-between',
        button_previous: cn(
          buttonVariants({ variant: 'outline', size: 'icon' }),
          'h-8 w-8 rounded-lg bg-card p-0 text-muted-foreground hover:text-foreground',
        ),
        button_next: cn(
          buttonVariants({ variant: 'outline', size: 'icon' }),
          'h-8 w-8 rounded-lg bg-card p-0 text-muted-foreground hover:text-foreground',
        ),
        month_grid: 'w-full border-collapse',
        weekdays: 'flex',
        weekday:
          'w-9 rounded-md text-center text-[11px] font-medium uppercase tracking-wider text-muted-foreground',
        weeks: 'mt-1 flex flex-col gap-1',
        week: 'flex w-full',
        day: 'relative h-9 w-9 p-0 text-center text-sm focus-within:relative focus-within:z-20',
        day_button: cn(
          buttonVariants({ variant: 'ghost', size: 'icon' }),
          'h-9 w-9 rounded-lg p-0 font-mono text-xs font-normal text-foreground hover:bg-secondary hover:text-secondary-foreground',
        ),
        selected:
          '[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground [&>button]:hover:bg-primary-hover [&>button]:hover:text-primary-foreground',
        today: '[&>button]:ring-1 [&>button]:ring-inset [&>button]:ring-primary/50',
        outside: '[&>button]:text-muted-foreground/50',
        disabled: '[&>button]:pointer-events-none [&>button]:opacity-35',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation, className: iconClassName }) => {
          switch (orientation) {
            case 'left':
              return <ChevronLeft aria-hidden="true" className={cn('h-4 w-4', iconClassName)} />;
            case 'right':
              return <ChevronRight aria-hidden="true" className={cn('h-4 w-4', iconClassName)} />;
            case 'up':
              return <ChevronUp aria-hidden="true" className={cn('h-4 w-4', iconClassName)} />;
            default:
              return <ChevronDown aria-hidden="true" className={cn('h-4 w-4', iconClassName)} />;
          }
        },
      }}
      {...props}
    />
  );
}
