'use client';

import {
  buildBibleReadingGuidance,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  combineDashboardStreaks,
  deriveAchievements,
  extractApiErrorMessage,
  SyncMutationError,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { BookOpen, Check, Clapperboard, Library, Loader2, Plus, Trophy } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import {
  ActionFeedbackBanner,
  type ActionFeedbackTone,
} from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { type BookItem, useBookself } from '@/lib/bookself-provider';
import { bookResumeHref } from '@/lib/dashboard-resume';
import { useTheme } from '@/lib/theme-provider';
import { cn } from '@/lib/utils';

interface HomeFeedback {
  tone: ActionFeedbackTone;
  message: string;
}

function formatTodayDateLabel(todayIso?: string): string {
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00Z`) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    return '';
  }
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: todayIso ? 'UTC' : undefined,
  }).format(baseDate);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatChapterGroupRange(bookName: string, chapters: number[]): string {
  if (chapters.length === 0) return bookName;
  if (chapters.length === 1) return `${bookName} ${chapters[0]}`;
  const first = chapters[0];
  const last = chapters[chapters.length - 1];
  const isContiguous =
    first !== undefined && last !== undefined && chapters.every((ch, idx) => ch === first + idx);
  if (isContiguous) {
    return `${bookName} ${first}–${last}`;
  }
  return `${bookName} ${chapters.join(', ')}`;
}

export function HomePageClient() {
  const {
    activePlan,
    bibleSummary,
    booksSummary,
    mediaSummary,
    recentBooks,
    queries,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    updateBook,
    toggleChapters,
    retryDashboard,
    retryRecentBooks,
  } = useBookself();
  const { showHomeStreak } = useTheme();

  const [pendingBookId, setPendingBookId] = useState<string | null>(null);
  const [pendingGroupKey, setPendingGroupKey] = useState<string | null>(null);
  const [markedGroupKeys, setMarkedGroupKeys] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<HomeFeedback | null>(null);

  useEffect(() => {
    void ensureDashboardLoaded();
  }, [ensureDashboardLoaded]);

  useEffect(() => {
    if (bibleSummary?.activePlanId) {
      void ensurePlansLoaded();
    }
  }, [bibleSummary?.activePlanId, ensurePlansLoaded]);

  const summaryLoading =
    queries.summary.status === 'loading' && !bibleSummary && !booksSummary && !mediaSummary;
  const summaryError = queries.summary.status === 'error' ? queries.summary.error : null;

  const recentBooksLoading = queries.recentBooks.status === 'loading' && recentBooks.length === 0;
  const recentBooksError =
    queries.recentBooks.status === 'error' ? queries.recentBooks.error : null;

  const bibleMetrics = useMemo(
    () => calculateBibleSummaryMetrics(bibleSummary, activePlan),
    [activePlan, bibleSummary],
  );

  const combinedStreak = useMemo(
    () => combineDashboardStreaks(bibleSummary, bibleSummary?.today),
    [bibleSummary],
  );

  const achievementsOverview = useMemo(
    () =>
      deriveAchievements({
        books: booksSummary,
        media: mediaSummary,
        bible: bibleSummary,
        activePlanCompletedChapters: activePlan?.completedChapters,
      }),
    [activePlan?.completedChapters, bibleSummary, booksSummary, mediaSummary],
  );

  const bibleGuidance = useMemo(() => {
    if (!activePlan) return null;
    return buildBibleReadingGuidance(activePlan, bibleSummary?.today ?? combinedStreak.today);
  }, [activePlan, bibleSummary?.today, combinedStreak.today]);

  const booksStats = useMemo(
    () => ({
      total: booksSummary?.total ?? 0,
      reading: booksSummary?.inProgress ?? 0,
      completed: booksSummary?.completed ?? 0,
    }),
    [booksSummary],
  );

  const mediaStats = useMemo(
    () => ({
      total: mediaSummary?.total ?? 0,
    }),
    [mediaSummary],
  );

  const headerDateLabel = useMemo(
    () => formatTodayDateLabel(bibleSummary?.today),
    [bibleSummary?.today],
  );

  const readingNowBooks = useMemo(
    () => recentBooks.filter((book) => book.status === 'in_progress').slice(0, 3),
    [recentBooks],
  );

  const todayChapterCards = useMemo(() => {
    if (!activePlan || !bibleGuidance) return [];
    if (bibleGuidance.todayGroups.length > 0) {
      return bibleGuidance.todayGroups.map((group) => ({
        key: `${activePlan.id}:${group.bookCode}:${group.chapters.join(',')}`,
        bookCode: group.bookCode,
        chapters: group.chapters,
        title: formatChapterGroupRange(group.book.namePt, group.chapters),
        subtitle: `${group.chapters.length} ${group.chapters.length === 1 ? 'capítulo' : 'capítulos'}`,
      }));
    }
    if (bibleGuidance.nextChapter && bibleGuidance.status !== 'done_today') {
      const next = bibleGuidance.nextChapter;
      return [
        {
          key: `${activePlan.id}:${next.bookCode}:${next.chapter}`,
          bookCode: next.bookCode,
          chapters: [next.chapter],
          title: `${next.book.namePt} ${next.chapter}`,
          subtitle: '1 capítulo',
        },
      ];
    }
    return [];
  }, [activePlan, bibleGuidance]);

  async function handleQuickIncrementBook(book: BookItem) {
    if (pendingBookId) return;
    const nextPage = Math.min(book.details.totalPages, book.details.currentPage + 10);
    if (nextPage <= book.details.currentPage) return;

    setPendingBookId(book.id);
    setFeedback(null);
    try {
      const patch =
        nextPage >= book.details.totalPages
          ? { currentPage: nextPage, status: 'completed' as const }
          : { currentPage: nextPage };
      const outcome = await updateBook(book.id, patch);
      const added = nextPage - book.details.currentPage;
      const isQueued = outcome.status === 'queued';
      setFeedback({
        tone: isQueued ? 'warning' : 'success',
        message: isQueued
          ? `+${added} págs em "${book.title}" salvas offline para sincronizar.`
          : `Progresso de "${book.title}" atualizado para a página ${nextPage}.`,
      });
    } catch (error) {
      const message =
        error instanceof SyncMutationError
          ? error.message
          : extractApiErrorMessage(error, 'Não foi possível registrar o avanço de leitura.');
      setFeedback({ tone: 'error', message });
    } finally {
      setPendingBookId(null);
    }
  }

  async function handleMarkBibleGroupRead(
    planId: string,
    bookCode: string,
    chapters: number[],
    label: string,
  ) {
    const key = `${planId}:${bookCode}:${chapters.join(',')}`;
    if (pendingGroupKey) return;

    setPendingGroupKey(key);
    setFeedback(null);
    try {
      const outcome = await toggleChapters(bookCode, chapters, true, planId);
      setMarkedGroupKeys((prev) => ({ ...prev, [key]: true }));
      const isQueued = outcome.status === 'queued';
      setFeedback({
        tone: isQueued ? 'warning' : 'success',
        message: isQueued
          ? `${label} marcado offline para sincronizar.`
          : `${label} marcado como lido.`,
      });
    } catch (error) {
      const message =
        error instanceof SyncMutationError
          ? error.message
          : extractApiErrorMessage(error, 'Não foi possível marcar a leitura bíblica de hoje.');
      setFeedback({ tone: 'error', message });
    } finally {
      setPendingGroupKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="animate-stagger-item" style={{ '--stagger-index': 0 } as React.CSSProperties}>
        <PageHeader
          title="Sua biblioteca"
          description={headerDateLabel || undefined}
          className="border-0 pb-0"
          actions={
            <Button asChild size="sm">
              <Link href="/books?new=1">
                <Plus aria-hidden="true" className="h-4 w-4" />
                Novo livro
              </Link>
            </Button>
          }
        />
      </div>

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {summaryError ? (
        <Alert tone="error">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {summaryError}
              {booksSummary || bibleSummary ? ' Exibindo os últimos dados em cache.' : ''}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full shrink-0 bg-card sm:w-auto"
              onClick={() => void retryDashboard()}
            >
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      <section
        aria-label="Resumo da biblioteca"
        className="animate-stagger-item"
        style={{ '--stagger-index': 1 } as React.CSSProperties}
      >
        <Card className="overflow-hidden">
          {summaryLoading ? (
            <div
              aria-busy="true"
              className={cn(
                'grid grid-cols-2',
                showHomeStreak ? 'sm:grid-cols-4' : 'sm:grid-cols-3',
              )}
            >
              {(showHomeStreak ? [0, 1, 2, 3] : [0, 1, 2]).map((slot) => (
                <div
                  key={slot}
                  className={cn(
                    'space-y-2 p-4',
                    slot % 2 === 1 && 'border-l border-border',
                    slot >= 2 && 'border-t border-border sm:border-t-0',
                    slot >= 1 && 'sm:border-l sm:border-border',
                  )}
                >
                  <Skeleton className="h-3.5 w-14" />
                  <Skeleton className="h-7 w-16" />
                  <Skeleton className="h-3 w-20" />
                </div>
              ))}
            </div>
          ) : (
            <div
              className={cn(
                'grid grid-cols-2',
                showHomeStreak ? 'sm:grid-cols-4' : 'sm:grid-cols-3',
              )}
            >
              <Link
                href="/books"
                className="group flex flex-col gap-1 p-4 transition-colors duration-150 hover:bg-surface-subtle/75"
              >
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
                  <Library
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-primary transition-transform duration-200 group-hover:scale-110"
                  />
                  Livros
                </span>
                <span className="font-metric text-xl font-semibold text-foreground sm:text-2xl">
                  {booksStats.completed}/{booksStats.total}
                </span>
                <span className="font-metric text-xs text-muted-foreground">
                  {booksStats.reading} lendo
                </span>
              </Link>

              <Link
                href="/bible"
                className="group flex flex-col gap-1 border-l border-border p-4 transition-colors duration-150 hover:bg-surface-subtle/75"
              >
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
                  <BookOpen
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-success transition-transform duration-200 group-hover:scale-110"
                  />
                  Bíblia
                </span>
                <span
                  className={cn(
                    'font-metric text-xl font-semibold sm:text-2xl',
                    bibleMetrics.percentage > 0 ? 'text-success' : 'text-foreground',
                  )}
                >
                  {bibleMetrics.percentage}%
                </span>
                <span className="font-metric text-xs text-muted-foreground">
                  {bibleMetrics.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
                </span>
              </Link>

              <Link
                href="/media"
                className="group flex flex-col gap-1 border-t border-border p-4 transition-colors duration-150 hover:bg-surface-subtle/75 sm:border-l sm:border-t-0"
              >
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
                  <Clapperboard
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-info transition-transform duration-200 group-hover:scale-110"
                  />
                  Mídias
                </span>
                <span className="font-metric text-xl font-semibold text-foreground sm:text-2xl">
                  {mediaStats.total}
                </span>
                <span className="text-xs text-muted-foreground">
                  {mediaStats.total === 1 ? 'item salvo' : 'itens salvos'}
                </span>
              </Link>

              {showHomeStreak ? (
                <Link
                  href="/achievements"
                  className="group flex flex-col gap-1 border-l border-t border-border p-4 transition-colors duration-150 hover:bg-surface-subtle/75 sm:border-t-0"
                >
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground transition-colors group-hover:text-foreground">
                    <Trophy
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-warning transition-transform duration-200 group-hover:scale-110"
                    />
                    Conquistas
                  </span>
                  <span className="font-metric text-xl font-semibold text-foreground sm:text-2xl">
                    {achievementsOverview.unlockedCount}/{achievementsOverview.totalCount}
                  </span>
                  <span className="font-metric text-xs text-muted-foreground">
                    {combinedStreak.currentStreakDays > 0
                      ? `${combinedStreak.currentStreakDays}d seguidos`
                      : `Nível ${achievementsOverview.rank.level}`}
                  </span>
                </Link>
              ) : null}
            </div>
          )}
        </Card>
      </section>

      <Card
        className="animate-stagger-item"
        style={{ '--stagger-index': 2 } as React.CSSProperties}
      >
        <CardHeader className="flex-row items-center justify-between gap-3 pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <BookOpen aria-hidden="true" className="h-4 w-4 text-success" />
            <span>Leitura bíblica de hoje</span>
          </CardTitle>
          {activePlan ? (
            <Link
              href="/bible"
              className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              Abrir plano
            </Link>
          ) : null}
        </CardHeader>

        <CardContent>
          {!activePlan ? (
            bibleSummary?.activePlanId && queries.plans.status === 'loading' ? (
              <div className="space-y-3" aria-busy="true">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-2 w-full" />
              </div>
            ) : (
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-sm text-muted-foreground">
                  Comece um plano para acompanhar sua leitura diária da Bíblia.
                </p>
                <Button asChild size="sm" variant="outline" className="shrink-0">
                  <Link href="/bible?new=1">Começar plano</Link>
                </Button>
              </div>
            )
          ) : (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 truncate font-medium text-foreground">
                    {activePlan.name}
                  </span>
                  <span className="font-metric shrink-0 text-xs text-muted-foreground">
                    {bibleMetrics.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
                  </span>
                </div>
                <Progress
                  value={bibleMetrics.percentage}
                  tone="success"
                  size="sm"
                  label="Progresso de leitura bíblica"
                  valueText={`${bibleMetrics.percentage}% da Bíblia`}
                />
              </div>

              {bibleGuidance?.status === 'done_today' || bibleGuidance?.status === 'completed' ? (
                <div className="flex items-center gap-2.5 rounded-lg bg-success-subtle px-3.5 py-3 text-sm font-medium text-success-foreground">
                  <Check aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>
                    {bibleGuidance.status === 'completed'
                      ? 'Plano bíblico concluído!'
                      : 'Leitura de hoje concluída'}
                  </span>
                </div>
              ) : todayChapterCards.length > 0 ? (
                <ul className="divide-y divide-border border-t border-border">
                  {todayChapterCards.map((card) => {
                    const isMarked = Boolean(markedGroupKeys[card.key]);
                    const isPending = pendingGroupKey === card.key;
                    return (
                      <li
                        key={card.key}
                        className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-3 last:pb-0"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-foreground">
                            {card.title}
                          </p>
                          <p className="font-metric text-xs text-muted-foreground">
                            {card.subtitle}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={isMarked ? 'soft' : 'outline'}
                          disabled={isPending || isMarked}
                          className={cn(
                            'min-h-9 shrink-0',
                            isMarked &&
                              'border-success/20 bg-success-subtle text-success-foreground',
                          )}
                          onClick={() =>
                            void handleMarkBibleGroupRead(
                              activePlan.id,
                              card.bookCode,
                              card.chapters,
                              card.title,
                            )
                          }
                        >
                          {isPending ? (
                            <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                          ) : isMarked ? (
                            <>
                              Lido
                              <Check aria-hidden="true" className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            'Marcar como lido'
                          )}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-sm text-muted-foreground">
                    {bibleGuidance?.status === 'paused'
                      ? 'Seu plano está pausado no momento.'
                      : 'Confira os próximos capítulos no seu plano.'}
                  </p>
                  <Button asChild size="sm" variant="outline" className="shrink-0">
                    <Link href="/bible">Abrir Bíblia</Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card
        className="animate-stagger-item"
        style={{ '--stagger-index': 3 } as React.CSSProperties}
      >
        <CardHeader className="flex-row items-center justify-between gap-3 pb-3">
          <CardTitle className="flex items-center gap-2 text-base font-semibold">
            <Library aria-hidden="true" className="h-4 w-4 text-primary" />
            <span>Lendo agora</span>
          </CardTitle>
          {readingNowBooks.length > 0 ? (
            <Link
              href="/books"
              className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-primary"
            >
              Ver todos
            </Link>
          ) : null}
        </CardHeader>

        <CardContent>
          {summaryLoading || recentBooksLoading ? (
            <div className="divide-y divide-border" aria-busy="true">
              {[0, 1].map((slot) => (
                <div key={slot} className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0">
                  <Skeleton className="h-[78px] w-[52px] shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <Skeleton className="h-4 w-44" />
                    <Skeleton className="h-3 w-28" />
                    <Skeleton className="h-1.5 w-full max-w-xs" />
                  </div>
                </div>
              ))}
            </div>
          ) : recentBooksError && recentBooks.length === 0 ? (
            <Alert tone="error">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span>{recentBooksError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 bg-card sm:w-auto"
                  onClick={() => void retryRecentBooks()}
                >
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : readingNowBooks.length === 0 ? (
            <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
              <p className="text-sm text-muted-foreground">Nenhum livro em andamento no momento.</p>
              <Button asChild size="sm" variant="outline" className="shrink-0">
                <Link href="/books">Ir para estante</Link>
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {readingNowBooks.map((book) => {
                const progress = calculateBookProgress(
                  book.details.currentPage,
                  book.details.totalPages,
                );
                const isUpdating = pendingBookId === book.id;
                const isComplete = progress.currentPage >= progress.totalPages;
                return (
                  <li
                    key={book.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 sm:gap-4"
                  >
                    <Link
                      href={bookResumeHref(book.id)}
                      className="group flex min-w-0 flex-1 items-center gap-3.5"
                    >
                      <BookCover
                        title={book.title}
                        author={book.details.author}
                        coverUrl={book.coverUrl}
                        size="sm"
                        priority
                        className="shadow-none"
                      />
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-foreground group-hover:underline">
                            {book.title}
                          </h3>
                          <p className="truncate text-xs text-muted-foreground">
                            {book.details.author}
                          </p>
                        </div>
                        <div className="max-w-sm space-y-1">
                          <Progress
                            value={progress.percentage}
                            tone="success"
                            size="sm"
                            label={`Progresso de leitura de ${book.title}`}
                            valueText={`Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%)`}
                          />
                          <p className="font-metric text-xs text-muted-foreground">
                            {progress.currentPage}/{progress.totalPages} p. · {progress.percentage}%
                          </p>
                        </div>
                      </div>
                    </Link>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="font-metric min-h-9 shrink-0 text-xs"
                      disabled={isUpdating || isComplete}
                      onClick={() => void handleQuickIncrementBook(book)}
                    >
                      {isUpdating ? (
                        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      ) : isComplete ? (
                        'Concluído'
                      ) : (
                        '+10 págs'
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
