'use client';

import {
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  type BibleCatchUpPolicy,
  type BiblePlanType,
  type BibleReadingFrequency,
  type CreateBiblePlanInput,
  createBiblePlanSchema,
  projectCompletionDate,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatCivilDateNumericPt } from '@/components/bible/date-utils';
import {
  BibleScheduleFields,
  type BibleScheduleDraftValue,
} from '@/components/bible/schedule-fields';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const PLAN_TYPE_HINTS: Record<BiblePlanType, string> = {
  sequential: 'De Gênesis a Apocalipse na ordem tradicional.',
  chronological: 'Eventos na ordem histórica, intercalando livros e salmos.',
  free: 'Sem meta diária fixa — marque capítulos quando quiser.',
};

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
  const [validationError, setValidationError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setValidationError(null);
      return;
    }
    setStartDate((prev) => prev || defaultStartDate);
  }, [defaultStartDate, open]);

  const scheduleValue: BibleScheduleDraftValue = useMemo(
    () => ({
      startDate,
      chaptersPerDay,
      frequency,
      daysOfWeek,
      catchUpPolicy,
    }),
    [catchUpPolicy, chaptersPerDay, daysOfWeek, frequency, startDate],
  );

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
    setValidationError(null);
  }

  function handleScheduleChange(next: BibleScheduleDraftValue) {
    clearErrors();
    setStartDate(next.startDate);
    setChaptersPerDay(next.chaptersPerDay);
    setFrequency(next.frequency);
    if (next.daysOfWeek) setDaysOfWeek(next.daysOfWeek);
    setCatchUpPolicy(next.catchUpPolicy);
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
              <BibleScheduleFields
                idPrefix="new-plan"
                value={scheduleValue}
                disabled={pending}
                columns={2}
                onChange={handleScheduleChange}
              />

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
