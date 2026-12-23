'use client';

import {
  type BookFormat,
  calculateBookProgress,
  estimateBookRemainingMinutes,
  formatRemainingReadingTime,
  getStatusTone,
  type MediaStatus,
  QUICK_PAGE_INCREMENTS,
  type StatusTone,
  type UpdateBookInput,
} from '@bookself/shared';
import { CalendarRange, CheckCircle2, NotebookPen, Pencil, Quote, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import {
  DetailSection,
  DetailSheetFrame,
  DetailSpecGrid,
  type DetailSpecItem,
  formatDetailDate,
} from '@/components/media-detail-shell';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { StarRating } from '@/components/ui/star-rating';
import type { BookItem } from '@/lib/bookself-provider';
import type { ItemSyncState } from '@bookself/shared';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Quero ler',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const FORMAT_LABELS: Record<BookFormat, string> = {
  physical: 'Físico',
  ebook: 'E-book',
  audiobook: 'Audiobook',
};

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

export interface BookDetailSheetProps {
  book: BookItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  syncState?: ItemSyncState;
  onQuickUpdate: (book: BookItem, patch: UpdateBookInput, label: string) => Promise<void>;
  onAdvanceToPage: (book: BookItem, toPage: number, label: string) => Promise<void>;
  onOpenEdit: (book: BookItem, focusNotes?: boolean) => void;
  onOpenQuotes: (book: BookItem) => void;
  onRequestDelete: (book: BookItem, triggerEl?: HTMLElement | null) => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function BookDetailSheet({
  book,
  open,
  onOpenChange,
  syncState,
  onQuickUpdate,
  onAdvanceToPage,
  onOpenEdit,
  onOpenQuotes,
  onRequestDelete,
  onFeedback,
}: BookDetailSheetProps) {
  const [showCustomPage, setShowCustomPage] = useState(false);
  const [customPageInput, setCustomPageInput] = useState('');
  const [pendingAction, setPendingAction] = useState(false);

  if (!book) {
    return null;
  }

  const progress = calculateBookProgress(book.details.currentPage, book.details.totalPages);
  const remainingMinutes =
    book.status === 'completed'
      ? null
      : estimateBookRemainingMinutes(progress.currentPage, progress.totalPages);
  const tone = getStatusTone(book.status);
  const startedLabel = formatDetailDate(book.startedAt);
  const finishedLabel = formatDetailDate(book.finishedAt);

  const specItems: DetailSpecItem[] = [
    { label: 'Formato', value: FORMAT_LABELS[book.details.format] },
    { label: 'Páginas', value: String(book.details.totalPages), tabular: true },
    ...(book.details.publisher ? [{ label: 'Editora', value: book.details.publisher }] : []),
    ...(book.details.isbn ? [{ label: 'ISBN', value: book.details.isbn, tabular: true }] : []),
    ...(startedLabel ? [{ label: 'Iniciado em', value: startedLabel, tabular: true }] : []),
    ...(finishedLabel ? [{ label: 'Concluído em', value: finishedLabel, tabular: true }] : []),
  ];

  async function handleAdvanceDelta(delta: number) {
    if (!book || pendingAction || !Number.isFinite(delta) || delta < 1) return;
    const nextPage = Math.min(
      book.details.totalPages,
      book.details.currentPage + Math.trunc(delta),
    );
    if (nextPage <= book.details.currentPage) return;
    setPendingAction(true);
    try {
      await onAdvanceToPage(book, nextPage, `+${nextPage - book.details.currentPage} págs`);
      setCustomPageInput('');
      setShowCustomPage(false);
    } finally {
      setPendingAction(false);
    }
  }

  async function handleComplete() {
    if (!book || pendingAction) return;
    setPendingAction(true);
    try {
      await onAdvanceToPage(book, book.details.totalPages, 'Conclusão');
    } finally {
      setPendingAction(false);
    }
  }

  async function handleSetCustomPage(event: React.FormEvent) {
    event.preventDefault();
    if (!book || pendingAction) return;
    const target = Number(customPageInput);
    if (!Number.isInteger(target) || target < 0 || target > book.details.totalPages) return;
    setPendingAction(true);
    try {
      if (target > book.details.currentPage) {
        await onAdvanceToPage(book, target, `Página ${target}`);
      } else {
        await onQuickUpdate(book, { currentPage: target }, `Página ${target}`);
      }
      setCustomPageInput('');
      setShowCustomPage(false);
    } finally {
      setPendingAction(false);
    }
  }

  return (
    <DetailSheetFrame
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setShowCustomPage(false);
          setCustomPageInput('');
        }
        onOpenChange(next);
      }}
      backdropCoverUrl={book.coverUrl}
      hero={
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-6 sm:text-left">
          <BookCover
            title={book.title}
            author={book.details.author}
            coverUrl={book.coverUrl}
            size="xl"
            priority
            className="shrink-0 shadow-md"
          />

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>{STATUS_LABELS[book.status]}</Badge>
              <Badge variant="outline">{FORMAT_LABELS[book.details.format]}</Badge>
              {syncState ? <ItemSyncBadge state={syncState} /> : null}
            </div>

            <div className="space-y-1">
              <DialogTitle className="break-words text-xl font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-2xl">
                {book.title}
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {book.details.author}
                {book.details.publisher ? ` · ${book.details.publisher}` : ''}
              </DialogDescription>
            </div>

            <div className="flex justify-center pt-0.5 sm:justify-start">
              <StarRating
                value={book.rating ?? null}
                onChange={(next) =>
                  void onQuickUpdate(
                    book,
                    { rating: next },
                    next === null ? 'Remoção de avaliação' : 'Avaliação',
                  )
                }
                label={`Avaliação de ${book.title}`}
                clearStyle="text"
              />
            </div>
          </div>
        </div>
      }
      footer={
        <div className="flex items-center gap-2">
          {book.status !== 'completed' ? (
            <>
              <Button
                type="button"
                className="min-h-11 flex-1 sm:min-h-10 sm:flex-none"
                disabled={pendingAction}
                onClick={() => void handleAdvanceDelta(10)}
              >
                +10 págs
              </Button>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 sm:min-h-10"
                disabled={pendingAction}
                onClick={() => void handleComplete()}
              >
                <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
                Concluir
              </Button>
            </>
          ) : (
            <Button asChild variant="outline" className="min-h-11 flex-1 sm:min-h-10 sm:flex-none">
              <Link href={`/reading?book=${encodeURIComponent(book.id)}&log=1`}>
                <CalendarRange aria-hidden="true" className="h-4 w-4" />
                Registrar sessão
              </Link>
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            className="min-h-11 sm:ml-auto sm:min-h-10"
            onClick={() => onOpenEdit(book, false)}
          >
            <Pencil aria-hidden="true" className="h-4 w-4" />
            Editar
          </Button>
        </div>
      }
    >
      <div className="space-y-3 rounded-xl border border-border bg-surface-subtle/60 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-xs text-muted-foreground">Progresso de leitura</p>
            <p className="font-metric text-sm font-medium text-foreground">
              {progress.currentPage} de {progress.totalPages} páginas
            </p>
          </div>
          <div className="text-right">
            <span
              className={cn(
                'font-metric text-xl font-semibold',
                book.status === 'completed' ? 'text-success' : 'text-foreground',
              )}
            >
              {progress.percentage}%
            </span>
            {remainingMinutes !== null ? (
              <p className="font-metric text-xs text-muted-foreground">
                {formatRemainingReadingTime(remainingMinutes)}
              </p>
            ) : null}
          </div>
        </div>

        <Progress
          value={progress.percentage}
          label={`Progresso de ${book.title}`}
          valueText={`${progress.currentPage} de ${progress.totalPages} páginas (${progress.percentage}%)`}
          size="md"
          tone="success"
        />

        {book.status !== 'completed' ? (
          <div className="space-y-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_PAGE_INCREMENTS.map((delta) => (
                <Button
                  key={delta}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={pendingAction}
                  className="font-metric min-h-9 bg-card px-3 text-xs"
                  onClick={() => void handleAdvanceDelta(delta)}
                >
                  +{delta}
                </Button>
              ))}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-expanded={showCustomPage}
                className="min-h-9 px-2.5 text-xs"
                onClick={() => {
                  setShowCustomPage((prev) => !prev);
                  setCustomPageInput(String(progress.currentPage));
                }}
              >
                Ir para página
              </Button>
            </div>

            {showCustomPage ? (
              <form onSubmit={handleSetCustomPage} className="flex items-center gap-2">
                <Input
                  id={`detail-book-page-${book.id}`}
                  type="number"
                  min={0}
                  max={book.details.totalPages}
                  aria-label={`Definir página atual de ${book.title}`}
                  value={customPageInput}
                  onChange={(e) => setCustomPageInput(e.target.value)}
                  className="h-10 bg-card text-base sm:h-9 sm:text-sm"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={pendingAction}
                  className="h-10 shrink-0 sm:h-9"
                >
                  Salvar
                </Button>
              </form>
            ) : null}
          </div>
        ) : null}
      </div>

      <DetailSection
        title="Notas pessoais"
        action={
          book.notes.trim() ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs"
              onClick={() => onOpenEdit(book, true)}
            >
              Editar notas
            </Button>
          ) : null
        }
      >
        {book.notes.trim() ? (
          <div className="rounded-xl border border-border bg-card p-4">
            <p className="max-w-[65ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
              {book.notes}
            </p>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            className="h-auto w-full justify-start gap-2.5 rounded-xl border-dashed bg-surface-subtle/30 px-4 py-3.5 text-left text-sm font-normal text-muted-foreground hover:text-foreground"
            onClick={() => onOpenEdit(book, true)}
          >
            <NotebookPen aria-hidden="true" className="h-4 w-4 shrink-0" />
            <span>Adicionar notas e impressões sobre esta leitura</span>
          </Button>
        )}
      </DetailSection>

      {book.tags.length > 0 ? (
        <DetailSection title="Tags">
          <div className="flex flex-wrap gap-1.5">
            {book.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md bg-surface-subtle px-2.5 py-1 text-xs font-medium text-muted-foreground"
              >
                {tag}
              </span>
            ))}
          </div>
        </DetailSection>
      ) : null}

      <DetailSection title="Coleções">
        <ItemCollectionsPicker
          itemId={book.id}
          itemTitle={book.title}
          itemType="book"
          collectionIds={book.collectionIds}
          onFeedback={onFeedback}
        />
      </DetailSection>

      <DetailSection title="Ficha da edição">
        <DetailSpecGrid items={specItems} />
      </DetailSection>

      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-4">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="min-h-10"
          onClick={() => {
            onOpenChange(false);
            onOpenQuotes(book);
          }}
        >
          <Quote aria-hidden="true" className="h-4 w-4" />
          Citações ({book.quotesCount})
        </Button>

        {book.status !== 'completed' ? (
          <Button asChild size="sm" variant="outline" className="min-h-10">
            <Link href={`/reading?book=${encodeURIComponent(book.id)}&log=1`}>
              <CalendarRange aria-hidden="true" className="h-4 w-4" />
              Registrar sessão
            </Link>
          </Button>
        ) : null}

        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-10 text-destructive hover:bg-destructive-subtle hover:text-destructive-foreground sm:ml-auto"
          onClick={(event) => onRequestDelete(book, event.currentTarget)}
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Excluir livro
        </Button>
      </div>
    </DetailSheetFrame>
  );
}
