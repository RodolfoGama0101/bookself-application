'use client';

import {
  type BibleBook,
  BIBLE_TRANSLATION,
  getChapterButtonLabel,
  TOTAL_BIBLE_BOOKS,
} from '@bookself/shared';
import { ArrowRight, Check, CheckCheck, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import type { MutableRefObject, ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';

interface BibleChapterGridProps {
  book: BibleBook;
  readList: number[];
  readPct: number;
  quickBatchCount: number;
  nextUnreadChapter: number | null;
  batchPending: boolean;
  todayChapters: Set<number>;
  effectiveSelectedBookCode: string;
  effectiveHighlightChapter: number | null;
  shouldHighlightResume: boolean;
  previousBook: BibleBook | undefined;
  nextBook: BibleBook | undefined;
  chapterGridRef: MutableRefObject<HTMLDivElement | null>;
  chapterRefs: MutableRefObject<Map<number, HTMLButtonElement>>;
  targetChapterRef: MutableRefObject<HTMLButtonElement | null>;
  onChapterKeyDown: (
    event: React.KeyboardEvent<HTMLButtonElement>,
    chapter: number,
    totalChapters: number,
  ) => void;
  onToggleChapter: (chapter: number, completed: boolean) => void;
  onMarkNextBatch: () => void;
  onMarkWholeBook: () => void;
  onClearBook: (trigger: HTMLButtonElement) => void;
  onNavigateBook: (bookCode: string) => void;
  notesSlot: ReactNode;
}

export function BibleChapterGrid({
  book,
  readList,
  readPct,
  quickBatchCount,
  nextUnreadChapter,
  batchPending,
  todayChapters,
  effectiveSelectedBookCode,
  effectiveHighlightChapter,
  shouldHighlightResume,
  previousBook,
  nextBook,
  chapterGridRef,
  chapterRefs,
  targetChapterRef,
  onChapterKeyDown,
  onToggleChapter,
  onMarkNextBatch,
  onMarkWholeBook,
  onClearBook,
  onNavigateBook,
  notesSlot,
}: BibleChapterGridProps) {
  const readCount = readList.length;

  return (
    <Card className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-8 lg:min-h-[680px]">
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {book.namePt}
              </h2>
              <Badge variant="muted">{book.abbrPt}</Badge>
              {readCount === book.chapters ? <Badge variant="success">Concluído</Badge> : null}
            </div>
            <p className="font-metric text-xs text-muted-foreground">
              {book.division} · {readCount} de {book.chapters} capítulos ({readPct}%)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {quickBatchCount > 0 ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={batchPending}
                onClick={onMarkNextBatch}
              >
                <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                {quickBatchCount === 1
                  ? `Marcar cap. ${nextUnreadChapter}`
                  : `+${quickBatchCount} cap.`}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              disabled={batchPending || readCount === book.chapters}
              onClick={onMarkWholeBook}
            >
              <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Livro inteiro
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={batchPending || readCount === 0}
              onClick={(event) => onClearBook(event.currentTarget)}
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              Limpar
            </Button>
          </div>
        </div>

        <Progress
          value={readPct}
          label={`Progresso em ${book.namePt}`}
          valueText={`${readCount} de ${book.chapters} capítulos (${readPct}%)`}
          size="sm"
          tone="success"
        />

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-metric text-xs text-muted-foreground">
              Capítulos 1 – {book.chapters}
            </span>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm border border-success/40 bg-success-subtle"
                />
                Lido
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm border-2 border-foreground bg-card"
                />
                Hoje
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm border border-border bg-card"
                />
                Pendente
              </span>
            </div>
          </div>

          <div
            ref={chapterGridRef}
            role="group"
            aria-label={`Grade de capítulos de ${book.namePt}`}
            className="scrollbar-thin grid grid-cols-5 gap-2 p-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[380px] lg:overflow-y-auto"
          >
            {Array.from({ length: book.chapters }, (_, idx) => idx + 1).map((chapter) => {
              const isRead = readList.includes(chapter);
              const isTodaySuggested = todayChapters.has(chapter);
              const isResumeChapter =
                book.code === effectiveSelectedBookCode &&
                chapter === effectiveHighlightChapter &&
                shouldHighlightResume;
              const statusHint = isRead
                ? 'lido'
                : isTodaySuggested
                  ? 'sugerido para hoje'
                  : 'não lido';

              return (
                <Button
                  variant="ghost"
                  size="bare"
                  key={chapter}
                  type="button"
                  ref={(el) => {
                    if (el) {
                      chapterRefs.current.set(chapter, el);
                    } else {
                      chapterRefs.current.delete(chapter);
                    }
                    if (isResumeChapter) {
                      targetChapterRef.current = el;
                    }
                  }}
                  aria-pressed={isRead}
                  aria-label={`${getChapterButtonLabel(book.namePt, chapter)}, ${statusHint}`}
                  disabled={batchPending}
                  onKeyDown={(event) => onChapterKeyDown(event, chapter, book.chapters)}
                  onClick={() => onToggleChapter(chapter, !isRead)}
                  className={cn(
                    'font-metric relative flex h-11 items-center justify-center rounded-lg text-sm transition-colors active:scale-95',
                    isResumeChapter && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
                    isRead
                      ? 'border border-success/40 bg-success-subtle font-semibold text-success-foreground hover:bg-success-subtle/80'
                      : isTodaySuggested
                        ? 'border-2 border-foreground bg-card font-semibold text-foreground hover:bg-surface-subtle'
                        : 'border border-border bg-card font-normal text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                  )}
                >
                  <span>{chapter}</span>
                  {isRead ? (
                    <Check
                      aria-hidden="true"
                      className="absolute right-1 top-1 h-2.5 w-2.5 opacity-80"
                    />
                  ) : null}
                </Button>
              );
            })}
          </div>
        </div>

        {notesSlot}
      </div>

      <div className="mt-6 flex items-center justify-between gap-3 border-t border-border/80 pt-4">
        {previousBook ? (
          <Button size="sm" variant="outline" onClick={() => onNavigateBook(previousBook.code)}>
            <ChevronLeft className="h-4 w-4" />
            <span className="truncate">{previousBook.namePt}</span>
          </Button>
        ) : (
          <span />
        )}

        <span className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">
          Livro {book.order} de {TOTAL_BIBLE_BOOKS} ({BIBLE_TRANSLATION.code})
        </span>

        {nextBook ? (
          <Button size="sm" variant="outline" onClick={() => onNavigateBook(nextBook.code)}>
            <span className="truncate">{nextBook.namePt}</span>
            <ChevronRight className="h-4 w-4" />
          </Button>
        ) : (
          <span />
        )}
      </div>
    </Card>
  );
}
