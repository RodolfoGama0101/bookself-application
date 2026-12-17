'use client';

import {
  BIBLE_WEEKDAY_OPTIONS,
  type BibleCatchUpPolicy,
  type BiblePlanSchedule,
  type BibleReadingFrequency,
} from '@bookself/shared';
import { Calendar as CalendarIcon, Minus, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatCivilDateLongPt,
  parseCivilDateLocal,
  toCivilDateIso,
} from '@/components/bible/date-utils';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

export type BibleScheduleDraftValue = Pick<
  BiblePlanSchedule,
  'startDate' | 'chaptersPerDay' | 'frequency' | 'daysOfWeek' | 'catchUpPolicy'
>;

const FREQUENCY_OPTIONS: ReadonlyArray<{ value: BibleReadingFrequency; label: string }> = [
  { value: 'daily', label: 'Todos os dias' },
  { value: 'weekdays', label: 'Segunda a sexta' },
  { value: 'weekends', label: 'Fins de semana' },
  { value: 'custom', label: 'Dias específicos' },
];

const CATCH_UP_OPTIONS: ReadonlyArray<{ value: BibleCatchUpPolicy; label: string }> = [
  { value: 'recalculate', label: 'Recalcular ritmo' },
  { value: 'keep_schedule', label: 'Manter prazo final' },
];

export interface BibleScheduleFieldsProps {
  idPrefix: string;
  value: BibleScheduleDraftValue;
  disabled?: boolean;
  columns?: 2 | 4;
  onChange: (next: BibleScheduleDraftValue) => void;
}

/**
 * Shared shadcn form controls for configuring a Bible reading schedule
 * (start date popover calendar, chapters/day stepper, frequency, catch-up, and weekdays).
 */
export function BibleScheduleFields({
  idPrefix,
  value,
  disabled = false,
  columns = 2,
  onChange,
}: BibleScheduleFieldsProps) {
  const [datePickerOpen, setDatePickerOpen] = useState(false);

  const selectedDateObj = useMemo(() => parseCivilDateLocal(value.startDate), [value.startDate]);
  const selectedDays = value.daysOfWeek?.length ? value.daysOfWeek : [1, 2, 3, 4, 5];

  return (
    <div className="space-y-3.5">
      <div
        className={cn(
          'grid gap-3.5',
          columns === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2',
        )}
      >
        <Field>
          <Label htmlFor={`${idPrefix}-start`}>Data de início</Label>
          <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
            <PopoverTrigger asChild>
              <Button
                id={`${idPrefix}-start`}
                type="button"
                variant="outline"
                disabled={disabled}
                className={cn(
                  'h-10 w-full justify-start bg-background px-3 font-normal shadow-sm hover:bg-background',
                  !selectedDateObj && 'text-muted-foreground',
                )}
              >
                <CalendarIcon
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                />
                <span className="truncate font-mono text-xs tabular-nums">
                  {selectedDateObj ? formatCivilDateLongPt(value.startDate) : 'Selecionar data'}
                </span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-2.5">
              <Calendar
                mode="single"
                selected={selectedDateObj}
                defaultMonth={selectedDateObj}
                onSelect={(date) => {
                  if (!date) return;
                  onChange({ ...value, startDate: toCivilDateIso(date) });
                  setDatePickerOpen(false);
                }}
              />
            </PopoverContent>
          </Popover>
        </Field>

        <Field>
          <Label htmlFor={`${idPrefix}-pace`}>Capítulos por dia</Label>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-10 w-10 shrink-0 bg-background"
              aria-label="Diminuir capítulos por dia"
              disabled={disabled || value.chaptersPerDay <= 1}
              onClick={() =>
                onChange({
                  ...value,
                  chaptersPerDay: Math.max(1, value.chaptersPerDay - 1),
                })
              }
            >
              <Minus aria-hidden="true" className="h-4 w-4" />
            </Button>
            <Input
              id={`${idPrefix}-pace`}
              type="number"
              min={1}
              max={30}
              disabled={disabled}
              className="text-center font-mono tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              value={value.chaptersPerDay}
              onChange={(event) => {
                const next = Number(event.target.value);
                onChange({
                  ...value,
                  chaptersPerDay: Number.isFinite(next)
                    ? Math.max(1, Math.min(30, Math.round(next)))
                    : 1,
                });
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-10 w-10 shrink-0 bg-background"
              aria-label="Aumentar capítulos por dia"
              disabled={disabled || value.chaptersPerDay >= 30}
              onClick={() =>
                onChange({
                  ...value,
                  chaptersPerDay: Math.min(30, value.chaptersPerDay + 1),
                })
              }
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </Field>

        <Field>
          <Label htmlFor={`${idPrefix}-freq`}>Frequência</Label>
          <Select
            value={value.frequency}
            disabled={disabled}
            onValueChange={(nextFreq) => {
              const freq = nextFreq as BibleReadingFrequency;
              onChange({
                ...value,
                frequency: freq,
                ...(freq === 'custom'
                  ? {
                      daysOfWeek: value.daysOfWeek?.length ? value.daysOfWeek : [1, 2, 3, 4, 5],
                    }
                  : {}),
              });
            }}
          >
            <SelectTrigger id={`${idPrefix}-freq`} className="bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FREQUENCY_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <Label htmlFor={`${idPrefix}-catchup`}>Em caso de atraso</Label>
          <Select
            value={value.catchUpPolicy}
            disabled={disabled}
            onValueChange={(nextPolicy) =>
              onChange({ ...value, catchUpPolicy: nextPolicy as BibleCatchUpPolicy })
            }
          >
            <SelectTrigger id={`${idPrefix}-catchup`} className="bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATCH_UP_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>

      {value.frequency === 'custom' ? (
        <Field>
          <Label>Dias da semana</Label>
          <ToggleGroup
            type="multiple"
            aria-label="Dias da semana para leitura"
            value={selectedDays.map(String)}
            onValueChange={(values) => {
              const next = values
                .map(Number)
                .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
                .sort((a, b) => a - b);
              if (next.length === 0) return;
              onChange({ ...value, daysOfWeek: next });
            }}
            className="gap-1.5"
          >
            {BIBLE_WEEKDAY_OPTIONS.map((option) => (
              <ToggleGroupItem
                key={option.day}
                value={String(option.day)}
                aria-label={option.label}
                disabled={disabled}
                className="h-8 border border-border bg-background px-2.5 text-xs data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {option.short}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      ) : null}
    </div>
  );
}
