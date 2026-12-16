'use client';

import { computeNextEpisodeUpdate, formatSeriesPosition } from '@bookself/shared';
import { ArrowLeftRight, StepForward, Tv } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { MediaCover } from '@/components/media-cover';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { MediaItem } from '@/lib/bookself-provider';

interface WatchingNowHeroProps {
  seriesList: readonly MediaItem[];
  advancingId: string | null;
  onAdvanceEpisode: (series: MediaItem) => Promise<void> | void;
}

export function WatchingNowHero({
  seriesList,
  advancingId,
  onAdvanceEpisode,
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
      className="reading-feature min-w-0 space-y-4 rounded-2xl bg-feature p-5 text-feature-foreground shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-feature-accent/25 bg-feature-accent/10 px-3 py-1">
          <Tv aria-hidden="true" className="h-3.5 w-3.5 text-feature-accent" />
          <h2
            id="watching-now-heading"
            className="font-metric text-xs font-medium text-feature-accent"
          >
            Assistindo agora
          </h2>
        </div>

        {seriesList.length > 1 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={cycleSeries}
            aria-label={`Alternar série em andamento (${activeIndex + 1} de ${seriesList.length})`}
            className="font-metric h-9 rounded-full border border-feature-accent/30 bg-feature-accent/10 px-3 text-xs text-feature-accent hover:bg-feature-accent/20 hover:text-feature-foreground"
          >
            <span>
              {activeIndex + 1}/{seriesList.length} · Outra série
            </span>
            <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <MediaCover
            type="series"
            title={active.title}
            creator={active.details.creator}
            coverUrl={active.coverUrl}
            size="md"
            className="border-feature-accent/30 shadow-md"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="space-y-0.5">
              <h3 className="break-words font-serif text-xl font-semibold leading-snug sm:text-2xl">
                {active.title}
              </h3>
              <p className="truncate text-xs text-feature-muted sm:text-sm">
                {active.details.creator ?? 'Série em andamento'}
                {active.details.releaseYear ? ` · ${active.details.releaseYear}` : ''}
              </p>
            </div>

            <div className="font-metric flex flex-wrap items-center gap-2 text-xs">
              {position.badge ? (
                <span className="rounded-md bg-feature-accent/15 px-2 py-0.5 font-semibold text-feature-accent">
                  {position.badge}
                </span>
              ) : null}
              {position.progressLabel ? (
                <span className="text-feature-accent">{position.progressLabel}</span>
              ) : null}
              {position.percentage !== null ? (
                <span className="text-feature-muted">{position.percentage}%</span>
              ) : null}
              {!position.badge && !position.progressLabel ? (
                <span className="text-feature-muted">Pronta para registrar o 1º episódio</span>
              ) : null}
            </div>

            {position.percentage !== null ? (
              <div className="max-w-md">
                <Progress
                  size="sm"
                  tone="feature"
                  value={position.percentage}
                  label={`Progresso de ${active.title}`}
                  valueText={position.progressLabel ?? `${position.percentage}%`}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {next ? (
            <Button
              type="button"
              disabled={isPending}
              aria-label={`Avançar +1 episódio em ${active.title} (${next.displayLabel})`}
              onClick={() => void onAdvanceEpisode(active)}
              className="min-h-10 bg-feature-accent px-4 font-semibold text-feature hover:bg-feature-foreground focus-visible:ring-feature-accent focus-visible:ring-offset-feature"
            >
              <StepForward aria-hidden="true" className="h-4 w-4" />
              {isPending ? 'Salvando…' : '+1 ep'}
            </Button>
          ) : null}
          <Button
            asChild
            variant="outline"
            className="min-h-10 border-feature-accent/45 bg-transparent text-feature-foreground hover:border-feature-accent hover:bg-feature-accent/15 focus-visible:ring-feature-accent focus-visible:ring-offset-feature"
          >
            <Link href={`/media?item=${encodeURIComponent(active.id)}`}>Ver detalhes</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
