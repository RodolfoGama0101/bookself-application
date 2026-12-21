'use client';

import { ArrowLeftRight, BookOpen, Library, Play, Timer, Tv } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { type BiblePlan, type MediaItem, useBookself } from '@/lib/bookself-provider';
import { getDashboardResume } from '@/lib/dashboard-resume';
import { cn } from '@/lib/utils';

const FEATURE_ACTION =
  'bg-feature-accent text-feature hover:bg-feature-foreground focus-visible:ring-feature-accent focus-visible:ring-offset-feature';
const FEATURE_OUTLINE =
  'border-feature-accent/45 bg-transparent text-feature-foreground hover:border-feature-accent hover:bg-feature-accent/15 focus-visible:ring-feature-accent focus-visible:ring-offset-feature';

const RESUME_TYPE = {
  book: 'Livro em andamento',
  bible: 'Plano bíblico',
  series: 'Série em andamento',
};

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
  } = useBookself();
  const [details, setDetails] = useState<ResumeDetails | null>(null);
  const [retry, setRetry] = useState(0);
  const [preferredKind, setPreferredKind] = useState<'auto' | 'book' | 'bible'>('auto');

  const remote = connectivity !== 'offline';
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
  const activities = getDashboardResume(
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

  const bookActivity = activities.find((item) => item.kind === 'book') ?? null;
  const bibleActivity = activities.find((item) => item.kind === 'bible') ?? null;
  const canSwitchBetweenBookAndBible = Boolean(bookActivity && bibleActivity);

  const activity =
    preferredKind === 'bible' && bibleActivity
      ? bibleActivity
      : preferredKind === 'book' && bookActivity
        ? bookActivity
        : (activities[0] ?? null);

  const switchTarget =
    canSwitchBetweenBookAndBible && activity
      ? activity.kind === 'bible'
        ? bookActivity
        : bibleActivity
      : null;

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
      className="reading-feature min-w-0 space-y-5 rounded-2xl bg-feature p-5 text-feature-foreground shadow-sm sm:px-8 sm:py-7"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-feature-accent/25 bg-feature-accent/10 px-3 py-1">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-feature-accent" />
          <h2
            id="dashboard-resume-heading"
            className="font-metric text-xs font-medium text-feature-accent"
          >
            {loading || activity
              ? 'Continuar de onde parou'
              : firstVisit
                ? 'Comece por aqui'
                : 'Escolha sua próxima leitura'}
          </h2>
        </div>

        {switchTarget ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              setPreferredKind((prev) => {
                if (prev === 'auto') {
                  return activity?.kind === 'bible' ? 'book' : 'bible';
                }
                return prev === 'bible' ? 'book' : 'bible';
              })
            }
            className="min-h-9 max-w-full rounded-full border-feature-accent/30 bg-feature-accent/10 px-3.5 font-metric text-xs text-feature-accent hover:bg-feature-accent/20 hover:text-feature-accent focus-visible:ring-feature-accent focus-visible:ring-offset-feature"
            aria-label={`Alternar destaque para ${switchTarget.switchLabel}`}
          >
            <BookOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="max-w-[220px] truncate">{switchTarget.switchLabel}</span>
            <ArrowLeftRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          </Button>
        ) : null}
      </div>

      {loading && !activity ? (
        <div role="status" aria-label="Carregando atividades" className="space-y-3">
          <Skeleton className="h-8 w-2/3 bg-feature-accent/20" />
          <Skeleton className="h-12 w-full max-w-md bg-feature-accent/20" />
        </div>
      ) : activity ? (
        <div className="grid min-w-0 grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0 space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-feature-muted">
                {RESUME_TYPE[activity.kind]}
              </p>
              <h3 className="break-words font-serif text-2xl font-semibold tracking-tight sm:text-3xl">
                {activity.title}
              </h3>
              {activity.subtitle ? (
                <p className="text-sm text-feature-muted sm:text-base">{activity.subtitle}</p>
              ) : null}
            </div>

            <div className="max-w-xl space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 font-metric text-xs">
                <span className="text-feature-accent">{activity.position}</span>
                {activity.remainingLabel ? (
                  <span className="text-feature-muted">{activity.remainingLabel}</span>
                ) : null}
              </div>
              {activity.percentage !== null ? (
                <Progress
                  size="md"
                  tone="feature"
                  value={activity.percentage}
                  label={`Progresso de ${activity.title}`}
                  valueText={activity.position}
                />
              ) : null}
              {activity.next ? (
                <p className="text-sm font-medium text-feature-foreground/95">{activity.next}</p>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild className={cn(FEATURE_ACTION, 'min-h-11 px-5')}>
                <Link href={activity.href}>
                  <Play aria-hidden="true" className="h-4 w-4 fill-current" />
                  Continuar leitura
                </Link>
              </Button>
              <Button asChild variant="outline" className={cn(FEATURE_OUTLINE, 'min-h-11 px-4')}>
                <Link href={activity.focusHref}>
                  <Timer aria-hidden="true" className="h-4 w-4 text-feature-accent" />
                  Iniciar foco (25 min)
                </Link>
              </Button>
            </div>
          </div>

          <div className="hidden justify-self-end sm:block" aria-hidden="true">
            {activity.kind === 'book' ? (
              <BookCover
                title={activity.title}
                author={activity.subtitle}
                coverUrl={activity.coverUrl}
                size="lg"
                className="border-feature-accent/25 shadow-lg"
              />
            ) : activity.kind === 'series' ? (
              <MediaCover
                title={activity.title}
                coverUrl={activity.coverUrl}
                type="series"
                size="lg"
                className="border-feature-accent/25 shadow-lg"
              />
            ) : (
              <div className="flex h-[144px] w-[96px] flex-col items-center justify-center gap-2 rounded-xl border border-feature-accent/25 bg-feature-accent/15 p-3 text-center text-feature-accent shadow-lg">
                <BookOpen className="h-7 w-7" />
                <span className="font-metric text-[11px] font-medium">Bíblia</span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="max-w-xl text-sm text-feature-muted">
            Comece um plano bíblico, cadastre o livro que está lendo ou explore filmes e séries para
            retomar suas leituras daqui.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button asChild className={cn(FEATURE_ACTION)}>
              <Link href="/bible?new=1">
                <BookOpen aria-hidden="true" className="h-4 w-4" />
                Começar um plano
              </Link>
            </Button>
            <Button asChild variant="outline" className={cn(FEATURE_OUTLINE)}>
              <Link href="/books?new=1">
                <Library aria-hidden="true" className="h-4 w-4" />
                Adicionar um livro
              </Link>
            </Button>
            <Button asChild variant="outline" className={cn(FEATURE_OUTLINE)}>
              <Link href="/media">
                <Tv aria-hidden="true" className="h-4 w-4" />
                Explorar mídias
              </Link>
            </Button>
          </div>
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
