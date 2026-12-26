'use client';

import {
  type BiblePlanSchedule,
  type BibleReadingGuidance,
  formatShortCivilDatePt,
  realignScheduleToToday,
  shiftScheduleForResume,
} from '@bookself/shared';
import { Calendar, ChevronRight, Loader2, Pause, Play, RotateCcw } from 'lucide-react';
import { formatCivilDateNumericPt } from '@/components/bible/date-utils';
import { BibleScheduleFields } from '@/components/bible/schedule-fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface BibleScheduleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planCompletedCount: number;
  guidance: BibleReadingGuidance;
  draft: BiblePlanSchedule;
  isDirty: boolean;
  todayIso: string;
  remainingChapters: number;
  estimatedDays: number;
  projectedEndDate: string | null;
  pending: boolean;
  onChangeDraft: (next: BiblePlanSchedule) => void;
  onDiscard: () => void;
  onSave: (
    nextSchedule: BiblePlanSchedule,
    successMessage: string,
    closeOnSuccess: boolean,
  ) => void;
  onJumpToChapter: (bookCode: string, chapter: number) => void;
}

export function BibleScheduleDialog({
  open,
  onOpenChange,
  planCompletedCount,
  guidance,
  draft,
  isDirty,
  todayIso,
  remainingChapters,
  estimatedDays,
  projectedEndDate,
  pending,
  onChangeDraft,
  onDiscard,
  onSave,
  onJumpToChapter,
}: BibleScheduleDialogProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
            >
              <Calendar className="h-4 w-4" />
            </span>
            <DialogTitle>Calendário e ritmo do ciclo</DialogTitle>
            {isDirty ? <Badge variant="warning">Alterações não salvas</Badge> : null}
          </div>
          <DialogDescription>
            Ajuste capítulos por dia, frequência semanal ou realinhe o cronograma sem perder o que
            já foi lido.
          </DialogDescription>
        </DialogHeader>

        <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
          {guidance.upcomingDays.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-foreground">Próximos dias de leitura</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {guidance.upcomingDays.map((day) => {
                  const firstGroup = day.groups[0];
                  const firstChapter = firstGroup?.chapters[0];
                  return (
                    <Button
                      variant="ghost"
                      size="bare"
                      key={day.date}
                      type="button"
                      onClick={() => {
                        if (firstGroup && firstChapter) {
                          onOpenChange(false);
                          onJumpToChapter(firstGroup.bookCode, firstChapter);
                        }
                      }}
                      className="group flex flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-subtle/40 px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-secondary/50"
                    >
                      <span className="flex w-full items-center justify-between gap-1 font-metric text-[11px] font-semibold tabular-nums text-muted-foreground">
                        <span>
                          {day.date === todayIso
                            ? `Hoje (${formatShortCivilDatePt(day.date)})`
                            : formatShortCivilDatePt(day.date)}
                        </span>
                        <ChevronRight
                          aria-hidden="true"
                          className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100"
                        />
                      </span>
                      <span className="line-clamp-1 text-xs font-medium text-foreground">
                        {day.summaryLabel}
                      </span>
                      <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                        {day.chapterCount} {day.chapterCount === 1 ? 'capítulo' : 'capítulos'}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-4 rounded-xl border border-border/80 bg-surface-subtle/30 p-4">
            <BibleScheduleFields
              idPrefix="sched"
              columns={2}
              value={draft}
              disabled={pending}
              onChange={(next) =>
                onChangeDraft({
                  ...draft,
                  ...next,
                })
              }
            />

            {remainingChapters > 0 ? (
              <p className="font-metric text-xs tabular-nums text-muted-foreground">
                Previsão restante:{' '}
                <strong className="text-foreground">
                  {estimatedDays} {estimatedDays === 1 ? 'dia' : 'dias'}
                </strong>{' '}
                de leitura ({remainingChapters} {remainingChapters === 1 ? 'capítulo' : 'capítulos'}
                )
                {projectedEndDate
                  ? ` · término em ${formatCivilDateNumericPt(projectedEndDate)}`
                  : ''}
              </p>
            ) : null}
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
          <div className="flex flex-wrap items-center gap-2">
            {draft.pausedAt ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  onSave(
                    shiftScheduleForResume(draft, todayIso),
                    'Calendário retomado e ajustado para hoje.',
                    true,
                  )
                }
              >
                <Play aria-hidden="true" className="h-3.5 w-3.5" />
                Retomar
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  onSave(
                    { ...draft, pausedAt: todayIso },
                    'Calendário pausado. Seu progresso foi preservado.',
                    true,
                  )
                }
              >
                <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                Pausar plano
              </Button>
            )}

            {guidance.behindChapters > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() =>
                  onSave(
                    realignScheduleToToday(draft, planCompletedCount, todayIso),
                    'Início realinhado para zerar atrasos mantendo os capítulos já lidos.',
                    true,
                  )
                }
              >
                <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                Zerar atraso
              </Button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {isDirty ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={onDiscard}
              >
                Descartar
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => onOpenChange(false)}
              >
                Fechar
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={pending}
              onClick={() => onSave(draft, 'Calendário e ritmo do plano salvos.', true)}
            >
              {pending ? (
                <>
                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                'Salvar calendário'
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
