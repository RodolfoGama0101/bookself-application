'use client';

import {
  calculateBibleProgress,
  calculateBookProgress,
  calculateReadingStreak,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { ArrowRight, BookOpen, Flame, Library, Sparkles } from 'lucide-react';
import Link from 'next/link';
import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Visão Geral</h1>
          <p className="text-sm text-muted-foreground">
            Acompanhe seus livros, planos de leitura bíblica e constância diária.
          </p>
        </div>

        <div className="flex gap-2">
          <Link href="/bible">
            <Button variant="outline" size="sm">
              Abrir Bíblia
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
          <Link href="/books">
            <Button size="sm">
              Gerenciar Livros
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Livros na Estante</CardDescription>
              <Library className="h-4 w-4 text-primary" />
            </div>
            <CardTitle className="text-3xl">{booksStats.total}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {booksStats.reading} lendo agora · {booksStats.completed} concluídos
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Páginas Lidas</CardDescription>
              <Sparkles className="h-4 w-4 text-primary" />
            </div>
            <CardTitle className="text-3xl">{booksStats.pagesRead}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Soma do progresso acumulado em seus livros
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Leitura da Bíblia</CardDescription>
              <BookOpen className="h-4 w-4 text-primary" />
            </div>
            <CardTitle className="text-3xl">{bibleSummary.percentage}%</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-muted-foreground">
            <Progress value={bibleSummary.percentage} />
            <p>
              {bibleSummary.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos (
              {activePlan?.name ?? 'Sem plano'})
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Streak Bíblico</CardDescription>
              <Flame className="h-4 w-4 text-primary" />
            </div>
            <CardTitle className="text-3xl">{streak.currentStreakDays} dias</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Recorde histórico: {streak.longestStreakDays} dias
          </CardContent>
        </Card>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Lendo Agora</CardTitle>
              <CardDescription>Livros em andamento na sua estante</CardDescription>
            </div>
            <Link href="/books">
              <Button variant="ghost" size="sm">
                Ver todos
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-4">
            {readingNow.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum livro marcado como em andamento. Adicione um livro na aba Livros.
              </p>
            ) : (
              readingNow.map((book) => {
                const progress = calculateBookProgress(
                  book.details.currentPage,
                  book.details.totalPages,
                );
                return (
                  <div key={book.id} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium leading-tight">{book.title}</p>
                        <p className="text-xs text-muted-foreground">{book.details.author}</p>
                      </div>
                      <Badge variant="secondary">{progress.percentage}%</Badge>
                    </div>
                    <Progress value={progress.percentage} />
                    <p className="text-xs text-muted-foreground">
                      Página {progress.currentPage} de {progress.totalPages} (faltam{' '}
                      {progress.remainingPages})
                    </p>
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Resumo por Testamento</CardTitle>
              <CardDescription>
                {activePlan ? `Plano ativo: ${activePlan.name}` : 'Crie seu primeiro plano bíblico'}
              </CardDescription>
            </div>
            <Link href="/bible">
              <Button variant="ghost" size="sm">
                Marcar capítulos
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium">Antigo Testamento</span>
                <span className="text-muted-foreground">
                  {bibleSummary.oldTestament.completed}/{bibleSummary.oldTestament.total} (
                  {bibleSummary.oldTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.oldTestament.percentage} />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span className="font-medium">Novo Testamento</span>
                <span className="text-muted-foreground">
                  {bibleSummary.newTestament.completed}/{bibleSummary.newTestament.total} (
                  {bibleSummary.newTestament.percentage}%)
                </span>
              </div>
              <Progress value={bibleSummary.newTestament.percentage} />
            </div>

            <div className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
              {bibleSummary.completedBooks} de 66 livros bíblicos concluídos neste ciclo ·{' '}
              <Link href="/media" className="font-medium text-primary underline">
                {mediaItems.length} itens em Mídias (filmes, séries e músicas)
              </Link>
              .
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
