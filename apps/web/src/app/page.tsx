'use client';

import {
  calculateBibleProgress,
  calculateBookProgress,
  calculateReadingStreak,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { ArrowRight, BookOpen, Clapperboard, Flame, Layers, Library } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { StatCard } from '@/components/ui/stat-card';
import { useBookself } from '@/lib/bookself-provider';

export default function DashboardPage() {
  const { activePlan, activityDays, books, mediaItems } = useBookself();

  const bibleSummary = useMemo(
    () => calculateBibleProgress(activePlan?.completedChapters ?? {}),
    [activePlan],
  );

  const streak = useMemo(() => {
    const activeDates = Object.entries(activityDays)
      .filter(([, count]) => count > 0)
      .map(([date]) => date);
    return calculateReadingStreak(activeDates, new Date().toISOString().slice(0, 10));
  }, [activityDays]);

  const booksStats = useMemo(() => {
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
  }, [books]);

  const readingNow = useMemo(
    () => books.filter((book) => book.status === 'in_progress').slice(0, 4),
    [books],
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Visão Geral"
        description="Acompanhe seus livros, planos de leitura bíblica e constância diária em um só lugar."
        actions={
          <>
            <Link href="/bible">
              <Button variant="outline" size="sm">
                Continuar Bíblia
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
            <Link href="/books">
              <Button size="sm">
                Abrir Estante
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </>
        }
      />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Livros na Estante"
          value={booksStats.total}
          icon={Library}
          tone="primary"
          subtitle={`${booksStats.reading} lendo agora · ${booksStats.completed} concluídos`}
        />

        <StatCard
          label="Páginas Lidas"
          value={booksStats.pagesRead}
          icon={Layers}
          tone="info"
          subtitle="Soma do progresso acumulado em seus livros"
        />

        <StatCard
          label="Leitura da Bíblia"
          value={`${bibleSummary.percentage}%`}
          icon={BookOpen}
          tone="primary"
          subtitle={`${bibleSummary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos (${activePlan?.name ?? 'Sem plano'})`}
        >
          <Progress value={bibleSummary.percentage} size="sm" />
        </StatCard>

        <StatCard
          label="Streak Bíblico"
          value={`${streak.currentStreakDays} dias`}
          icon={Flame}
          tone="warning"
          subtitle={`Recorde histórico: ${streak.longestStreakDays} dias`}
        />
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Lendo Agora</CardTitle>
              <CardDescription>Livros em andamento na sua estante</CardDescription>
            </div>
            <Link href="/books">
              <Button variant="ghost" size="sm">
                Ver todos
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>

          <CardContent className="space-y-3">
            {readingNow.length === 0 ? (
              <EmptyState
                icon={Library}
                title="Nenhum livro em andamento"
                description="Adicione um título ou marque um livro como Lendo para acompanhar seu progresso por páginas."
                action={
                  <Link href="/books">
                    <Button size="sm" variant="soft">
                      Ir para Estante
                    </Button>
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
                  <div
                    key={book.id}
                    className="flex items-start gap-3.5 rounded-xl border border-border/70 bg-surface-subtle/50 p-3.5 transition-colors hover:border-primary/30"
                  >
                    <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded-lg border border-border/80 bg-secondary text-primary">
                      {book.coverUrl ? (
                        <img
                          src={book.coverUrl}
                          alt={`Capa de ${book.title}`}
                          className="h-full w-full rounded-lg object-cover"
                        />
                      ) : (
                        <BookOpen className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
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

                      <p className="text-[11px] tabular-nums text-muted-foreground">
                        Página {progress.currentPage} de {progress.totalPages} · faltam{' '}
                        {progress.remainingPages}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <div>
              <CardTitle>Progresso Bíblico</CardTitle>
              <CardDescription>
                {activePlan ? `Plano ativo: ${activePlan.name}` : 'Crie seu primeiro plano bíblico'}
              </CardDescription>
            </div>
            <Link href="/bible">
              <Button variant="ghost" size="sm">
                Marcar capítulos
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-foreground">Antigo Testamento</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {bibleSummary.oldTestament.completed}/{bibleSummary.oldTestament.total} cap. (
                  {bibleSummary.oldTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.oldTestament.percentage} tone="primary" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm">
                <span className="font-medium text-foreground">Novo Testamento</span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {bibleSummary.newTestament.completed}/{bibleSummary.newTestament.total} cap. (
                  {bibleSummary.newTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.newTestament.percentage} tone="info" />
            </div>

            <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-surface-subtle/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <p className="text-xs font-semibold tabular-nums text-foreground">
                  {bibleSummary.completedBooks} de {TOTAL_BIBLE_BOOKS} livros bíblicos concluídos
                </p>
                <p className="text-xs text-muted-foreground">
                  Ciclo atual: {bibleSummary.completedChapters} capítulos lidos
                </p>
              </div>
              <Link
                href="/media"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-secondary"
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>{mediaItems.length} itens em Mídias</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
