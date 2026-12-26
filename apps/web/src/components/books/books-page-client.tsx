'use client';

import {
  BOOK_FORMAT_LABELS as FORMAT_LABELS,
  BOOK_SHELF_SORT_LABELS,
  type BookShelfSort,
  BOOK_STATUS_LABELS as STATUS_LABELS,
  buildDeleteBookCopy,
  calculateBookProgress,
  extractApiErrorMessage,
  getStatusTone,
  type MediaStatus,
  sortBooks,
  type StatusTone,
  SyncMutationError,
} from '@bookself/shared';
import {
  BookOpen,
  CalendarRange,
  Layers,
  LayoutGrid,
  Library,
  List,
  Plus,
  Quote,
  Search,
  Trophy,
  Upload,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import type { BookDetailTab } from '@/components/books/book-detail-sheet';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { RankBadges } from '@/components/rankings/rank-badges';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { BookCardSkeleton, PageSkeleton } from '@/components/ui/page-skeleton';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StarRating } from '@/components/ui/star-rating';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type BookItem, useBookself } from '@/lib/bookself-provider';
import { readResumeBook, useResumeTarget } from '@/lib/use-resume-target';
import { cn } from '@/lib/utils';

const FILTER_STATUS_LABELS: Record<'all' | MediaStatus, string> = {
  all: 'Todos',
  in_progress: 'Lendo',
  planned: 'Quero ler',
  completed: 'Concluídos',
  paused: 'Pausados',
  dropped: 'Abandonados',
};

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

function parseDetailTabParam(raw: string | null): BookDetailTab {
  if (raw === 'quotes' || raw === 'sessions') return raw;
  return 'overview';
}

const LibraryImportDialog = dynamic(
  () => import('@/components/import/library-import-dialog').then((mod) => mod.LibraryImportDialog),
  { ssr: false },
);

const AddBookDialog = dynamic(
  () => import('@/components/books/add-book-dialog').then((mod) => mod.AddBookDialog),
  { ssr: false },
);

const BookDetailSheet = dynamic(
  () => import('@/components/books/book-detail-sheet').then((mod) => mod.BookDetailSheet),
  { ssr: false },
);

const RankingView = dynamic(
  () => import('@/components/rankings/ranking-view').then((mod) => mod.RankingView),
  { ssr: false },
);

export function BooksPageClient() {
  return (
    <Suspense fallback={<PageSkeleton variant="books" label="Carregando estante…" />}>
      <BooksRoute />
    </Suspense>
  );
}

function BooksRoute() {
  const params = useSearchParams();
  const targetId = params.get('book');
  const initialTab = parseDetailTabParam(params.get('tab'));
  const initialSection: 'shelf' | 'ranking' =
    params.get('view') === 'ranking' && !targetId ? 'ranking' : 'shelf';
  const create = params.has('new') && !targetId;
  return (
    <BooksShelf
      targetId={targetId}
      initialTab={initialTab}
      initialSection={initialSection}
      create={create}
    />
  );
}

