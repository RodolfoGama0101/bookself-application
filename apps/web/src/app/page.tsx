'use client';

import {
  buildBibleReadingGuidance,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  combineDashboardStreaks,
  extractApiErrorMessage,
  formatBibleReadingBatchLabel,
  pickFeaturedQuote,
  SyncMutationError,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  BookOpen,
  Check,
  Film,
  Flame,
  Library,
  Loader2,
  NotebookPen,
  Plus,
  Quote,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { DashboardResume } from '@/components/dashboard-resume';
import {
  ActionFeedbackBanner,
  type ActionFeedbackTone,
} from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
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

function formatTodayHeaderSubtitle(todayIso?: string): string {
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00Z`) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    return 'Sua biblioteca pessoal';
  }
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: todayIso ? 'UTC' : undefined,
  }).format(baseDate);
  const capitalized = formatted.charAt(0).toUpperCase() + formatted.slice(1);
  return `${capitalized} · Sua biblioteca pessoal`;
}

function formatActivityDateLabel(occurredAt: string): string {
  const parsed = Date.parse(occurredAt);
  if (Number.isNaN(parsed)) return '';
  const now = Date.now();
  const diffHours = Math.floor((now - parsed) / 3_600_000);
  if (diffHours < 1) return 'Agora';
  if (diffHours < 24) return `Há ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Ontem';
  if (diffDays < 7) return `Há ${diffDays} dias`;
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(
    new Date(parsed),
  );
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

export default function DashboardPage() {
  const {
    activePlan,
    bibleSummary,
    booksSummary,
    dashboardSummary,
    mediaSummary,
    recentBooks,
    queries,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    logReadingSession,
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
    () => combineDashboardStreaks(dashboardSummary?.reading, bibleSummary, bibleSummary?.today),
    [bibleSummary, dashboardSummary?.reading],
  );

  const bibleGuidance = useMemo(() => {
    if (!activePlan) return null;
    return buildBibleReadingGuidance(activePlan, bibleSummary?.today ?? combinedStreak.today);
  }, [activePlan, bibleSummary?.today, combinedStreak.today]);

  const featuredQuote = useMemo(
    () => pickFeaturedQuote(recentBooks, dashboardSummary?.reading?.featuredQuote),
    [dashboardSummary?.reading?.featuredQuote, recentBooks],
  );

  const recentActivity = useMemo(() => {
    const items = dashboardSummary?.reading?.recentActivity ?? [];
    if (items.length > 0) {
      return items.map((item) => ({
        id: item.id,
        title: item.title,
        detail: item.detail,
        timeLabel: formatActivityDateLabel(item.occurredAt),
        tone: item.detail.startsWith('Concluiu') ? ('success' as const) : ('primary' as const),
      }));
    }
    return recentBooks.slice(0, 3).map((book) => ({
      id: `book-${book.id}`,
      title: book.title,
      detail: `Página ${book.details.currentPage} de ${book.details.totalPages}`,
      timeLabel: formatActivityDateLabel(book.updatedAt),
      tone: 'neutral' as const,
    }));
  }, [dashboardSummary?.reading?.recentActivity, recentBooks]);

  const booksStats = useMemo(
    () => ({
      total: booksSummary?.total ?? 0,
      reading: booksSummary?.inProgress ?? 0,
      completed: booksSummary?.completed ?? 0,
      pagesRead: booksSummary?.pagesReadTotal ?? 0,
    }),
    [booksSummary],
  );

  const booksCompletionPct = useMemo(() => {
    if (booksStats.total <= 0) return 0;
    return Math.min(100, Math.round((booksStats.completed / booksStats.total) * 100));
  }, [booksStats.completed, booksStats.total]);

  const mediaStats = useMemo(
    () => ({
      total: mediaSummary?.total ?? 0,
      movies: mediaSummary?.movies ?? 0,
      series: mediaSummary?.series ?? 0,
      music: mediaSummary?.music ?? 0,
    }),
    [mediaSummary],
  );

  const headerSubtitle = useMemo(
    () => formatTodayHeaderSubtitle(bibleSummary?.today ?? dashboardSummary?.reading?.today),
    [bibleSummary?.today, dashboardSummary?.reading?.today],
  );

  const readingNowBooks = useMemo(
    () => recentBooks.filter((book) => book.status === 'in_progress').slice(0, 3),
    [recentBooks],
  );

  async function handleQuickIncrementBook(book: BookItem) {
    if (pendingBookId) return;
    const nextPage = Math.min(book.details.totalPages, book.details.currentPage + 10);
    if (nextPage <= book.details.currentPage) return;

    setPendingBookId(book.id);
    setFeedback(null);
    try {
      const outcome = await logReadingSession({
        bookId: book.id,
        kind: 'reading',
        source: 'progress_advance',
        toPage: nextPage,
        note: '',
        syncBookProgress: true,
      });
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
          : `${label} marcado como lido!`,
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

  const todayChapterCards = useMemo(() => {
    if (!activePlan || !bibleGuidance) return [];
    if (bibleGuidance.todayGroups.length > 0) {
      return bibleGuidance.todayGroups.map((group) => ({
        key: `${activePlan.id}:${group.bookCode}:${group.chapters.join(',')}`,
        bookCode: group.bookCode,
        chapters: group.chapters,
        title: formatChapterGroupRange(group.book.namePt, group.chapters),
        subtitle: `${group.book.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} · ${group.chapters.length} ${group.chapters.length === 1 ? 'capítulo' : 'capítulos'}`,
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
          subtitle: `${next.book.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} · 1 capítulo`,
        },
      ];
    }
    return [];
  }, [activePlan, bibleGuidance]);

  const bibleTodaySummaryText = useMemo(() => {
    if (!bibleGuidance) return null;
    if (bibleGuidance.todaySummaryLabel) return bibleGuidance.todaySummaryLabel;
    if (bibleGuidance.todayGroups.length > 0) {
      return formatBibleReadingBatchLabel(bibleGuidance.todayGroups);
    }
    if (bibleGuidance.nextChapter) {
      return `${bibleGuidance.nextChapter.book.namePt} ${bibleGuidance.nextChapter.chapter}`;
    }
    return null;
  }, [bibleGuidance]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Sua biblioteca"
        description={headerSubtitle}
        className="border-0 pb-0"
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link href="/books?new=1">
                <Plus aria-hidden="true" className="h-4 w-4" />
                Adicionar item
              </Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/reading?log=1">
                <NotebookPen aria-hidden="true" className="h-4 w-4" />+ Registrar leitura
              </Link>
            </Button>
          </>
        }
      />

      <DashboardResume />

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {summaryError ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {summaryError}
            {booksSummary || bibleSummary ? ' Exibindo os últimos dados em cache.' : ''}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void retryDashboard()}>
            Tentar novamente
          </Button>
        </Alert>
      ) : null}

      <section
        aria-label="Indicadores principais"
        className={cn(
          'grid grid-cols-1 gap-4 sm:grid-cols-2',
          showHomeStreak ? 'lg:grid-cols-4' : 'lg:grid-cols-3',
        )}
      >
        {summaryLoading ? (
          (showHomeStreak ? [0, 1, 2, 3] : [0, 1, 2]).map((slot) => (
            <Card key={slot} className="space-y-3 p-5" aria-busy="true">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-8 w-24" />
              <Skeleton className="h-2.5 w-full" />
              <Skeleton className="h-3 w-36" />
            </Card>
          ))
        ) : (
          <>
            <Card className="flex flex-col justify-between space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  Livros na estante
                </span>
                <Library aria-hidden="true" className="h-4 w-4 text-success" />
              </div>
              <p className="font-metric text-2xl font-semibold text-foreground">
                {booksStats.completed} / {booksStats.total}
              </p>
              <div className="space-y-1.5">
                <Progress
                  value={booksCompletionPct}
                  tone="success"
                  size="sm"
                  label="Livros concluídos na estante"
                  valueText={`${booksCompletionPct}% concluídos`}
                />
                <p className="font-metric text-[11px] text-muted-foreground">
                  {booksStats.reading} lendo · {booksStats.pagesRead} págs lidas
                </p>
              </div>
            </Card>

            <Card className="flex flex-col justify-between space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Bíblia Lida</span>
                <BookOpen aria-hidden="true" className="h-4 w-4 text-primary" />
              </div>
              <p className="font-metric text-2xl font-semibold text-foreground">
                {bibleMetrics.completedChapters} / {TOTAL_BIBLE_CHAPTERS}
              </p>
              <div className="space-y-1.5">
                <Progress
                  value={bibleMetrics.percentage}
                  tone="primary"
                  size="sm"
                  label="Progresso de leitura bíblica"
                  valueText={`${bibleMetrics.percentage}% da Bíblia`}
                />
                <p className="font-metric text-[11px] text-muted-foreground">
                  {bibleMetrics.percentage}% · {bibleMetrics.completedBooks}/{TOTAL_BIBLE_BOOKS}{' '}
                  livros
                </p>
              </div>
            </Card>

            {showHomeStreak ? (
              <Card className="flex flex-col justify-between space-y-3 p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">
                    Sequência Atual
                  </span>
                  <Flame aria-hidden="true" className="h-4 w-4 text-warning" />
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <p className="font-metric text-2xl font-semibold text-foreground">
                    {combinedStreak.currentStreakDays}{' '}
                    {combinedStreak.currentStreakDays === 1 ? 'dia' : 'dias'}
                  </p>
                  <span className="font-metric text-[11px] text-muted-foreground">
                    Recorde: {combinedStreak.longestStreakDays}d
                  </span>
                </div>
                <div
                  aria-label="Atividade dos últimos 7 dias"
                  className="flex items-center justify-between gap-1 pt-0.5"
                >
                  {combinedStreak.weekDays.map((day) => (
                    <span
                      key={day.iso}
                      title={`${day.iso}: ${day.count} ${day.count === 1 ? 'registro' : 'registros'}`}
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded-full font-metric text-[11px] font-medium transition-colors',
                        day.isToday && day.active
                          ? 'bg-primary text-primary-foreground'
                          : day.active
                            ? 'bg-success-subtle text-success-foreground'
                            : 'bg-surface-subtle text-muted-foreground',
                        day.isToday &&
                          !day.active &&
                          'ring-2 ring-primary/40 ring-offset-1 ring-offset-card',
                      )}
                    >
                      {day.label}
                    </span>
                  ))}
                </div>
              </Card>
            ) : null}

            <Card className="flex flex-col justify-between space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Mídias na Lista</span>
                <Film aria-hidden="true" className="h-4 w-4 text-info" />
              </div>
              <p className="font-metric text-2xl font-semibold text-foreground">
                {mediaStats.total} {mediaStats.total === 1 ? 'item' : 'itens'}
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                <p className="text-xs text-muted-foreground tabular-nums">
                  {mediaStats.movies} filmes · {mediaStats.series} séries · {mediaStats.music}{' '}
                  álbuns
                </p>
                <Link
                  href="/media"
                  className="shrink-0 text-xs font-semibold text-primary hover:underline"
                >
                  Abrir
                </Link>
              </div>
            </Card>
          </>
        )}
      </section>

      <section className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="space-y-5 lg:col-span-8">
          <Card className="min-w-0">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Lendo agora</CardTitle>
                <CardDescription>Avance suas páginas direto da página inicial</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm" className="px-2.5">
                <Link href="/books">Ver todos</Link>
              </Button>
            </CardHeader>

            <CardContent>
              {summaryLoading || recentBooksLoading ? (
                <div
                  className="grid grid-cols-1 gap-4 sm:grid-cols-3"
                  aria-busy="true"
                  aria-label="Carregando leituras em andamento"
                >
                  {[0, 1, 2].map((slot) => (
                    <Skeleton key={slot} className="h-64 w-full rounded-xl" />
                  ))}
                </div>
              ) : recentBooksError && recentBooks.length === 0 ? (
                <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
                  <span>{recentBooksError}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void retryRecentBooks()}
                  >
                    Tentar novamente
                  </Button>
                </Alert>
              ) : readingNowBooks.length === 0 ? (
                <EmptyState
                  icon={Library}
                  title="Nenhum livro em andamento"
                  description="Adicione um título ou marque um livro como Lendo para acompanhar seu progresso por páginas."
                  action={
                    <Button asChild size="sm" variant="soft">
                      <Link href="/books">Ir para estante</Link>
                    </Button>
                  }
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {readingNowBooks.map((book) => {
                    const progress = calculateBookProgress(
                      book.details.currentPage,
                      book.details.totalPages,
                    );
                    const isUpdating = pendingBookId === book.id;
                    const isComplete = progress.currentPage >= progress.totalPages;
                    return (
                      <article
                        key={book.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5"
                      >
                        <Link href={bookResumeHref(book.id)} className="group space-y-3">
                          <div className="flex justify-center rounded-lg bg-surface-subtle py-3">
                            <BookCover
                              title={book.title}
                              author={book.details.author}
                              coverUrl={book.coverUrl}
                              size="md"
                            />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <h3 className="line-clamp-1 font-serif text-base font-semibold text-foreground group-hover:text-primary">
                              {book.title}
                            </h3>
                            <p className="truncate text-xs text-muted-foreground">
                              {book.details.author}
                            </p>
                          </div>
                        </Link>

                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between font-metric text-[11px] text-muted-foreground">
                            <span>{progress.percentage}%</span>
                            <span>
                              {progress.currentPage} / {progress.totalPages} p.
                            </span>
                          </div>
                          <Progress
                            value={progress.percentage}
                            label={`Progresso de leitura de ${book.title}`}
                            valueText={`Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%)`}
                            size="sm"
                          />
                          <Button
                            type="button"
                            variant="soft"
                            size="sm"
                            className="w-full rounded-full font-metric text-xs"
                            disabled={isUpdating || isComplete}
                            onClick={() => void handleQuickIncrementBook(book)}
                          >
                            {isUpdating ? (
                              <>
                                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                                Salvando...
                              </>
                            ) : isComplete ? (
                              'Concluído'
                            ) : (
                              '+10 págs'
                            )}
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0">
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <BookOpen aria-hidden="true" className="h-4 w-4 text-primary" />
                  <CardTitle>Leitura Bíblica de Hoje</CardTitle>
                </div>
                <CardDescription>
                  {activePlan
                    ? `${activePlan.name}${bibleTodaySummaryText ? ` · ${bibleTodaySummaryText}` : ''}`
                    : 'Organize seu plano diário e conclua capítulos com um clique'}
                </CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm" className="px-2.5">
                <Link href="/bible">Abrir plano completo</Link>
              </Button>
            </CardHeader>

            <CardContent>
              {!activePlan ? (
                bibleSummary?.activePlanId && queries.plans.status === 'loading' ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-busy="true">
                    <Skeleton className="h-20 w-full rounded-xl" />
                    <Skeleton className="h-20 w-full rounded-xl" />
                  </div>
                ) : (
                  <EmptyState
                    icon={BookOpen}
                    title="Nenhum plano bíblico ativo"
                    description="Crie ou ative um plano de leitura para acompanhar sua meta diária de capítulos."
                    action={
                      <Button asChild size="sm" variant="soft">
                        <Link href="/bible?new=1">Começar um plano</Link>
                      </Button>
                    }
                  />
                )
              ) : bibleGuidance?.status === 'done_today' ||
                bibleGuidance?.status === 'completed' ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/30 bg-success-subtle/60 p-4">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-success text-white">
                      <Check aria-hidden="true" className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-success-foreground">
                        {bibleGuidance.status === 'completed'
                          ? 'Plano bíblico concluído!'
                          : 'Leitura bíblica de hoje concluída'}
                      </p>
                      <p className="text-xs text-success-foreground/80">
                        {bibleMetrics.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos lidos
                        no plano.
                      </p>
                    </div>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link href="/bible">Ver plano</Link>
                  </Button>
                </div>
              ) : todayChapterCards.length > 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {todayChapterCards.map((card) => {
                    const isMarked = Boolean(markedGroupKeys[card.key]);
                    const isPending = pendingGroupKey === card.key;
                    return (
                      <div
                        key={card.key}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/50 p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {card.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">{card.subtitle}</p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant={isMarked ? 'soft' : 'outline'}
                          disabled={isPending || isMarked}
                          className={cn(
                            'shrink-0 rounded-full font-metric text-xs',
                            isMarked && 'bg-success-subtle text-success-foreground',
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
                              Lido <Check aria-hidden="true" className="h-3.5 w-3.5" />
                            </>
                          ) : (
                            'Marcar como lido'
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-surface-subtle/40 p-4">
                  <p className="text-sm text-muted-foreground">
                    {bibleGuidance?.status === 'paused'
                      ? 'Seu plano está pausado no momento.'
                      : 'Confira o calendário do seu plano bíblico.'}
                  </p>
                  <Button asChild size="sm" variant="soft">
                    <Link href="/bible">Abrir Bíblia</Link>
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-5 lg:col-span-4">
          <Card className="min-w-0">
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle>Atividade Recente</CardTitle>
              <Link href="/reading" className="text-xs font-semibold text-primary hover:underline">
                Histórico
              </Link>
            </CardHeader>
            <CardContent>
              {summaryLoading ? (
                <div className="space-y-3" aria-busy="true">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                </div>
              ) : recentActivity.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Suas sessões de leitura e avanços de páginas aparecerão aqui.
                </p>
              ) : (
                <ul className="space-y-4">
                  {recentActivity.map((item) => (
                    <li key={item.id} className="flex items-start gap-3">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full',
                          item.tone === 'success'
                            ? 'bg-success'
                            : item.tone === 'primary'
                              ? 'bg-primary'
                              : 'bg-muted-foreground/50',
                        )}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-foreground">
                          <span className="font-semibold">{item.title}</span>
                          {' · '}
                          <span className="text-muted-foreground">{item.detail}</span>
                        </p>
                        {item.timeLabel ? (
                          <p className="font-metric text-[11px] text-muted-foreground">
                            {item.timeLabel}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="border-primary/20 bg-secondary/50 p-6">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-primary">
                <Quote aria-hidden="true" className="h-4 w-4" />
                <span className="font-metric text-xs font-medium">Citação salva em destaque</span>
              </div>
              {featuredQuote ? (
                <>
                  <blockquote className="font-serif text-lg italic leading-relaxed text-foreground">
                    “{featuredQuote.text}”
                  </blockquote>
                  <p className="text-xs font-semibold text-muted-foreground">
                    — {featuredQuote.sourceAuthor ? `${featuredQuote.sourceAuthor}, ` : ''}
                    {featuredQuote.sourceTitle}
                  </p>
                </>
              ) : (
                <div className="space-y-2.5">
                  <p className="font-serif text-base italic leading-relaxed text-foreground/90">
                    “A leitura de bons livros é uma conversa com as melhores mentes dos séculos
                    passados.”
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Registre uma nota em uma sessão de leitura ou na ficha de um livro para
                    destacá-la aqui.
                  </p>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/reading?log=1">Registrar nota</Link>
                  </Button>
                </div>
              )}
            </div>
          </Card>
        </div>
      </section>
    </div>
  );
}
