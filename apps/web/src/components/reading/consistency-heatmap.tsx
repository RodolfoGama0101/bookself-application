'use client';

import {
  buildReadingHeatmapWeeks,
  type ReadingDailyPointData,
  type ReadingHeatmapLevel,
} from '@bookself/shared';
import { Flame } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const LEVEL_CLASSES: Record<ReadingHeatmapLevel, string> = {
  0: 'bg-muted/80',
  1: 'bg-[#BBF7D0] dark:bg-[#14532D]',
  2: 'bg-[#86EFAC] dark:bg-[#166534]',
  3: 'bg-[#22C55E] dark:bg-[#15803D]',
  4: 'bg-[#15803D] dark:bg-[#4ADE80]',
};

const WEEKDAY_LABELS = ['Seg', '', 'Qua', '', 'Sex', '', ''] as const;

export interface ConsistencyHeatmapProps {
  daily: readonly ReadingDailyPointData[];
  todayStr: string;
  loading?: boolean;
}

export function ConsistencyHeatmap({ daily, todayStr, loading = false }: ConsistencyHeatmapProps) {
  const heatmap = useMemo(() => buildReadingHeatmapWeeks(daily, todayStr, 52), [daily, todayStr]);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const monthByWeek = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of heatmap.monthLabels) {
      map.set(item.weekIndex, item.label);
    }
    return map;
  }, [heatmap.monthLabels]);

  const yearLabel = todayStr.slice(0, 4);

  return (
    <Card className="flex flex-col justify-between">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
        <div className="space-y-1">
          <CardTitle className="text-base font-semibold">
            Calendário de constância ({yearLabel})
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {selectedLabel ?? 'Toque, passe o cursor ou foque em um dia para ver os detalhes.'}
          </p>
        </div>

        <div
          className="flex items-center gap-1.5 font-metric text-[11px] text-muted-foreground"
          aria-label="Legenda de intensidade"
        >
          <span>Menos</span>
          {([0, 1, 2, 3, 4] as const).map((level) => (
            <span
              key={level}
              className={cn('h-3 w-3 rounded-[3px]', LEVEL_CLASSES[level])}
              aria-hidden="true"
            />
          ))}
          <span>Mais</span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {loading && daily.length === 0 ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : (
          <div className="scrollbar-thin overflow-x-auto pb-1">
            <div className="inline-flex min-w-[660px] flex-col gap-1.5">
              {/* Month row */}
              <div className="flex items-center gap-1 pl-8">
                {heatmap.weeks.map((week) => {
                  const monthLabel = monthByWeek.get(week.weekIndex) ?? '';
                  return (
                    <span
                      key={week.weekIndex}
                      className="w-3 shrink-0 font-metric text-[10px] leading-none text-muted-foreground"
                    >
                      {monthLabel}
                    </span>
                  );
                })}
              </div>

              {/* Weekday labels + 52x7 grid */}
              <div className="flex items-start gap-2">
                <div className="grid grid-rows-7 gap-1 pt-0.5">
                  {WEEKDAY_LABELS.map((dayLabel, idx) => (
                    <span
                      key={idx}
                      className="flex h-3 w-6 items-center font-metric text-[10px] leading-none text-muted-foreground"
                    >
                      {dayLabel}
                    </span>
                  ))}
                </div>

                <div
                  className="grid grid-flow-col grid-rows-7 gap-1"
                  role="grid"
                  aria-label="Mapa de calor anual de constância na leitura"
                >
                  {heatmap.weeks.flatMap((week) =>
                    week.days.map((cell) =>
                      cell.inRange ? (
                        <Button
                          key={cell.date}
                          type="button"
                          variant="ghost"
                          size="bare"
                          title={cell.label}
                          aria-label={cell.label}
                          onClick={() => setSelectedLabel(cell.label)}
                          onMouseEnter={() => setSelectedLabel(cell.label)}
                          onFocus={() => setSelectedLabel(cell.label)}
                          className={cn(
                            'h-3 w-3 rounded-[3px] p-0 transition-transform hover:scale-125 hover:opacity-90 focus-visible:scale-125',
                            LEVEL_CLASSES[cell.level],
                            cell.isToday && 'ring-1 ring-foreground ring-offset-1 ring-offset-card',
                          )}
                        />
                      ) : (
                        <span key={cell.date} className="h-3 w-3" aria-hidden="true" />
                      ),
                    ),
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5 font-metric text-xs text-foreground">
          <Flame className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            Sequência atual: <strong>{heatmap.streaks.currentStreak} dias</strong> · Recorde:{' '}
            <strong>{heatmap.streaks.bestStreak} dias</strong> ·{' '}
            <strong>{heatmap.streaks.activeDays} dias</strong> lidos nos últimos 12 meses
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
