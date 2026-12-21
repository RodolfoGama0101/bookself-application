'use client';

import { Calendar as CalendarIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  formatCivilDateLongPt,
  formatCivilDateNumericPt,
  parseCivilDateLocal,
  toCivilDateIso,
} from '@/lib/civil-date';
import { cn } from '@/lib/utils';

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (nextIso: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  className?: string;
  format?: 'long' | 'numeric';
  align?: 'start' | 'center' | 'end';
}

export function DatePicker({
  id,
  value,
  onChange,
  placeholder = 'Selecionar data',
  ariaLabel,
  disabled = false,
  className,
  format = 'long',
  align = 'start',
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selectedDate = useMemo(() => parseCivilDateLocal(value), [value]);

  const formattedLabel = useMemo(() => {
    if (!selectedDate) return null;
    return format === 'numeric' ? formatCivilDateNumericPt(value) : formatCivilDateLongPt(value);
  }, [format, selectedDate, value]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'h-10 w-full justify-start bg-background px-3 font-normal shadow-sm hover:bg-background',
            !selectedDate && 'text-muted-foreground',
            className,
          )}
        >
          <CalendarIcon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="truncate font-mono text-xs tabular-nums">
            {formattedLabel ?? placeholder}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-auto p-2.5">
        <Calendar
          mode="single"
          selected={selectedDate}
          defaultMonth={selectedDate}
          onSelect={(date) => {
            if (!date) return;
            onChange(toCivilDateIso(date));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
