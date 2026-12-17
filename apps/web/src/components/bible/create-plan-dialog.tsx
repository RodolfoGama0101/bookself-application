'use client';

import {
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  BIBLE_WEEKDAY_OPTIONS,
  type BibleCatchUpPolicy,
  type BiblePlanType,
  type BibleReadingFrequency,
  type CreateBiblePlanInput,
  createBiblePlanSchema,
  projectCompletionDate,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Calendar as CalendarIcon, Loader2, Minus, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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

const PLAN_TYPE_HINTS: Record<BiblePlanType, string> = {
  sequential: 'De Gênesis a Apocalipse na ordem tradicional.',
  chronological: 'Eventos na ordem histórica, intercalando livros e salmos.',
  free: 'Sem meta diária fixa — marque capítulos quando quiser.',
};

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

function parseCivilDateLocal(dateIso: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day);
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return undefined;
  }
  return dt;
}

function toCivilDateIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatCivilDateLongPt(dateIso: string): string {
  const dt = parseCivilDateLocal(dateIso);
  if (!dt) return dateIso;
  return dt.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatCivilDateNumericPt(dateIso: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!parts) return dateIso;
  return `${parts[3]}/${parts[2]}/${parts[1]}`;
}

export interface CreatePlanDialogProps {
  open: boolean;
  defaultStartDate: string;
  pending: boolean;
  serverError: string | null;
  onOpenChange: (open: boolean) => void;
  onClearServerError: () => void;
  onCreatePlan: (input: CreateBiblePlanInput) => Promise<boolean>;
}

