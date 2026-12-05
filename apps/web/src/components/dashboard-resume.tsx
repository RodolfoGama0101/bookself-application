'use client';

import { BookOpen, Library, Tv } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import { Button, buttonVariants } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { type BiblePlan, type MediaItem, useBookself } from '@/lib/bookself-provider';
import { getDashboardResume } from '@/lib/dashboard-resume';
import { cn } from '@/lib/utils';

const RESUME_LABEL = {
  book: 'Continuar livro',
  bible: 'Abrir próximo capítulo',
  series: 'Retomar série',
};

const FEATURE_ACTION =
  'bg-feature-accent text-feature hover:bg-feature-foreground focus-visible:ring-feature-accent focus-visible:ring-offset-feature';
const FEATURE_OUTLINE =
  'border-feature-accent/50 bg-transparent text-feature-foreground hover:border-feature-accent hover:bg-feature-accent/15 focus-visible:ring-feature-accent focus-visible:ring-offset-feature';

const RESUME_TYPE = { book: 'Livro', bible: 'Bíblia', series: 'Série' };

interface ResumeDetails {
  key: string;
  plan?: BiblePlan | null;
  series?: MediaItem | null;
  failed: boolean;
}

export function DashboardResume() {
  const { getToken } = useAuth();
  const client = useMemo(() => createWebApiClient(getToken), [getToken]);
  const {
    activePlan,
    cachedSeries,
    connectivity,
    dashboardSummary,
    pendingOperations,
    queries,
    recentBooks,
    syncMode,
  } = useBookself();
  const [details, setDetails] = useState<ResumeDetails | null>(null);
  const [retry, setRetry] = useState(0);

  const remote = syncMode === 'remote' && connectivity !== 'offline';
  const bible = dashboardSummary?.bible;
  const media = dashboardSummary?.media;
  const planId = bible && bible.chaptersRead < bible.totalChapters ? bible.activePlanId : null;
  const hasSeries = Boolean(media?.series && media.inProgress);
  const revision = dashboardSummary?.updatedAt;
  const requestKey =
    remote && (planId || hasSeries) ? JSON.stringify([planId, hasSeries, revision, retry]) : null;

  useEffect(() => {
    if (!requestKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    const planRequest = planId
      ? client.GET('/v1/bible/plans/{planId}', { params: { path: { planId } }, signal })
      : null;
    const seriesRequest = hasSeries
      ? client.GET('/v1/media', {
          params: { query: { type: 'series', status: 'in_progress', limit: 1 } },
          signal,
        })
      : null;

    void Promise.allSettled([planRequest, seriesRequest]).then(([planResult, seriesResult]) => {
      if (signal.aborted) return;
      const planResponse = planResult.status === 'fulfilled' ? planResult.value : undefined;
      const seriesResponse = seriesResult.status === 'fulfilled' ? seriesResult.value : undefined;
      const planFailed =
        planResult.status === 'rejected' ||
        Boolean(planResponse && !planResponse.response.ok && planResponse.response.status !== 404);
      const seriesFailed =
        seriesResult.status === 'rejected' ||
        Boolean(seriesResponse && !seriesResponse.response.ok);
      setDetails({
        key: requestKey,
        plan: planFailed ? undefined : (planResponse?.data ?? null),
        series: seriesFailed ? undefined : (seriesResponse?.data?.items[0] ?? null),
        failed: planFailed || seriesFailed,
      });
    });
    return () => controller.abort();
  }, [client, hasSeries, planId, requestKey]);

  const current = details?.key === requestKey ? details : null;
  const hasPendingPlan = pendingOperations.some(
    (op) => op.entityKind === 'bible_plan' && op.entityId === activePlan?.id,
  );
  const hasPendingSeries = pendingOperations.some(
    (op) => op.entityKind === 'media' && op.entityId === cachedSeries?.id,
  );
  const matchingCachedPlan = activePlan?.id === planId ? activePlan : null;
  const [activity] = getDashboardResume(
    recentBooks,
    !remote || hasPendingPlan
      ? activePlan
      : current?.plan === undefined
        ? matchingCachedPlan
        : current.plan,
    !remote || hasPendingSeries
      ? cachedSeries
      : current?.series === undefined
        ? cachedSeries
        : current.series,
    bible?.today,
  );
  const loading =
    remote &&
    (queries.summary.status === 'loading' ||
      (queries.summary.status === 'idle' && !dashboardSummary) ||
      (Boolean(dashboardSummary?.books.inProgress) &&
        ['idle', 'loading'].includes(queries.recentBooks.status)) ||
      (requestKey !== null && current === null));
  const firstVisit =
    dashboardSummary &&
    dashboardSummary.books.total === 0 &&
    dashboardSummary.media.total === 0 &&
    !bible?.activePlanId;

  return (
    <section
      aria-labelledby="dashboard-resume-heading"
      className="reading-feature min-w-0 space-y-5 rounded-2xl bg-feature p-5 text-feature-foreground sm:px-8 sm:py-7"
    >
      <h2
        id="dashboard-resume-heading"
        className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl"
      >
        {loading || activity
          ? 'Continue de onde parou'
          : firstVisit
            ? 'Comece por aqui'
            : 'Escolha sua próxima leitura'}
      </h2>
      {loading && !activity ? (
        <div role="status" aria-label="Carregando atividades" className="space-y-3">
          <Skeleton className="h-7 w-3/4 bg-feature-accent/20" />
          <Skeleton className="h-12 w-full max-w-md bg-feature-accent/20" />
        </div>
      ) : activity ? (
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-4 sm:gap-x-5 md:grid-cols-[auto_minmax(0,1fr)_auto]">
          <div aria-hidden="true" className="self-start">
            {activity.kind === 'book' ? (
              <BookCover title={activity.title} coverUrl={activity.coverUrl} size="sm" />
            ) : activity.kind === 'series' ? (
              <MediaCover
                title={activity.title}
                coverUrl={activity.coverUrl}
                type="series"
                size="sm"
              />
            ) : (
              <span className="grid h-[78px] w-[52px] place-items-center rounded-lg bg-feature-accent/15 text-feature-accent">
                <BookOpen className="h-6 w-6" />
              </span>
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-feature-muted">{RESUME_TYPE[activity.kind]}</p>
            <h3 className="break-words font-serif text-xl font-semibold sm:text-2xl">
              {activity.title}
            </h3>
            <p className="text-sm tabular-nums text-feature-muted">{activity.position}</p>
            {activity.next ? <p className="text-sm font-medium">{activity.next}</p> : null}
            {activity.percentage !== null ? (
              <Progress
                className="max-w-md"
                size="sm"
                tone="feature"
                value={activity.percentage}
                label={`Progresso de ${activity.title}`}
                valueText={activity.position}
              />
            ) : null}
          </div>
          <Link
            href={activity.href}
            className={cn(
              buttonVariants(),
              FEATURE_ACTION,
              'col-span-2 w-full md:col-span-1 md:w-auto',
            )}
          >
            {RESUME_LABEL[activity.kind]}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Link href="/bible?new=1" className={cn(buttonVariants(), FEATURE_ACTION)}>
            <BookOpen aria-hidden="true" className="h-4 w-4" />
            Começar um plano
          </Link>
          <Link
            href="/books?new=1"
            className={cn(buttonVariants({ variant: 'outline' }), FEATURE_OUTLINE)}
          >
            <Library aria-hidden="true" className="h-4 w-4" />
            Adicionar um livro
          </Link>
          <Link
            href="/media"
            className={cn(buttonVariants({ variant: 'outline' }), FEATURE_OUTLINE)}
          >
            <Tv aria-hidden="true" className="h-4 w-4" />
            Explorar mídias
          </Link>
        </div>
      )}
      {current?.failed ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-feature-muted" role="status">
          <span>Parte das atividades está indisponível.</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={FEATURE_OUTLINE}
            onClick={() => setRetry((value) => value + 1)}
          >
            Tentar novamente
          </Button>
        </div>
      ) : null}
    </section>
  );
}
