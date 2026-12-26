'use client';

import { formatShortCivilDatePt } from '@bookself/shared';
import { BarChart3 } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';

interface BibleActivitySnapshot {
  month: string;
  days: Record<string, number>;
  totalChaptersInMonth: number;
  currentStreakDays: number;
  longestStreakDays: number;
}

interface BibleMonthlyHistoryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  planName: string;
  activity: BibleActivitySnapshot | null;
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
  onRetry: () => void;
}

function formatMonthLabelPt(monthIso: string): string {
  const [year, month] = monthIso.split('-').map(Number);
  if (!year || !month) return monthIso;
  const dt = new Date(Date.UTC(year, month - 1, 1));
  const label = dt.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function BibleMonthlyHistoryDialog({
  open,
  onOpenChange,
  planName,
  activity,
  status,
  error,
  onRetry,
}: BibleMonthlyHistoryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
            >
              <BarChart3 className="h-4 w-4" />
            </span>
            <DialogTitle>Histórico mensal de leitura</DialogTitle>
          </div>
          <DialogDescription>
            {activity?.month
              ? `${planName} · ${formatMonthLabelPt(activity.month)}`
              : `Acompanhe o volume diário lido em ${planName}.`}
          </DialogDescription>
        </DialogHeader>

        {status === 'loading' ? (
          <div className="space-y-3" aria-busy="true">
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
              <Skeleton className="h-16 rounded-xl" />
            </div>
            <Skeleton className="h-28 w-full rounded-xl" />
          </div>
        ) : status === 'error' ? (
          <Alert tone="error">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <span>{error ?? 'Não foi possível carregar o histórico mensal.'}</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full shrink-0 bg-card sm:w-auto"
                onClick={onRetry}
              >
                Tentar novamente
              </Button>
            </div>
          </Alert>
        ) : activity && Object.keys(activity.days).length > 0 ? (
          (() => {
            const sortedDays = Object.entries(activity.days).sort(([a], [b]) => b.localeCompare(a));
            const maxChapters = Math.max(...sortedDays.map(([, count]) => count), 1);
            return (
              <div className="space-y-4">
                <div className="grid grid-cols-3 divide-x divide-border/80 rounded-xl border border-border/80 bg-surface-subtle/50">
                  <div className="px-3 py-2.5 text-center">
                    <p className="text-[11px] font-medium text-muted-foreground">No mês</p>
                    <p className="font-metric mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                      {activity.totalChaptersInMonth}
                    </p>
                    <p className="text-[10px] text-muted-foreground">capítulos</p>
                  </div>
                  <div className="px-3 py-2.5 text-center">
                    <p className="text-[11px] font-medium text-muted-foreground">Sequência</p>
                    <p className="font-metric mt-0.5 text-lg font-semibold text-success tabular-nums">
                      {activity.currentStreakDays}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {activity.currentStreakDays === 1 ? 'dia' : 'dias'}
                    </p>
                  </div>
                  <div className="px-3 py-2.5 text-center">
                    <p className="text-[11px] font-medium text-muted-foreground">Recorde</p>
                    <p className="font-metric mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                      {activity.longestStreakDays}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      {activity.longestStreakDays === 1 ? 'dia' : 'dias'}
                    </p>
                  </div>
                </div>

                <div className="scrollbar-thin max-h-64 space-y-2 overflow-y-auto overscroll-contain pr-1">
                  {sortedDays.map(([day, count]) => {
                    const widthPct = Math.max(8, Math.round((count / maxChapters) * 100));
                    return (
                      <div key={day} className="flex items-center gap-3 text-xs">
                        <span className="font-metric w-12 shrink-0 text-muted-foreground tabular-nums">
                          {formatShortCivilDatePt(day)}
                        </span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-success/80 transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                        <span className="font-metric w-16 shrink-0 text-right font-medium text-foreground tabular-nums">
                          {count} {count === 1 ? 'cap.' : 'caps.'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        ) : (
          <p className="rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-8 text-center text-xs text-muted-foreground">
            Nenhuma leitura registrada neste mês para o plano selecionado.
          </p>
        )}

        <DialogFooter>
          <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
