'use client';

import {
  extractApiErrorMessage,
  READING_GOAL_PERIOD_LABELS,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  upsertReadingGoalSchema,
} from '@bookself/shared';
import { BookOpen, Library, Minus, Plus, Sparkles, Target, Timer } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';

export interface ReadingGoalSnapshot {
  metric: ReadingGoalMetric;
  period: ReadingGoalPeriod;
  target: number;
  active: boolean;
}

export interface ReadingGoalDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingGoal: ReadingGoalSnapshot | null;
  currentPagesInPeriod?: number;
  onSave: (input: ReadingGoalSnapshot) => Promise<void>;
}

const METRIC_OPTIONS: ReadonlyArray<{
  value: ReadingGoalMetric;
  label: string;
  hint: string;
  unitSingular: string;
  unitPlural: string;
  icon: typeof BookOpen;
}> = [
  {
    value: 'pages',
    label: 'Páginas',
    hint: 'Volume de leitura',
    unitSingular: 'página',
    unitPlural: 'páginas',
    icon: BookOpen,
  },
  {
    value: 'sessions',
    label: 'Sessões',
    hint: 'Frequência e hábito',
    unitSingular: 'sessão',
    unitPlural: 'sessões',
    icon: Timer,
  },
  {
    value: 'books_completed',
    label: 'Livros',
    hint: 'Obras concluídas',
    unitSingular: 'livro',
    unitPlural: 'livros',
    icon: Library,
  },
];

const PERIOD_OPTIONS: ReadonlyArray<{ value: ReadingGoalPeriod; label: string }> = [
  { value: 'daily', label: READING_GOAL_PERIOD_LABELS.daily },
  { value: 'weekly', label: READING_GOAL_PERIOD_LABELS.weekly },
  { value: 'monthly', label: READING_GOAL_PERIOD_LABELS.monthly },
];

const PRESETS: Record<ReadingGoalMetric, Record<ReadingGoalPeriod, readonly number[]>> = {
  pages: {
    daily: [15, 30, 50, 100],
    weekly: [70, 150, 250, 500],
    monthly: [300, 600, 1000, 1500],
  },
  sessions: {
    daily: [1, 2, 3, 4],
    weekly: [3, 5, 7, 10],
    monthly: [10, 20, 25, 30],
  },
  books_completed: {
    daily: [1, 2, 3],
    weekly: [1, 2, 3, 4],
    monthly: [1, 2, 4, 6],
  },
};

function getStepForGoal(metric: ReadingGoalMetric, period: ReadingGoalPeriod): number {
  if (metric === 'pages') {
    if (period === 'daily') return 5;
    if (period === 'weekly') return 25;
    return 50;
  }
  if (metric === 'sessions' && period === 'monthly') return 5;
  return 1;
}

function formatEquivalence(
  metric: ReadingGoalMetric,
  period: ReadingGoalPeriod,
  rawTarget: number,
): string | null {
  if (!Number.isFinite(rawTarget) || rawTarget <= 0) return null;
  const meta = METRIC_OPTIONS.find((item) => item.value === metric);
  const unit = (val: number) => (val === 1 ? (meta?.unitSingular ?? '') : (meta?.unitPlural ?? ''));

  if (period === 'daily') {
    const perWeek = Math.round(rawTarget * 7);
    const perMonth = Math.round(rawTarget * 30);
    return `Equivale a ~${perWeek.toLocaleString('pt-BR')} ${unit(perWeek)}/semana · ~${perMonth.toLocaleString('pt-BR')} ${unit(perMonth)}/mês`;
  }
  if (period === 'weekly') {
    const perDay = Number((rawTarget / 7).toFixed(rawTarget < 7 ? 1 : 0));
    const perYear = Math.round(rawTarget * 52);
    return `Equivale a ~${perDay.toLocaleString('pt-BR')} ${unit(perDay)}/dia · ~${perYear.toLocaleString('pt-BR')} ${unit(perYear)}/ano`;
  }
  const perWeek = Number((rawTarget / 4.33).toFixed(rawTarget < 8 ? 1 : 0));
  const perYear = Math.round(rawTarget * 12);
  return `Equivale a ~${perWeek.toLocaleString('pt-BR')} ${unit(perWeek)}/semana · ~${perYear.toLocaleString('pt-BR')} ${unit(perYear)}/ano`;
}