function BooksShelf({
  targetId,
  initialTab,
  initialSection,
  create,
}: {
  targetId: string | null;
  initialTab: BookDetailTab;
  initialSection: 'shelf' | 'ranking';
  create: boolean;
}) {
  const {
    books,
    booksSummary,
    booksFilter,
    booksHasMore,
    booksLoading,
    booksLoadingMore,
    booksError,
    collections,
    ensureBooksLoaded,
    ensureCollectionsLoaded,
    setBooksFilter,
    loadMoreBooks,
    retryBooks,
    addBook,
    updateBook,
    deleteBook,
    logReadingSession,
    getItemSyncState,
    searchExternalBooks,
    findCachedBook,
  } = useBookself();

  useEffect(() => {
    void ensureBooksLoaded();
    void ensureCollectionsLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded]);

  const [searchInput, setSearchInput] = useState(booksFilter.query);
  const [section, setSection] = useState<'shelf' | 'ranking'>(initialSection);
  const [sortBy, setSortBy] = useState<BookShelfSort>('updated_desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showImportDialog, setShowImportDialog] = useState(false);
  const [showForm, setShowForm] = useState(create);
  const [detailBookId, setDetailBookId] = useState<string | null>(null);
  const [detailInitialTab, setDetailInitialTab] = useState<BookDetailTab>(initialTab);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
    retry?: () => Promise<void>;
  } | null>(null);
  const [retryPending, setRetryPending] = useState(false);

  const resume = useResumeTarget(targetId, readResumeBook, findCachedBook);

  useEffect(() => {
    setSearchInput(booksFilter.query);
  }, [booksFilter.query]);

  useEffect(() => {
    if (searchInput === booksFilter.query) return;
    const timer = window.setTimeout(() => {
      setBooksFilter({ query: searchInput });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [booksFilter.query, searchInput, setBooksFilter]);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const detailTriggerRef = useRef<HTMLElement | null>(null);
  const openedResumeRef = useRef(false);
  const lastTargetIdRef = useRef<string | null>(targetId);
  const deleteDialog = useConfirmDialog<BookItem>();

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (create) setShowForm(true);
  }, [create]);

  useEffect(() => {
    if (lastTargetIdRef.current !== targetId) {
      lastTargetIdRef.current = targetId;
      openedResumeRef.current = false;
    }
  }, [targetId]);

  const detailBook = useMemo(() => {
    if (!detailBookId) return null;
    const fromShelf = books.find((item) => item.id === detailBookId);
    if (fromShelf) return fromShelf;
    if (resume.target?.id === detailBookId) return resume.target;
    return null;
  }, [books, detailBookId, resume.target]);

  const collectionMap = useMemo(
    () => new Map(collections.map((collection) => [collection.id, collection])),
    [collections],
  );

  const sortedBooks = useMemo(() => sortBooks(books, sortBy), [books, sortBy]);

  const openBookDetails = useCallback(
    (book: BookItem, tab: BookDetailTab = 'overview', triggerEl?: HTMLElement | null) => {
      if (triggerEl) {
        detailTriggerRef.current = triggerEl;
      }
      setDetailInitialTab(tab);
      setDetailBookId(book.id);
    },
    [],
  );

  const closeBookDetails = useCallback(() => {
    setDetailBookId(null);
    window.requestAnimationFrame(() => {
      const trigger = detailTriggerRef.current;
      detailTriggerRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
        return;
      }
      pageFallbackFocusRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!resume.target || openedResumeRef.current) return;
    openedResumeRef.current = true;
    openBookDetails(resume.target, initialTab);
  }, [initialTab, openBookDetails, resume.target]);

  const deleteCopy = useMemo(() => {
    const book = deleteDialog.target;
    if (!book) return null;
    return buildDeleteBookCopy({
      title: book.title,
      author: book.details.author,
      currentPage: book.details.currentPage,
      totalPages: book.details.totalPages,
      rating: book.rating ?? null,
      hasNotes: book.notes.trim().length > 0,
    });
  }, [deleteDialog.target]);

  async function handleConfirmDeleteBook() {
    await deleteDialog.confirm(async (book) => {
      const outcome = await deleteBook(book.id);
      if (detailBookId === book.id) {
        detailTriggerRef.current = null;
        setDetailBookId(null);
      }
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Exclusão de "${book.title}" salva na fila pendente para envio ao reconectar.`
            : `Livro "${book.title}" excluído permanentemente.`,
      });
    }, 'Não foi possível excluir o livro da estante.');
  }

  const statusCounts = useMemo<Record<'all' | MediaStatus, number | null>>(() => {
    const allLoadedUnfiltered =
      !booksHasMore &&
      booksFilter.status === 'all' &&
      booksFilter.query.trim() === '' &&
      booksFilter.tag.trim() === '' &&
      booksFilter.collectionId.trim() === '';

    if (allLoadedUnfiltered) {
      const counts: Record<'all' | MediaStatus, number> = {
        all: books.length,
        in_progress: 0,
        planned: 0,
        completed: 0,
        paused: 0,
        dropped: 0,
      };
      for (const book of books) {
        counts[book.status] += 1;
      }
      return counts;
    }

    if (booksSummary) {
      return {
        all: booksSummary.total,
        in_progress: booksSummary.inProgress,
        planned: booksSummary.planned,
        completed: booksSummary.completed,
        paused: null,
        dropped: null,
      };
    }

    return {
      all: null,
      in_progress: null,
      planned: null,
      completed: null,
      paused: null,
      dropped: null,
    };
  }, [
    books,
    booksFilter.collectionId,
    booksFilter.query,
    booksFilter.status,
    booksFilter.tag,
    booksHasMore,
    booksSummary,
  ]);

  const totalBooksCount = statusCounts.all ?? booksSummary?.total ?? books.length;
  const readingBooksCount =
    statusCounts.in_progress ??
    booksSummary?.inProgress ??
    books.filter((book) => book.status === 'in_progress').length;
  const completedBooksCount =
    statusCounts.completed ??
    booksSummary?.completed ??
    books.filter((book) => book.status === 'completed').length;

  const hasActiveFilter =
    booksFilter.status !== 'all' ||
    booksFilter.query.trim().length > 0 ||
    booksFilter.tag.trim().length > 0 ||
    booksFilter.collectionId.trim().length > 0;

  async function runQuickBookUpdate(
    book: BookItem,
    patch: Parameters<typeof updateBook>[1],
    successLabel: string,
  ) {
    try {
      const outcome = await updateBook(book.id, patch);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${successLabel} em "${book.title}" salvo como pendente (aguardando rede).`
            : `${successLabel} em "${book.title}" confirmado.`,
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível atualizar "${book.title}".`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => runQuickBookUpdate(book, patch, successLabel) }
          : {}),
      });
    }
  }

  async function runQuickProgressSession(book: BookItem, toPage: number, successLabel: string) {
    try {
      const outcome = await logReadingSession({
        bookId: book.id,
        kind: 'reading',
        source: 'progress_advance',
        toPage,
        note: '',
        syncBookProgress: true,
      });
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${successLabel} em "${book.title}" salvo como pendente (aguardando rede).`
            : `${successLabel} e sessão de leitura confirmados para "${book.title}".`,
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível atualizar "${book.title}".`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => runQuickProgressSession(book, toPage, successLabel) }
          : {}),
      });
    }
  }

  function handleAdvanceByDelta(book: BookItem, delta: number) {
    if (!Number.isFinite(delta) || delta < 1) return;
    const nextPage = Math.min(
      book.details.totalPages,
      book.details.currentPage + Math.trunc(delta),
    );
    if (nextPage <= book.details.currentPage) return;
    void runQuickProgressSession(book, nextPage, `+${nextPage - book.details.currentPage} págs`);
  }

  const completedBookOptions = useMemo(
    () =>
      books
        .filter((book) => book.status === 'completed')
        .map((book) => ({
          id: book.id,
          title: book.title,
          creator: book.details.author,
          coverUrl: book.coverUrl ?? null,
          rating: book.rating ?? null,
          finishedAt: book.finishedAt ?? null,
        })),
    [books],
  );

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Livros"
        description={`${totalBooksCount} ${totalBooksCount === 1 ? 'livro' : 'livros'} · ${readingBooksCount} lendo · ${completedBooksCount} concluídos`}
        className="border-0 pb-0"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Seção de livros"
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1"
            >
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={section === 'shelf'}
                onClick={() => setSection('shelf')}
                className={cn(
                  'min-h-8 gap-1.5 rounded-md border px-3 text-xs font-medium',
                  section === 'shelf'
                    ? 'border-border bg-card text-foreground hover:bg-card hover:text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Library aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Estante</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={section === 'ranking'}
                onClick={() => setSection('ranking')}
                className={cn(
                  'min-h-8 gap-1.5 rounded-md border px-3 text-xs font-medium',
                  section === 'ranking'
                    ? 'border-border bg-card text-foreground hover:bg-card hover:text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Trophy aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Ranking</span>
              </Button>
            </div>
            {section === 'shelf' ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowImportDialog(true)}
                >
                  <Upload aria-hidden="true" className="h-4 w-4" />
                  Importar
                </Button>
                <Button type="button" size="sm" onClick={() => setShowForm(true)}>
                  <Plus aria-hidden="true" className="h-4 w-4" />
                  Novo livro
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      {section === 'ranking' ? (
        <RankingView
          mediaType="book"
          eligibleItems={completedBookOptions}
          onRankingsChanged={() => retryBooks()}
          onOpenItem={(bookId) => {
            const found = books.find((b) => b.id === bookId) ?? findCachedBook(bookId);
            if (found) openBookDetails(found, 'overview');
          }}
        />
      ) : null}

      {showImportDialog ? (
        <LibraryImportDialog
          open={showImportDialog}
          onOpenChange={setShowImportDialog}
          defaultMode="book"
          allowCsv
          onImported={(message, tone) => {
            setSection('shelf');
            setFeedback({ tone, message });
          }}
        />
      ) : null}

      {targetId && resume.target === undefined && !openedResumeRef.current ? (
        <div aria-busy="true">
          <p role="status" aria-live="polite" className="sr-only">
            Carregando livro…
          </p>
          <BookCardSkeleton compact />
        </div>
      ) : null}
      {targetId && resume.target === null && !openedResumeRef.current ? (
        <Alert tone="error">
          <div className="flex flex-wrap items-center gap-2">
            <span>Não foi possível abrir o livro a partir deste link.</span>
            <Button type="button" size="sm" variant="outline" onClick={resume.retry}>
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          actionPending={retryPending}
          onAction={
            feedback.retry
              ? async () => {
                  const retryFn = feedback.retry;
                  if (!retryFn) return;
                  setRetryPending(true);
                  try {
                    await retryFn();
                  } finally {
                    setRetryPending(false);
                  }
                }
              : undefined
          }
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {showForm ? (
        <AddBookDialog
          open={showForm}
          onOpenChange={setShowForm}
          onSearchBooks={searchExternalBooks}
          onCreateBook={addBook}
          onCreated={(message, tone) => setFeedback({ tone, message })}
        />
      ) : null}

      {detailBook ? (
        <BookDetailSheet
          book={detailBook}
          open={detailBook !== null}
          initialTab={detailInitialTab}
          onOpenChange={(next) => {
            if (!next) closeBookDetails();
          }}
          syncState={detailBook ? getItemSyncState('book', detailBook.id) : undefined}
          onQuickUpdate={runQuickBookUpdate}
          onRequestDelete={(book, triggerEl) => {
            setDetailBookId(null);
            deleteDialog.open(book, triggerEl);
          }}
          onFeedback={setFeedback}
        />
      ) : null}

      {section === 'shelf' ? (
        <>
          <Card className="space-y-3 p-3 sm:p-4">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative min-w-0 flex-1 sm:min-w-[210px]">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="books-search-input"
                    type="search"
                    aria-label="Buscar livros por título ou autor"
                    placeholder="Buscar título ou autor..."
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    className="h-9 pl-9"
                  />
                </div>

                <Select value={sortBy} onValueChange={(v) => setSortBy(v as BookShelfSort)}>
                  <SelectTrigger
                    id="books-sort-select"
                    aria-label="Ordenar estante de livros"
                    className="h-9 w-full shrink-0 sm:w-auto sm:min-w-[200px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(BOOK_SHELF_SORT_LABELS) as BookShelfSort[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {BOOK_SHELF_SORT_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value={booksFilter.collectionId || '__all__'}
                  onValueChange={(v) => setBooksFilter({ collectionId: v === '__all__' ? '' : v })}
                >
                  <SelectTrigger
                    id="books-collection-select"
                    aria-label="Filtrar por coleção"
                    className="h-9 w-full shrink-0 sm:w-auto sm:min-w-[165px]"
                  >
                    <SelectValue placeholder="Todas as coleções" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">Todas as coleções</SelectItem>
                    {collections
                      .filter(
                        (col) => col.allowedTypes.length === 0 || col.allowedTypes.includes('book'),
                      )
                      .map((col) => (
                        <SelectItem key={col.id} value={col.id}>
                          {col.name}
                          {col.status === 'archived' ? ' (Arquivada)' : ''} ({col.itemCount})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>

              <ToggleGroup
                type="single"
                aria-label="Modo de visualização"
                value={viewMode}
                onValueChange={(value) => {
                  if (value === 'grid' || value === 'list') setViewMode(value);
                }}
                className="hidden self-start rounded-lg bg-surface-subtle p-1 sm:inline-flex"
              >
                <ToggleGroupItem
                  value="grid"
                  className="h-8 gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:ring-0"
                >
                  <LayoutGrid aria-hidden="true" className="h-3.5 w-3.5" />
                  Grade
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="list"
                  className="h-8 gap-1.5 rounded-md px-2.5 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:ring-0"
                >
                  <List aria-hidden="true" className="h-3.5 w-3.5" />
                  Lista
                </ToggleGroupItem>
              </ToggleGroup>
            </div>

            <div
              role="group"
              aria-label="Filtrar livros por status"
              className="flex flex-wrap items-center gap-1 border-t border-border pt-2.5"
            >
              {(['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
                (st) => {
                  const active = booksFilter.status === st;
                  const count = statusCounts[st];
                  return (
                    <Button
                      key={st}
                      type="button"
                      size="sm"
                      variant={active ? 'secondary' : 'ghost'}
                      aria-pressed={active}
                      onClick={() => setBooksFilter({ status: st })}
                      className="font-metric gap-1.5"
                    >
                      <span>{FILTER_STATUS_LABELS[st]}</span>
                      {count !== null ? (
                        <span className="text-xs text-muted-foreground">{count}</span>
                      ) : null}
                    </Button>
                  );
                },
              )}
            </div>
          </Card>

          {booksError && sortedBooks.length > 0 ? (
            <Alert tone="error">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span>{booksError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 bg-card sm:w-auto"
                  onClick={retryBooks}
                >
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : null}

          <section
            aria-label="Lista de livros na estante"
            className={cn(
              'grid gap-4',
              viewMode === 'grid' ? 'md:grid-cols-2 xl:grid-cols-2' : 'grid-cols-1',
            )}
          >
            {booksLoading && sortedBooks.length === 0 ? (
              <>
                <BookCardSkeleton />
                <BookCardSkeleton />
              </>
            ) : booksError && sortedBooks.length === 0 ? (
              <div className="md:col-span-2">
                <EmptyState
                  icon={Library}
                  title="Não foi possível carregar sua estante"
                  description={booksError}
                  action={
                    <Button type="button" size="sm" variant="outline" onClick={retryBooks}>
                      Tentar novamente
                    </Button>
                  }
                />
              </div>
            ) : sortedBooks.length === 0 ? (
              booksHasMore ? (
                <EmptyState
                  icon={BookOpen}
                  title="Nenhum livro nesta fatia da busca"
                  description="A busca limitou o número de leituras nesta página. Continue para varrer a próxima fatia da sua estante."
                  className="md:col-span-2"
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={booksLoadingMore}
                        onClick={() => void loadMoreBooks()}
                      >
                        {booksLoadingMore ? 'Buscando...' : 'Continuar busca'}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSearchInput('');
                          setBooksFilter({ status: 'all', query: '', tag: '', collectionId: '' });
                        }}
                      >
                        Limpar filtros
                      </Button>
                    </div>
                  }
                />
              ) : !hasActiveFilter ? (
                <EmptyState
                  icon={Library}
                  title="Sua estante está vazia"
                  description="Adicione o livro que você está lendo ou busque metadados e capas pelo Google Books."
                  className="md:col-span-2"
                  action={
                    !showForm ? (
                      <Button type="button" size="sm" onClick={() => setShowForm(true)}>
                        <Plus className="h-4 w-4" />
                        Adicionar primeiro livro
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <EmptyState
                  icon={BookOpen}
                  title="Nenhum livro combina com os filtros"
                  description="Tente outro termo de busca ou visualize todos os status da estante."
                  className="md:col-span-2"
                  action={
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearchInput('');
                        setBooksFilter({ status: 'all', query: '', tag: '', collectionId: '' });
                      }}
                    >
                      Limpar filtros
                    </Button>
                  }
                />
              )
            ) : (
              sortedBooks.map((book, index) => {
                const progress = calculateBookProgress(
                  book.details.currentPage,
                  book.details.totalPages,
                );
                const tone = getStatusTone(book.status);
                const assignedCollections = book.collectionIds
                  .map((id) => collectionMap.get(id))
                  .filter((col): col is NonNullable<typeof col> => Boolean(col));

                return (
                  <Card
                    key={book.id}
                    interactive
                    className="flex min-w-0 flex-col justify-between transition-colors"
                  >
                    <CardHeader className="pb-3">
                      <div className="flex min-w-0 items-start gap-4">
                        <Button
                          type="button"
                          variant="ghost"
                          size="bare"
                          aria-label={`Ver detalhes de ${book.title}`}
                          onClick={(event) =>
                            openBookDetails(book, 'overview', event.currentTarget)
                          }
                          className="group -m-1 shrink-0 rounded-lg p-1 hover:bg-surface-subtle/60"
                        >
                          <BookCover
                            title={book.title}
                            author={book.details.author}
                            coverUrl={book.coverUrl}
                            size={viewMode === 'list' ? 'sm' : 'md'}
                            priority={index < 4}
                            className="shadow-none transition-transform duration-150 group-hover:scale-[1.02]"
                          />
                        </Button>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="bare"
                            onClick={(event) =>
                              openBookDetails(book, 'overview', event.currentTarget)
                            }
                            className="group block w-full min-w-0 rounded-lg p-0 text-left hover:bg-transparent"
                          >
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                                {STATUS_LABELS[book.status]}
                              </Badge>
                              <RankBadges rankSummary={book.rankSummary} />
                              <span className="text-xs text-muted-foreground">
                                {FORMAT_LABELS[book.details.format]}
                              </span>
                              <ItemSyncBadge state={getItemSyncState('book', book.id)} />
                            </div>

                            <CardTitle className="mt-1.5 line-clamp-2 text-base font-semibold leading-snug group-hover:underline">
                              {book.title}
                            </CardTitle>

                            <CardDescription className="mt-0.5 truncate">
                              {book.details.author}
                              {book.details.publisher ? ` • ${book.details.publisher}` : ''}
                            </CardDescription>
                          </Button>

                          <StarRating
                            value={book.rating ?? null}
                            onChange={(next) =>
                              void runQuickBookUpdate(
                                book,
                                { rating: next },
                                next === null ? 'Remoção de avaliação' : 'Avaliação',
                              )
                            }
                            label={`Avaliação de ${book.title}`}
                            clearStyle="none"
                          />
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3">
                      <div className="space-y-1.5">
                        <div className="font-metric flex items-center justify-between text-xs text-muted-foreground">
                          <span>
                            {progress.currentPage} / {progress.totalPages} págs
                          </span>
                          <span className="font-semibold text-foreground">
                            {progress.percentage}%
                          </span>
                        </div>
                        <Progress
                          value={progress.percentage}
                          label={`Progresso de ${book.title}`}
                          valueText={`${progress.currentPage} de ${progress.totalPages} páginas (${progress.percentage}%)`}
                          size="sm"
                          tone="success"
                        />
                      </div>

                      {assignedCollections.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {assignedCollections.slice(0, 2).map((col) => (
                            <Badge key={col.id} variant="outline" className="gap-1 text-[11px]">
                              <Layers className="h-3 w-3" aria-hidden="true" />
                              <span>{col.name}</span>
                            </Badge>
                          ))}
                          {assignedCollections.length > 2 ? (
                            <span className="font-metric text-[11px] text-muted-foreground">
                              +{assignedCollections.length - 2}
                            </span>
                          ) : null}
                        </div>
                      ) : null}

                      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                        <div className="flex min-w-0 items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Ver citações de ${book.title} (${book.quotesCount})`}
                            onClick={(event) =>
                              openBookDetails(book, 'quotes', event.currentTarget)
                            }
                            className="font-metric h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <Quote aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>{book.quotesCount}</span>
                          </Button>

                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            aria-label={`Ver sessões de leitura de ${book.title}`}
                            onClick={(event) =>
                              openBookDetails(book, 'sessions', event.currentTarget)
                            }
                            className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground"
                          >
                            <CalendarRange aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>Sessões</span>
                          </Button>
                        </div>

                        {book.status !== 'completed' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="font-metric h-9 shrink-0 px-3 text-xs"
                            onClick={() => handleAdvanceByDelta(book, 10)}
                          >
                            +10 págs
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-9 shrink-0 px-3 text-xs"
                            onClick={(event) =>
                              openBookDetails(book, 'overview', event.currentTarget)
                            }
                          >
                            Detalhes
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>

          {sortedBooks.length > 0 ? (
            <div className="flex flex-col items-center gap-2 pt-2">
              <p className="font-metric text-xs text-muted-foreground">
                Mostrando 1–{sortedBooks.length} de {totalBooksCount}{' '}
                {totalBooksCount === 1 ? 'livro' : 'livros'}
              </p>
              {booksHasMore ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={booksLoadingMore}
                  onClick={() => void loadMoreBooks()}
                >
                  {booksLoadingMore ? 'Carregando mais...' : 'Carregar mais'}
                </Button>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      <ConfirmDialog
        open={deleteDialog.isOpen}
        copy={deleteCopy}
        pending={deleteDialog.pending}
        error={deleteDialog.error}
        returnFocusTo={deleteDialog.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => deleteDialog.cancel('button')}
        onConfirm={handleConfirmDeleteBook}
      />
    </div>
  );
}
