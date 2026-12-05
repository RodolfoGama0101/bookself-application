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

const RESUME_LABEL = {
  book: 'Continuar livro',
  bible: 'Abrir próximo capítulo',
  series: 'Retomar série',
};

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
      className="min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 sm:px-7 sm:py-6"
    >
      <h2 id="dashboard-resume-heading" className="font-serif text-lg font-semibold">
        {loading || activity
          ? 'Continue de onde parou'
          : firstVisit
            ? 'Comece por aqui'
            : 'Escolha sua próxima leitura'}
      </h2>
      {loading && !activity ? (
        <div role="status" aria-label="Carregando atividades" className="space-y-3">
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-12 w-full max-w-md" />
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
              <span className="grid h-[78px] w-[52px] place-items-center rounded-lg bg-secondary text-secondary-foreground">
                <BookOpen className="h-6 w-6" />
              </span>
            )}
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-muted-foreground">
              {RESUME_TYPE[activity.kind]}
            </p>
            <h3 className="break-words font-serif text-xl font-semibold sm:text-2xl">
              {activity.title}
            </h3>
            <p className="text-sm tabular-nums text-muted-foreground">{activity.position}</p>
            {activity.next ? <p className="text-sm font-medium">{activity.next}</p> : null}
            {activity.percentage !== null ? (
              <Progress
                className="max-w-md"
                size="sm"
                value={activity.percentage}
                label={`Progresso de ${activity.title}`}
                valueText={activity.position}
              />
            ) : null}
          </div>
          <Link
            href={activity.href}
            className={buttonVariants({
              className: 'col-span-2 min-h-11 w-full md:col-span-1 md:w-auto',
            })}
          >
            {RESUME_LABEL[activity.kind]}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Link href="/bible?new=1" className={buttonVariants({ className: 'min-h-11' })}>
            <BookOpen aria-hidden="true" className="h-4 w-4" />
            Começar um plano
          </Link>
          <Link
            href="/books?new=1"
            className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
          >
            <Library aria-hidden="true" className="h-4 w-4" />
            Adicionar um livro
          </Link>
          <Link
            href="/media"
            className={buttonVariants({ variant: 'outline', className: 'min-h-11' })}
          >
            <Tv aria-hidden="true" className="h-4 w-4" />
            Explorar mídias
          </Link>
        </div>
      )}
      {current?.failed ? (
        <div
          className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
          role="status"
        >
          <span>Parte das atividades está indisponível.</span>
          <Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>
            Tentar novamente
          </Button>
        </div>
      ) : null}
    </section>
  );
}