export function ReadingGoalDialog({
  open,
  onOpenChange,
  existingGoal,
  currentPagesInPeriod,
  onSave,
}: ReadingGoalDialogProps) {
  const [metric, setMetric] = useState<ReadingGoalMetric>(existingGoal?.metric ?? 'pages');
  const [period, setPeriod] = useState<ReadingGoalPeriod>(existingGoal?.period ?? 'weekly');
  const [targetInput, setTargetInput] = useState(String(existingGoal?.target ?? 150));
  const [active, setActive] = useState(existingGoal?.active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMetric(existingGoal?.metric ?? 'pages');
    setPeriod(existingGoal?.period ?? 'weekly');
    setTargetInput(String(existingGoal?.target ?? 150));
    setActive(existingGoal?.active ?? true);
    setError(null);
  }, [existingGoal, open]);

  const metricMeta = useMemo(
    () => METRIC_OPTIONS.find((item) => item.value === metric) ?? METRIC_OPTIONS[0]!,
    [metric],
  );
  const presets = PRESETS[metric][period];
  const step = getStepForGoal(metric, period);
  const parsedTarget = Number(targetInput);
  const equivalence = useMemo(
    () => formatEquivalence(metric, period, parsedTarget),
    [metric, parsedTarget, period],
  );

  function handleSelectMetric(nextMetric: ReadingGoalMetric) {
    setMetric(nextMetric);
    const nextPresets = PRESETS[nextMetric][period];
    const current = Number(targetInput);
    const min = nextPresets[0] ?? 1;
    const max = (nextPresets[nextPresets.length - 1] ?? 100) * 3;
    if (!Number.isFinite(current) || current < min || current > max) {
      setTargetInput(String(nextPresets[1] ?? nextPresets[0] ?? 1));
    }
  }

  function handleSelectPeriod(nextPeriod: ReadingGoalPeriod) {
    setPeriod(nextPeriod);
    const nextPresets = PRESETS[metric][nextPeriod];
    const current = Number(targetInput);
    const min = nextPresets[0] ?? 1;
    const max = (nextPresets[nextPresets.length - 1] ?? 100) * 3;
    if (!Number.isFinite(current) || current < min || current > max) {
      setTargetInput(String(nextPresets[1] ?? nextPresets[0] ?? 1));
    }
  }

  function adjustTarget(delta: number) {
    const base = Number.isFinite(parsedTarget) ? parsedTarget : step;
    const next = Math.max(1, Math.min(50000, Math.round(base + delta)));
    setTargetInput(String(next));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const parsed = upsertReadingGoalSchema.safeParse({
      metric,
      period,
      target: Number(targetInput),
      active,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Informe um valor válido para a meta.');
      return;
    }

    setPending(true);
    try {
      await onSave(parsed.data);
      onOpenChange(false);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível salvar a meta de leitura.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-success-subtle text-success-foreground"
            >
              <Target className="h-4 w-4" />
            </span>
            <DialogTitle>{existingGoal ? 'Editar meta de leitura' : 'Definir meta'}</DialogTitle>
          </div>
          <DialogDescription>
            Escolha o que deseja acompanhar e ajuste um ritmo confortável para o seu dia a dia.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
          {/* 1. Metric visual cards */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">
              O que você quer acompanhar?
            </Label>
            <ToggleGroup
              type="single"
              aria-label="Métrica da meta"
              value={metric}
              onValueChange={(value) => {
                if (value) handleSelectMetric(value as ReadingGoalMetric);
              }}
              className="grid grid-cols-3 gap-2"
            >
              {METRIC_OPTIONS.map(({ value, label, hint, icon: Icon }) => {
                const selected = metric === value;
                return (
                  <ToggleGroupItem
                    key={value}
                    value={value}
                    className={cn(
                      'flex h-auto min-h-[76px] flex-col items-start justify-between gap-1.5 rounded-xl border p-3 text-left transition-colors',
                      selected
                        ? 'border-primary bg-accent/60 text-foreground data-[state=on]:border-primary data-[state=on]:bg-accent/60 data-[state=on]:text-foreground data-[state=on]:ring-0 data-[state=on]:shadow-none'
                        : 'border-border bg-card text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                    )}
                  >
                    <Icon
                      aria-hidden="true"
                      className={cn('h-4 w-4', selected ? 'text-primary' : 'text-muted-foreground')}
                    />
                    <span className="space-y-0.5">
                      <span className="block text-xs font-semibold leading-tight text-foreground">
                        {label}
                      </span>
                      <span className="hidden text-[11px] font-normal leading-tight text-muted-foreground sm:block">
                        {hint}
                      </span>
                    </span>
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
          </div>

          {/* 2. Period segmented control */}
          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Periodicidade</Label>
            <ToggleGroup
              type="single"
              aria-label="Periodicidade da meta"
              value={period}
              onValueChange={(value) => {
                if (value) handleSelectPeriod(value as ReadingGoalPeriod);
              }}
              className="grid grid-cols-3 gap-1 rounded-lg bg-surface-subtle p-1"
            >
              {PERIOD_OPTIONS.map((option) => (
                <ToggleGroupItem
                  key={option.value}
                  value={option.value}
                  className="h-9 rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-foreground data-[state=on]:shadow-sm data-[state=on]:ring-0"
                >
                  {option.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>

          {/* 3. Target stepper + quick presets */}
          <div className="space-y-2.5">
            <Label
              htmlFor="goal-modal-target"
              className="text-xs font-medium text-muted-foreground"
            >
              Meta ({metricMeta.unitPlural} por{' '}
              {period === 'daily' ? 'dia' : period === 'weekly' ? 'semana' : 'mês'})
            </Label>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label={`Diminuir em ${step} ${metricMeta.unitPlural}`}
                disabled={pending || parsedTarget <= 1}
                onClick={() => adjustTarget(-step)}
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </Button>

              <div className="relative flex-1">
                <Input
                  id="goal-modal-target"
                  type="number"
                  min={1}
                  max={50000}
                  disabled={pending}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  className="h-11 px-20 text-center font-metric text-lg font-semibold tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                  {parsedTarget === 1 ? metricMeta.unitSingular : metricMeta.unitPlural}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 shrink-0"
                aria-label={`Aumentar em ${step} ${metricMeta.unitPlural}`}
                disabled={pending || parsedTarget >= 50000}
                onClick={() => adjustTarget(step)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="mr-1 text-[11px] text-muted-foreground">Sugestões:</span>
              {presets.map((preset) => {
                const isSelected = parsedTarget === preset;
                return (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant={isSelected ? 'default' : 'outline'}
                    disabled={pending}
                    onClick={() => setTargetInput(String(preset))}
                    className="h-7 rounded-full px-3 font-metric text-xs tabular-nums"
                  >
                    {preset.toLocaleString('pt-BR')}
                  </Button>
                );
              })}
            </div>
          </div>

          {/* 4. Smart pace equivalence preview */}
          {equivalence ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-surface-subtle/60 px-3.5 py-3">
              <Sparkles aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-success" />
              <div className="space-y-0.5 text-xs">
                <p className="font-medium text-foreground">{equivalence}</p>
                {metric === 'pages' &&
                typeof currentPagesInPeriod === 'number' &&
                currentPagesInPeriod > 0 ? (
                  <p className="font-metric text-muted-foreground tabular-nums">
                    No período selecionado você já registrou{' '}
                    <strong className="text-foreground">
                      {currentPagesInPeriod.toLocaleString('pt-BR')} páginas
                    </strong>
                    .
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    O progresso é atualizado automaticamente ao registrar leituras.
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {/* 5. Active toggle */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border/70 px-3.5 py-3">
            <div className="min-w-0 space-y-0.5">
              <Label htmlFor="goal-modal-active" className="cursor-pointer text-sm font-medium">
                Meta ativa
              </Label>
              <p className="text-xs text-muted-foreground">
                Pause quando quiser sem perder o valor configurado.
              </p>
            </div>
            <Switch
              id="goal-modal-active"
              checked={active}
              disabled={pending}
              onCheckedChange={setActive}
            />
          </div>

          {error ? <Alert tone="error">{error}</Alert> : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Salvando…' : 'Salvar meta'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
