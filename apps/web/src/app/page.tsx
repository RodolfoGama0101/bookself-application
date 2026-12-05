'use client';

import {
  BIBLE_BOOKS,
  BIBLE_TRANSLATION,
  calculateBibleProgress,
  calculateBookProgress,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { BookOpen, Film, Flame, Library, Music, Tv } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { BookCover } from '@/components/book-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

export default function DashboardPage() {
  const { activePlan, activity, books, booksSummary, mediaItems, queries, syncNow } = useBookself();

  const failedQueries = (['summary', 'plans', 'books', 'media'] as const).filter(
    (domain) => queries[domain].status === 'error',
  );

  const bibleSummary = useMemo(
    () => calculateBibleProgress(activePlan?.completedChapters ?? {}),
    [activePlan],
  );

  const completedMap = useMemo(() => activePlan?.completedChapters ?? {}, [activePlan]);

  const currentStreak = activity?.currentStreakDays ?? 0;
  const longestStreak = activity?.longestStreakDays ?? 0;

  const recentWeek = useMemo(() => {
    const todayStr = activity?.today ?? new Date().toISOString().slice(0, 10);
    const today = new Date(`${todayStr}T00:00:00Z`);
    const days = activity?.recentDays ?? activity?.days;
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(today);
      date.setUTCDate(today.getUTCDate() - (6 - index));
      const iso = date.toISOString().slice(0, 10);
      const count = days?.[iso] ?? 0;
      return {
        iso,
        label: WEEKDAY_INITIALS[date.getUTCDay()] ?? 'D',
        active: count > 0,
        count,
        isToday: iso === todayStr,
      };
    });
  }, [activity]);

  const booksStats = useMemo(() => {
    if (booksSummary) {
      return {
        total: booksSummary.total,
        reading: booksSummary.inProgress,
        completed: booksSummary.completed,
        pagesRead: booksSummary.pagesReadTotal,
      };
    }

    let reading = 0;
    let completed = 0;
    let pagesRead = 0;

    for (const book of books) {
      pagesRead += book.details.currentPage;
      if (book.status === 'in_progress') reading += 1;
      if (book.status === 'completed') completed += 1;
    }

    return {
      total: books.length,
      reading,
      completed,
      pagesRead,
    };
  }, [books, booksSummary]);

  const mediaStats = useMemo(() => {
    let movies = 0;
    let series = 0;
    let music = 0;
    for (const item of mediaItems) {
      if (item.type === 'movie') movies += 1;
      else if (item.type === 'series') series += 1;
      else if (item.type === 'music') music += 1;
    }
    return {
      total: mediaItems.length,
      movies,
      series,
      music,
    };
  }, [mediaItems]);

  const readingNow = useMemo(
    () => books.filter((book) => book.status === 'in_progress').slice(0, 4),
    [books],
  );

  const oldTestamentBooks = useMemo(() => BIBLE_BOOKS.filter((b) => b.testament === 'OT'), []);
  const newTestamentBooks = useMemo(() => BIBLE_BOOKS.filter((b) => b.testament === 'NT'), []);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Visão geral"
        description="Acompanhe seus livros, planos de leitura bíblica e constância diária em um só lugar."
        actions={
          <>
            <Link href="/bible" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              Continuar Bíblia
            </Link>
            <Link href="/books" className={buttonVariants({ size: 'sm' })}>
              Abrir estante
            </Link>
          </>
        }
      />

      {failedQueries.length > 0 ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>
            Algumas seções não puderam ser carregadas ({failedQueries.join(', ')}). Os números
            exibidos podem estar em cache.
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void syncNow()}>
            Tentar novamente
          </Button>
        </Alert>
      ) : null}

      <section className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Card className="flex flex-col justify-between p-6 sm:p-7">
          <div className="space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {activePlan ? `Plano ativo: ${activePlan.name}` : 'Sem plano bíblico ativo'}
                  </p>
                  <Badge variant="outline" className="px-2 py-0 text-[10px]">
                    {BIBLE_TRANSLATION.code}
                  </Badge>
                </div>
                <h2 className="font-serif text-lg font-semibold tracking-[-0.01em] text-foreground">
                  Leitura bíblica ({BIBLE_TRANSLATION.name})
                </h2>
              </div>
              <Link
                href="/bible"
                className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2.5' })}
              >
                {activePlan ? 'Abrir plano' : 'Gerenciar planos'}
              </Link>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
              <span className="text-4xl font-bold tracking-[-0.03em] tabular-nums text-foreground sm:text-5xl">
                {bibleSummary.percentage}%
              </span>
              <div className="space-y-0.5 text-xs text-muted-foreground">
                <p className="font-medium tabular-nums text-foreground">
                  {bibleSummary.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos lidos
                </p>
                <p className="tabular-nums">
                  {bibleSummary.completedBooks} de {TOTAL_BIBLE_BOOKS} livros concluídos
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div
                className="flex items-center gap-3"
                aria-label="Panorama dos 66 livros da Bíblia ARC"
              >
                <div className="flex flex-[39] items-center gap-[2px]">
                  {oldTestamentBooks.map((book) => {
                    const read = (completedMap[book.code] ?? []).length;
                    const stateColor =
                      read >= book.chapters ? 'bg-primary' : read > 0 ? 'bg-info' : 'bg-muted';
                    return (
                      <Link
                        key={book.code}
                        href={`/bible?book=${book.code}`}
                        title={`${book.namePt} (${book.abbrPt}): ${read}/${book.chapters} capítulos`}
                        aria-label={`${book.namePt}: ${read} de ${book.chapters} capítulos`}
                        className={cn(
                          'h-7 flex-1 rounded-[2px] transition-opacity hover:opacity-80',
                          stateColor,
                        )}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-[27] items-center gap-[2px]">
                  {newTestamentBooks.map((book) => {
                    const read = (completedMap[book.code] ?? []).length;
                    const stateColor =
                      read >= book.chapters ? 'bg-primary' : read > 0 ? 'bg-info' : 'bg-muted';
                    return (
                      <Link
                        key={book.code}
                        href={`/bible?book=${book.code}`}
                        title={`${book.namePt} (${book.abbrPt}): ${read}/${book.chapters} capítulos`}
                        aria-label={`${book.namePt}: ${read} de ${book.chapters} capítulos`}
                        className={cn(
                          'h-7 flex-1 rounded-[2px] transition-opacity hover:opacity-80',
                          stateColor,
                        )}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                <span>Antigo Testamento (39 livros)</span>
                <span>Novo Testamento (27 livros)</span>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-4 border-t border-border/80 pt-5 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Antigo Testamento</span>
                <span className="tabular-nums text-muted-foreground">
                  {bibleSummary.oldTestament.completed}/{bibleSummary.oldTestament.total} (
                  {bibleSummary.oldTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.oldTestament.percentage} tone="primary" size="sm" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Novo Testamento</span>
                <span className="tabular-nums text-muted-foreground">
                  {bibleSummary.newTestament.completed}/{bibleSummary.newTestament.total} (
                  {bibleSummary.newTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.newTestament.percentage} tone="info" size="sm" />
            </div>
          </div>
        </Card>

        <Card className="flex flex-col justify-between p-6 sm:p-7">
          <div className="grid grid-cols-2 gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-secondary text-primary">
                  <Library className="h-3.5 w-3.5" />
                </span>
                <span>Livros na estante</span>
              </div>
              <p className="text-3xl font-bold tracking-[-0.02em] tabular-nums text-foreground">
                {booksStats.total}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground tabular-nums">
                {booksStats.reading} lendo, {booksStats.completed} concluídos
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-info-subtle text-info-foreground">
                  <BookOpen className="h-3.5 w-3.5" />
                </span>
                <span>Páginas lidas</span>
              </div>
              <p className="text-3xl font-bold tracking-[-0.02em] tabular-nums text-foreground">
                {booksStats.pagesRead}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Páginas acumuladas na estante
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4 border-t border-border/80 pt-5">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-warning-subtle text-warning-foreground">
                    <Flame className="h-3.5 w-3.5" />
                  </span>
                  <span>Constância diária</span>
                </div>
                <p className="text-3xl font-bold tracking-[-0.02em] tabular-nums text-foreground">
                  {currentStreak} {currentStreak === 1 ? 'dia' : 'dias'}
                </p>
              </div>
              <Badge variant="outline" className="tabular-nums">
                Recorde: {longestStreak} dias
              </Badge>
            </div>

            <div className="space-y-2">
              <div className="grid grid-cols-7 gap-2">
                {recentWeek.map((day) => (
                  <div key={day.iso} className="flex flex-col items-center gap-1.5">
                    <span
                      title={`${day.iso}: ${day.count} registros`}
                      className={cn(
                        'h-2.5 w-full rounded-full transition-colors',
                        day.active ? 'bg-warning' : 'bg-muted',
                        day.isToday && 'ring-2 ring-primary/40 ring-offset-2 ring-offset-card',
                      )}
                    />
                    <span
                      className={cn(
                        'text-[11px] tabular-nums',
                        day.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {day.label}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">Atividade dos últimos 7 dias</p>
            </div>
          </div>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Lendo agora</CardTitle>
              <CardDescription>Livros em andamento na sua estante</CardDescription>
            </div>
            <Link
              href="/books"
              className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2.5' })}
            >
              Ver todos
            </Link>
          </CardHeader>

          <CardContent className="space-y-3">
            {readingNow.length === 0 ? (
              <EmptyState
                icon={Library}
                title="Nenhum livro em andamento"
                description="Adicione um título ou marque um livro como Lendo para acompanhar seu progresso por páginas."
                action={
                  <Link href="/books" className={buttonVariants({ size: 'sm', variant: 'soft' })}>
                    Ir para estante
                  </Link>
                }
              />
            ) : (
              readingNow.map((book) => {
                const progress = calculateBookProgress(
                  book.details.currentPage,
                  book.details.totalPages,
                );
                return (
                  <Link
                    key={book.id}
                    href="/books"
                    className="flex items-start gap-4 rounded-xl border border-border/80 bg-surface-subtle/50 p-3.5 transition-colors hover:border-primary/40"
                  >
                    <BookCover
                      title={book.title}
                      author={book.details.author}
                      coverUrl={book.coverUrl}
                      size="xs"
                    />

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-serif truncate text-sm font-semibold text-foreground">
                            {book.title}
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            {book.details.author}
                          </p>
                        </div>
                        <Badge variant="secondary" className="shrink-0 tabular-nums">
                          {progress.percentage}%
                        </Badge>
                      </div>

                      <Progress value={progress.percentage} size="sm" />

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                        <span>
                          Página {progress.currentPage} de {progress.totalPages}
                        </span>
                        <span>Faltam {progress.remainingPages} páginas</span>
                      </div>
                    </div>
                  </Link>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between">
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Catálogo de mídias</CardTitle>
              <CardDescription>Filmes, séries e álbuns</CardDescription>
            </div>
            <Link
              href="/media"
              className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'px-2.5' })}
            >
              Abrir catálogo
            </Link>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="rounded-xl border border-border/80 bg-surface-subtle/50 p-4">
              <p className="text-xs font-medium text-muted-foreground">Total registrado</p>
              <p className="mt-1 text-3xl font-bold tracking-[-0.02em] tabular-nums text-foreground">
                {mediaStats.total} {mediaStats.total === 1 ? 'item' : 'itens'}
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-border/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-secondary text-primary">
                    <Film className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm font-medium text-foreground">Filmes</span>
                </div>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {mediaStats.movies}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-info-subtle text-info-foreground">
                    <Tv className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm font-medium text-foreground">Séries</span>
                </div>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {mediaStats.series}
                </span>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-border/70 px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-success-subtle text-success-foreground">
                    <Music className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-sm font-medium text-foreground">Músicas</span>
                </div>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {mediaStats.music}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
