'use client';

import {
  buildReadingHeatmapWeeks,
  type ReadingDailyPointData,
  type ReadingHeatmapLevel,
} from '@bookself/shared';
import { Flame } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const LEVEL_CLASSES: Record<ReadingHeatmapLevel, string> = {
  0: 'bg-muted/80',
  1: 'bg-success/25',
  2: 'bg-success/45',
  3: 'bg-success/75',
  4: 'bg-success',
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
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const focusablePositions = useMemo(() => {
    const list: Array<{ weekIndex: number; dayIndex: number; date: string }> = [];
    for (const week of heatmap.weeks) {
      week.days.forEach((cell, dayIndex) => {
        if (cell.inRange) {
          list.push({ weekIndex: week.weekIndex, dayIndex, date: cell.date });
        }
      });
    }
    return list;
  }, [heatmap.weeks]);

  const defaultFocusedDate = useMemo(() => {
    const todayMatch = focusablePositions.find((p) => p.date === todayStr);
    return todayMatch?.date ?? focusablePositions[focusablePositions.length - 1]?.date ?? null;
  }, [focusablePositions, todayStr]);

  const [focusedDate, setFocusedDate] = useState<string | null>(null);
  const activeFocusDate =
    focusedDate && focusablePositions.some((p) => p.date === focusedDate)
      ? focusedDate
      : defaultFocusedDate;

  const moveFocus = useCallback(
    (weekIndex: number, dayIndex: number, key: string) => {
      if (focusablePositions.length === 0) return;
      let target: { date: string } | undefined;
      if (key === 'Home') {
        target = focusablePositions[0];
      } else if (key === 'End') {
        target = focusablePositions[focusablePositions.length - 1];
      } else if (key === 'ArrowLeft') {
        target = focusablePositions.find(
          (p) => p.weekIndex === weekIndex - 1 && p.dayIndex === dayIndex,
        );
      } else if (key === 'ArrowRight') {
        target = focusablePositions.find(
          (p) => p.weekIndex === weekIndex + 1 && p.dayIndex === dayIndex,
        );
      } else if (key === 'ArrowUp') {
        const idx = focusablePositions.findIndex(
          (p) => p.weekIndex === weekIndex && p.dayIndex === dayIndex,
        );
        if (idx > 0) target = focusablePositions[idx - 1];
      } else if (key === 'ArrowDown') {
        const idx = focusablePositions.findIndex(
          (p) => p.weekIndex === weekIndex && p.dayIndex === dayIndex,
        );
        if (idx >= 0 && idx < focusablePositions.length - 1) target = focusablePositions[idx + 1];
      }
      if (!target) return;
      setFocusedDate(target.date);
      cellRefs.current.get(target.date)?.focus();
    },
    [focusablePositions],
  );

  const monthByWeek = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of heatmap.monthLabels) {
      map.set(item.weekIndex, item.label);
    }
    return map;
  }, [heatmap.monthLabels]);

  const yearLabel = todayStr.slice(0, 4);
  const mobileWindowStart = Math.max(0, heatmap.weeks.length - 26);
  const { currentStreak, bestStreak, activeDays } = heatmap.streaks;

  return (
    <Card className="flex flex-col justify-between">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-semibold">
              Calendário de constância ({yearLabel})
            </CardTitle>
            <span className="text-[11px] text-muted-foreground sm:hidden">Últimos 6 meses</span>
          </div>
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
              className={cn(
                'h-2.5 w-2.5 rounded-[2px] sm:h-3 sm:w-3 sm:rounded-[3px]',
                LEVEL_CLASSES[level],
              )}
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
          <div className="w-full">
            {/* GitHub-style responsive grid: 52 weeks fit edge-to-edge with zero scrollbar on sm+, 26 weeks on mobile */}
            <div className="flex w-full items-stretch gap-1.5 sm:gap-2">
              {/* Weekday labels column */}
              <div className="flex w-6 shrink-0 flex-col sm:w-7" aria-hidden="true">
                <div className="h-4 shrink-0" />
                <div className="flex flex-1 flex-col justify-between gap-[2px] sm:gap-[3px]">
                  {WEEKDAY_LABELS.map((dayLabel, idx) => (
                    <span
                      key={idx}
                      className="flex flex-1 items-center font-metric text-[10px] leading-none text-muted-foreground"
                    >
                      {dayLabel}
                    </span>
                  ))}
                </div>
              </div>

              {/* Week columns */}
              <div
                className="flex min-w-0 flex-1 gap-[2px] sm:gap-[3px]"
                role="grid"
                aria-label="Mapa de calor anual de constância na leitura"
              >
                {heatmap.weeks.map((week) => {
                  const hideOnMobile = week.weekIndex < mobileWindowStart;
                  const monthLabel = monthByWeek.get(week.weekIndex) ?? '';
                  const isNearEnd = week.weekIndex >= heatmap.weeks.length - 2;
                  const showMonth = monthLabel && !isNearEnd;

                  return (
                    <div
                      key={week.weekIndex}
                      role="row"
                      className={cn(
                        'min-w-0 flex-1 flex-col gap-[2px] sm:flex sm:gap-[3px]',
                        hideOnMobile ? 'hidden' : 'flex',
                      )}
                    >
                      <div className="relative h-4 shrink-0" role="presentation">
                        {showMonth ? (
                          <span className="absolute left-0 top-0.5 whitespace-nowrap font-metric text-[10px] leading-none text-muted-foreground">
                            {monthLabel}
                          </span>
                        ) : null}
                      </div>

                      {week.days.map((cell, dayIndex) =>
                        cell.inRange ? (
                          <div
                            key={cell.date}
                            role="gridcell"
                            className="flex aspect-square w-full min-w-0"
                          >
                            <Button
                              ref={(el) => {
                                if (el) {
                                  cellRefs.current.set(cell.date, el);
                                } else {
                                  cellRefs.current.delete(cell.date);
                                }
                              }}
                              type="button"
                              variant="ghost"
                              size="bare"
                              tabIndex={cell.date === activeFocusDate ? 0 : -1}
                              title={cell.label}
                              aria-label={cell.label}
                              onClick={() => {
                                setFocusedDate(cell.date);
                                setSelectedLabel(cell.label);
                              }}
                              onMouseEnter={() => setSelectedLabel(cell.label)}
                              onFocus={() => {
                                setFocusedDate(cell.date);
                                setSelectedLabel(cell.label);
                              }}
                              onKeyDown={(event) => {
                                if (
                                  event.key === 'ArrowLeft' ||
                                  event.key === 'ArrowRight' ||
                                  event.key === 'ArrowUp' ||
                                  event.key === 'ArrowDown' ||
                                  event.key === 'Home' ||
                                  event.key === 'End'
                                ) {
                                  event.preventDefault();
                                  moveFocus(week.weekIndex, dayIndex, event.key);
                                }
                              }}
                              className={cn(
                                'h-full w-full min-h-0 min-w-0 rounded-[2px] p-0 transition-transform hover:z-10 hover:scale-125 hover:opacity-90 focus-visible:z-10 focus-visible:scale-125 sm:rounded-[3px]',
                                LEVEL_CLASSES[cell.level],
                                cell.isToday &&
                                  'ring-1 ring-foreground ring-offset-1 ring-offset-card',
                              )}
                            />
                          </div>
                        ) : (
                          <span
                            key={cell.date}
                            role="gridcell"
                            className="aspect-square w-full"
                            aria-hidden="true"
                          />
                        ),
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5 font-metric text-xs text-foreground">
          <Flame className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span>
            Sequência atual:{' '}
            <strong>
              {currentStreak} {currentStreak === 1 ? 'dia' : 'dias'}
            </strong>{' '}
            · Recorde:{' '}
            <strong>
              {bestStreak} {bestStreak === 1 ? 'dia' : 'dias'}
            </strong>{' '}
            ·{' '}
            <strong>
              {activeDays} {activeDays === 1 ? 'dia' : 'dias'}
            </strong>{' '}
            {activeDays === 1 ? 'lido' : 'lidos'} nos últimos 12 meses
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
