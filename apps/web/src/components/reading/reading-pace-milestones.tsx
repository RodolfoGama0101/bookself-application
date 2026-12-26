'use client';

import type { ReadingMilestone } from '@bookself/shared';
import {
  BarChart3,
  BookOpen,
  Flame,
  Layers,
  Sparkles,
  Timer,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface WeeklyEntry {
  weekStart: string;
  label: string;
  pagesRead: number;
  sessionsCount: number;
}

interface ReadingPaceMilestonesProps {
  from: string;
  to: string;
  weeklyStats: {
    weeks: WeeklyEntry[];
    maxPages: number;
    avgPagesPerDay: number;
  };
  previousDeltaPages: number | null;
  milestones: ReadingMilestone[];
  unlockedMilestonesCount: number;
}

function renderMilestoneIcon(icon: ReadingMilestone['icon']) {
  switch (icon) {
    case 'flame':
      return <Flame className="h-4 w-4" />;
    case 'bible':
      return <BookOpen className="h-4 w-4" />;
    case 'pages':
      return <Sparkles className="h-4 w-4" />;
    case 'multimedia':
      return <Layers className="h-4 w-4" />;
    case 'timer':
      return <Timer className="h-4 w-4" />;
  }
}

export function ReadingPaceMilestones({
  from,
  to,
  weeklyStats,
  previousDeltaPages,
  milestones,
  unlockedMilestonesCount,
}: ReadingPaceMilestonesProps) {
  return (
    <section aria-label="Ritmo semanal e marcos de leitura" className="grid gap-5 lg:grid-cols-2">
      <Card className="flex flex-col justify-between">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-success" aria-hidden="true" />
            <CardTitle className="text-base font-semibold">
              Ritmo semanal — páginas por semana
            </CardTitle>
          </div>
          <CardDescription>
            {from} a {to}
          </CardDescription>
        </CardHeader>

        <CardContent className="flex flex-1 flex-col justify-between gap-4">
          {weeklyStats.weeks.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Sem dados no intervalo selecionado.
            </p>
          ) : (
            <div className="flex h-44 items-end justify-between gap-2.5 px-1 pt-4">
              {weeklyStats.weeks.map((week, idx) => {
                const isLatest = idx === weeklyStats.weeks.length - 1;
                const pct = Math.max(
                  week.pagesRead !== 0 ? 8 : 2,
                  Math.round((Math.abs(week.pagesRead) / weeklyStats.maxPages) * 100),
                );
                return (
                  <div
                    key={week.weekStart}
                    className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                    title={`${week.label}: ${week.pagesRead} pág. · ${week.sessionsCount} sessões`}
                  >
                    <span
                      className={cn(
                        'font-metric text-[11px]',
                        isLatest ? 'font-semibold text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {week.pagesRead}
                    </span>
                    <div className="flex h-28 w-full items-end justify-center">
                      <div
                        className={cn(
                          'w-full max-w-[32px] rounded-t-md transition-colors',
                          week.pagesRead < 0
                            ? 'bg-warning/80'
                            : isLatest
                              ? 'bg-success'
                              : 'bg-success/65 hover:bg-success',
                        )}
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                    <span
                      className={cn(
                        'truncate font-metric text-[10px]',
                        isLatest ? 'font-semibold text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {isLatest ? 'Atual' : `S${idx + 1}`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5 font-metric text-xs text-foreground">
            <span>
              Média: <strong>{weeklyStats.avgPagesPerDay} págs/dia</strong>
            </span>
            {previousDeltaPages !== null ? (
              <Badge
                variant={previousDeltaPages >= 0 ? 'success' : 'warning'}
                className="gap-1 font-metric"
              >
                {previousDeltaPages >= 0 ? (
                  <TrendingUp className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <TrendingDown className="h-3 w-3" aria-hidden="true" />
                )}
                {previousDeltaPages >= 0 ? `+${previousDeltaPages}` : previousDeltaPages} pág. vs
                anterior
              </Badge>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card className="h-fit">
        <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
          <CardTitle className="text-base font-semibold">Marcos de leitura</CardTitle>
          <span className="font-metric text-xs text-muted-foreground">
            {unlockedMilestonesCount}/{milestones.length} conquistas
          </span>
        </CardHeader>

        <CardContent className="space-y-2.5">
          {milestones.map((milestone) => (
            <div
              key={milestone.id}
              className={cn(
                'flex items-center gap-3 rounded-xl border p-3 transition-colors',
                milestone.unlocked
                  ? 'border-border bg-surface-subtle/60'
                  : 'border-border/60 bg-card opacity-75',
              )}
            >
              <div
                className={cn(
                  'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                  !milestone.unlocked
                    ? 'bg-muted text-muted-foreground'
                    : milestone.tone === 'success'
                      ? 'bg-success text-white dark:text-[#09090B]'
                      : 'bg-secondary text-foreground',
                )}
                aria-hidden="true"
              >
                {renderMilestoneIcon(milestone.icon)}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-foreground">
                    {milestone.title}
                  </p>
                  <Badge
                    variant={milestone.unlocked ? 'success' : 'muted'}
                    className="shrink-0 font-metric text-[10px]"
                  >
                    {milestone.progressLabel}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">{milestone.description}</p>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