export function CreatePlanDialog({
  open,
  defaultStartDate,
  pending,
  serverError,
  onOpenChange,
  onClearServerError,
  onCreatePlan,
}: CreatePlanDialogProps) {
  const [name, setName] = useState('');
  const [planType, setPlanType] = useState<BiblePlanType>('sequential');
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [chaptersPerDay, setChaptersPerDay] = useState(3);
  const [frequency, setFrequency] = useState<BibleReadingFrequency>('daily');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([1, 2, 3, 4, 5]);
  const [catchUpPolicy, setCatchUpPolicy] = useState<BibleCatchUpPolicy>('recalculate');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setDatePickerOpen(false);
      setValidationError(null);
      return;
    }
    setStartDate((prev) => prev || defaultStartDate);
  }, [defaultStartDate, open]);

  const selectedDateObj = useMemo(() => parseCivilDateLocal(startDate), [startDate]);

  const projectedEndDate = useMemo(() => {
    if (planType === 'free') return null;
    return projectCompletionDate(startDate, TOTAL_BIBLE_CHAPTERS, {
      startDate,
      chaptersPerDay,
      frequency,
      ...(frequency === 'custom' ? { daysOfWeek } : {}),
      catchUpPolicy,
      pausedAt: null,
    });
  }, [catchUpPolicy, chaptersPerDay, daysOfWeek, frequency, planType, startDate]);

  const estimatedReadingDays = Math.ceil(TOTAL_BIBLE_CHAPTERS / Math.max(1, chaptersPerDay));
  const displayedError = validationError ?? serverError;

  function clearErrors() {
    if (validationError) setValidationError(null);
    if (serverError) onClearServerError();
  }

  function resetForm() {
    setName('');
    setPlanType('sequential');
    setStartDate(defaultStartDate);
    setChaptersPerDay(3);
    setFrequency('daily');
    setDaysOfWeek([1, 2, 3, 4, 5]);
    setCatchUpPolicy('recalculate');
    setDatePickerOpen(false);
    setValidationError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    clearErrors();

    const parsed = createBiblePlanSchema.safeParse({
      name,
      planType,
      ...(planType !== 'free'
        ? {
            schedule: {
              startDate,
              chaptersPerDay: Number(chaptersPerDay),
              frequency,
              ...(frequency === 'custom' ? { daysOfWeek } : {}),
              catchUpPolicy,
              pausedAt: null,
            },
          }
        : {}),
    });

    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Verifique os dados do plano.');
      return;
    }

    const ok = await onCreatePlan(parsed.data);
    if (ok) {
      resetForm();
      onOpenChange(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (pending && !next) return;
        if (!next) {
          clearErrors();
          setDatePickerOpen(false);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent
        closeDisabled={pending}
        aria-busy={pending || undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          nameInputRef.current?.focus();
        }}
        onInteractOutside={(event) => {
          if (pending) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Novo ciclo de leitura ({BIBLE_TRANSLATION.code})</DialogTitle>
          <DialogDescription>
            Defina o estilo e o ritmo para acompanhar os 1.189 capítulos com histórico separado.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Field>
            <Label htmlFor="plan-name">Nome do plano</Label>
            <Input
              ref={nameInputRef}
              id="plan-name"
              placeholder="Ex: Leitura ARC 2026"
              value={name}
              disabled={pending}
              onChange={(event) => {
                clearErrors();
                setName(event.target.value);
              }}
            />
          </Field>

          <Field>
            <Label htmlFor="plan-type">Estilo</Label>
            <Select
              value={planType}
              disabled={pending}
              onValueChange={(value) => {
                clearErrors();
                setPlanType(value as BiblePlanType);
              }}
            >
              <SelectTrigger id="plan-type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.entries(BIBLE_PLAN_TYPE_LABELS) as Array<[BiblePlanType, string]>).map(
                  ([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ),
                )}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{PLAN_TYPE_HINTS[planType]}</p>
          </Field>

          {planType !== 'free' ? (
            <div className="space-y-3.5 rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="new-plan-start">Data de início</Label>
                  <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="new-plan-start"
                        type="button"
                        variant="outline"
                        disabled={pending}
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
                          {selectedDateObj ? formatCivilDateLongPt(startDate) : 'Selecionar data'}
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
                          clearErrors();
                          setStartDate(toCivilDateIso(date));
                          setDatePickerOpen(false);
                        }}
                      />
                    </PopoverContent>
                  </Popover>
                </Field>

                <Field>
                  <Label htmlFor="new-plan-pace">Capítulos por dia</Label>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 shrink-0 bg-background"
                      aria-label="Diminuir capítulos por dia"
                      disabled={pending || chaptersPerDay <= 1}
                      onClick={() => {
                        clearErrors();
                        setChaptersPerDay((prev) => Math.max(1, prev - 1));
                      }}
                    >
                      <Minus aria-hidden="true" className="h-4 w-4" />
                    </Button>
                    <Input
                      id="new-plan-pace"
                      type="number"
                      min={1}
                      max={30}
                      disabled={pending}
                      className="text-center font-mono tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      value={chaptersPerDay}
                      onChange={(event) => {
                        clearErrors();
                        const next = Number(event.target.value);
                        setChaptersPerDay(
                          Number.isFinite(next) ? Math.max(1, Math.min(30, Math.round(next))) : 1,
                        );
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-10 w-10 shrink-0 bg-background"
                      aria-label="Aumentar capítulos por dia"
                      disabled={pending || chaptersPerDay >= 30}
                      onClick={() => {
                        clearErrors();
                        setChaptersPerDay((prev) => Math.min(30, prev + 1));
                      }}
                    >
                      <Plus aria-hidden="true" className="h-4 w-4" />
                    </Button>
                  </div>
                </Field>

                <Field>
                  <Label htmlFor="new-plan-freq">Frequência</Label>
                  <Select
                    value={frequency}
                    disabled={pending}
                    onValueChange={(value) => {
                      clearErrors();
                      setFrequency(value as BibleReadingFrequency);
                    }}
                  >
                    <SelectTrigger id="new-plan-freq" className="bg-background">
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
                  <Label htmlFor="new-plan-catchup">Em caso de atraso</Label>
                  <Select
                    value={catchUpPolicy}
                    disabled={pending}
                    onValueChange={(value) => {
                      clearErrors();
                      setCatchUpPolicy(value as BibleCatchUpPolicy);
                    }}
                  >
                    <SelectTrigger id="new-plan-catchup" className="bg-background">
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

              {frequency === 'custom' ? (
                <Field>
                  <Label>Dias da semana</Label>
                  <ToggleGroup
                    type="multiple"
                    aria-label="Dias da semana para leitura"
                    value={daysOfWeek.map(String)}
                    onValueChange={(values) => {
                      const next = values
                        .map(Number)
                        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
                        .sort((a, b) => a - b);
                      if (next.length === 0) return;
                      clearErrors();
                      setDaysOfWeek(next);
                    }}
                    className="gap-1.5"
                  >
                    {BIBLE_WEEKDAY_OPTIONS.map((option) => (
                      <ToggleGroupItem
                        key={option.day}
                        value={String(option.day)}
                        aria-label={option.label}
                        disabled={pending}
                        className="h-8 border border-border bg-background px-2.5 text-xs data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                      >
                        {option.short}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </Field>
              ) : null}

              <p className="border-t border-border/60 pt-2.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                Previsão: {estimatedReadingDays} {estimatedReadingDays === 1 ? 'dia' : 'dias'} de
                leitura
                {projectedEndDate
                  ? ` · término em ${formatCivilDateNumericPt(projectedEndDate)}`
                  : ''}
              </p>
            </div>
          ) : null}

          {displayedError ? <Alert tone="error">{displayedError}</Alert> : null}

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? (
                <>
                  <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                  <span>Criando...</span>
                </>
              ) : (
                'Criar plano'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
