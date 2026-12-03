'use client';

import { useMemo, useState } from 'react';
import {
  BIBLE_BOOKS,
  calculateBibleProgress,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';

type FilterMode = 'ALL' | Testament;

const INITIAL_DEMO_PROGRESS: Record<string, number[]> = {
  GEN: [1, 2, 3, 4, 5],
  PSA: [1, 23, 91, 119],
  JHN: [1, 2, 3],
};

export function BibleOverview() {
  const [filter, setFilter] = useState<FilterMode>('ALL');
  const [selectedBookCode, setSelectedBookCode] = useState<string>('GEN');
  const [completedByBook, setCompletedByBook] =
    useState<Record<string, number[]>>(INITIAL_DEMO_PROGRESS);

  const summary = useMemo(() => calculateBibleProgress(completedByBook), [completedByBook]);

  const filteredBooks = useMemo(() => {
    if (filter === 'ALL') return BIBLE_BOOKS;
    return BIBLE_BOOKS.filter((book) => book.testament === filter);
  }, [filter]);

  const selectedBook = useMemo(
    () => BIBLE_BOOKS.find((book) => book.code === selectedBookCode) ?? BIBLE_BOOKS[0],
    [selectedBookCode],
  );

  function toggleChapter(bookCode: string, chapter: number) {
    setCompletedByBook((prev) => {
      const current = prev[bookCode] ?? [];
      const exists = current.includes(chapter);
      const nextChapters = exists
        ? current.filter((item) => item !== chapter)
        : [...current, chapter].sort((a, b) => a - b);

      return {
        ...prev,
        [bookCode]: nextChapters,
      };
    });
  }

  return (
    <Card>
      <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CardTitle>Progresso de Leitura Bíblica</CardTitle>
            <Badge variant="secondary">{TOTAL_BIBLE_BOOKS} livros</Badge>
          </div>
          <CardDescription>
            {summary.completedChapters} de {TOTAL_BIBLE_CHAPTERS} capítulos lidos (
            {summary.percentage}
            %) · {summary.completedBooks} livros concluídos
          </CardDescription>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant={filter === 'ALL' ? 'default' : 'outline'}
            onClick={() => setFilter('ALL')}
          >
            Todos (66)
          </Button>
          <Button
            size="sm"
            variant={filter === 'OT' ? 'default' : 'outline'}
            onClick={() => setFilter('OT')}
          >
            AT ({summary.oldTestament.percentage}%)
          </Button>
          <Button
            size="sm"
            variant={filter === 'NT' ? 'default' : 'outline'}
            onClick={() => setFilter('NT')}
          >
            NT ({summary.newTestament.percentage}%)
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Progresso Geral</span>
            <span>
              AT {summary.oldTestament.completed}/{summary.oldTestament.total} · NT{' '}
              {summary.newTestament.completed}/{summary.newTestament.total}
            </span>
          </div>
          <Progress value={summary.percentage} />
        </div>

        <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
          <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
            {filteredBooks.map((book) => {
              const readCount = (completedByBook[book.code] ?? []).length;
              const isSelected = selectedBook?.code === book.code;
              const isDone = readCount === book.chapters;

              return (
                <button
                  key={book.code}
                  type="button"
                  onClick={() => setSelectedBookCode(book.code)}
                  className={`flex flex-col rounded-lg border p-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-primary bg-secondary/70'
                      : 'border-border hover:bg-secondary/40'
                  }`}
                >
                  <span className="truncate text-sm font-medium">{book.namePt}</span>
                  <span className="text-xs text-muted-foreground">
                    {readCount}/{book.chapters} cap. {isDone ? '✓' : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedBook ? (
            <div className="rounded-lg border bg-muted/30 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h4 className="font-semibold">{selectedBook.namePt}</h4>
                  <p className="text-xs text-muted-foreground">
                    {(completedByBook[selectedBook.code] ?? []).length} de {selectedBook.chapters}{' '}
                    capítulos marcados (demo local)
                  </p>
                </div>
                <Badge variant="outline">{selectedBook.testament === 'OT' ? 'AT' : 'NT'}</Badge>
              </div>

              <div className="grid max-h-56 grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-8">
                {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                  (chapter) => {
                    const isRead = (completedByBook[selectedBook.code] ?? []).includes(chapter);
                    return (
                      <button
                        key={chapter}
                        type="button"
                        onClick={() => toggleChapter(selectedBook.code, chapter)}
                        className={`h-8 rounded text-xs font-medium transition-colors ${
                          isRead
                            ? 'bg-primary text-primary-foreground'
                            : 'border bg-background hover:bg-secondary'
                        }`}
                      >
                        {chapter}
                      </button>
                    );
                  },
                )}
              </div>
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
