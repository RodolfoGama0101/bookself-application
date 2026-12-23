'use client';

import { computeNextEpisodeUpdate, formatSeriesPosition } from '@bookself/shared';
import { ArrowLeftRight, StepForward, Tv } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { MediaCover } from '@/components/media-cover';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { MediaItem } from '@/lib/bookself-provider';

interface WatchingNowHeroProps {
  seriesList: readonly MediaItem[];
  advancingId: string | null;
  onAdvanceEpisode: (series: MediaItem) => Promise<void> | void;
  onOpenDetails?: (series: MediaItem) => void;
}

export function WatchingNowHero({
  seriesList,
  advancingId,
  onAdvanceEpisode,
  onOpenDetails,
}: WatchingNowHeroProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const activeIndex = useMemo(() => {
    if (seriesList.length === 0) return -1;
    if (selectedId) {
      const idx = seriesList.findIndex((item) => item.id === selectedId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [selectedId, seriesList]);

  const active = activeIndex >= 0 ? (seriesList[activeIndex] ?? null) : null;
  if (!active) return null;

  const position = formatSeriesPosition(active.details);
  const next = computeNextEpisodeUpdate(active);
  const isPending = advancingId === active.id;

  function cycleSeries() {
    if (seriesList.length <= 1) return;
    const nextIndex = (activeIndex + 1) % seriesList.length;
    const nextItem = seriesList[nextIndex];
    if (nextItem) {
      setSelectedId(nextItem.id);
    }
  }

  return (
    <section
      aria-labelledby="watching-now-heading"
      className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Tv aria-hidden="true" className="h-3.5 w-3.5" />
          <h2 id="watching-now-heading">Assistindo agora</h2>
        </div>

        {seriesList.length > 1 ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={cycleSeries}
            aria-label={`Alternar série em andamento (${activeIndex + 1} de ${seriesList.length})`}
            className="font-metric h-8 rounded-lg px-2.5 text-xs"
          >
            <span>
              {activeIndex + 1}/{seriesList.length} · Outra série
            </span>
            <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Button
          type="button"
          variant="ghost"
          size="bare"
          onClick={() => onOpenDetails?.(active)}
          className="group flex min-w-0 flex-1 items-start justify-start gap-4 rounded-xl p-1 -m-1 text-left hover:bg-surface-subtle/60"
        >
          <MediaCover
            type="series"
            title={active.title}
            creator={active.details.creator}
            coverUrl={active.coverUrl}
            size="md"
            priority
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="space-y-0.5">
              <h3 className="break-words text-lg font-semibold leading-snug text-foreground group-hover:underline sm:text-xl">
                {active.title}
              </h3>
              <p className="truncate text-xs text-muted-foreground sm:text-sm">
                {active.details.creator ?? 'Série em andamento'}
                {active.details.releaseYear ? ` · ${active.details.releaseYear}` : ''}
              </p>
            </div>

            <div className="font-metric flex flex-wrap items-center gap-2 text-xs">
              {position.badge ? (
                <Badge variant="secondary" className="font-metric">
                  {position.badge}
                </Badge>
              ) : null}
              {position.progressLabel ? (
                <span className="text-muted-foreground">{position.progressLabel}</span>
              ) : null}
              {position.percentage !== null ? (
                <span className="font-medium text-foreground">{position.percentage}%</span>
              ) : null}
              {!position.badge && !position.progressLabel ? (
                <span className="text-muted-foreground">Pronta para registrar o 1º episódio</span>
              ) : null}
            </div>

            {position.percentage !== null ? (
              <div className="max-w-md">
                <Progress
                  size="sm"
                  tone="success"
                  value={position.percentage}
                  label={`Progresso de ${active.title}`}
                  valueText={position.progressLabel ?? `${position.percentage}%`}
                />
              </div>
            ) : null}
          </div>
        </Button>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {next ? (
            <Button
              type="button"
              variant="default"
              disabled={isPending}
              aria-label={`Avançar +1 episódio em ${active.title} (${next.displayLabel})`}
              onClick={() => void onAdvanceEpisode(active)}
              className="min-h-10 px-4"
            >
              <StepForward aria-hidden="true" className="h-4 w-4" />
              {isPending ? 'Salvando…' : '+1 ep'}
            </Button>
          ) : null}
          {onOpenDetails ? (
            <Button
              type="button"
              variant="outline"
              className="min-h-10"
              onClick={() => onOpenDetails(active)}
            >
              Ver detalhes
            </Button>
          ) : (
            <Button asChild variant="outline" className="min-h-10">
              <Link href={`/media?item=${encodeURIComponent(active.id)}`}>Ver detalhes</Link>
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
