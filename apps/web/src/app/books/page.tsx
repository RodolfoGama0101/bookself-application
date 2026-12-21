'use client';

import {
  BOOK_SHELF_SORT_LABELS,
  type BookFormat,
  type BookShelfSort,
  buildDeleteBookCopy,
  calculateBookProgress,
  createBookSchema,
  extractApiErrorMessage,
  getStatusTone,
  type GoogleBookSuggestion,
  type MediaStatus,
  QUICK_PAGE_INCREMENTS,
  sortBooks,
  type StatusTone,
  SyncMutationError,
  updateBookSchema,
} from '@bookself/shared';
import {
  BookmarkPlus,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ImagePlus,
  LayoutGrid,
  Library,
  List,
  Pencil,
  Plus,
  Quote,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { BookCsvImport } from '@/components/book-csv-import';
import { BookQuotesPanel } from '@/components/book-quotes-panel';
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StarRating } from '@/components/ui/star-rating';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type BookItem, useBookself } from '@/lib/bookself-provider';
import { readResumeBook, useResumeTarget } from '@/lib/use-resume-target';
import { cn } from '@/lib/utils';

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Quero ler',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const FILTER_STATUS_LABELS: Record<'all' | MediaStatus, string> = {
  all: 'Todos',
  in_progress: 'Lendo',
  planned: 'Quero ler',
  completed: 'Concluídos',
  paused: 'Pausados',
  dropped: 'Abandonados',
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

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

export default function BooksPage() {
  return (
    <Suspense fallback={<p role="status">Carregando estante…</p>}>
      <BooksRoute />
    </Suspense>
  );
}

function BooksRoute() {
  const params = useSearchParams();
  const targetId = params.get('book');
  const create = params.has('new') && !targetId;
  return (
    <BooksShelf key={JSON.stringify([targetId, create])} targetId={targetId} create={create} />
  );
}

function BooksShelf({ targetId, create }: { targetId: string | null; create: boolean }) {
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
  const [sortBy, setSortBy] = useState<BookShelfSort>('updated_desc');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [showForm, setShowForm] = useState(create);
  const [quotesBookId, setQuotesBookId] = useState<string | null>(null);
  const [quickIncrementBookId, setQuickIncrementBookId] = useState<string | null>(null);
  const [customIncrementInput, setCustomIncrementInput] = useState('');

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

  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [totalPages, setTotalPages] = useState('250');
  const [currentPage, setCurrentPage] = useState('0');
  const [status, setStatus] = useState<MediaStatus>('in_progress');
  const [format, setFormat] = useState<BookFormat>('physical');
  const [isbn, setIsbn] = useState('');
  const [publisher, setPublisher] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [gbQuery, setGbQuery] = useState('');
  const [gbLoading, setGbLoading] = useState(false);
  const [gbError, setGbError] = useState<string | null>(null);
  const [gbSuggestions, setGbSuggestions] = useState<GoogleBookSuggestion[]>([]);
  const searchAbortRef = useRef<AbortController | null>(null);

  const [editingBook, setEditingBook] = useState<BookItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editTotalPages, setEditTotalPages] = useState('1');
  const [editCurrentPage, setEditCurrentPage] = useState('0');
  const [editStatus, setEditStatus] = useState<MediaStatus>('in_progress');
  const [editFormat, setEditFormat] = useState<BookFormat>('physical');
  const [editPublisher, setEditPublisher] = useState('');
  const [editIsbn, setEditIsbn] = useState('');
  const [editCoverUrl, setEditCoverUrl] = useState('');
  const [editRating, setEditRating] = useState<number | null>(null);
  const [editTagsInput, setEditTagsInput] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [coverLookupLoading, setCoverLookupLoading] = useState(false);
  const [coverLookupResults, setCoverLookupResults] = useState<GoogleBookSuggestion[]>([]);
  const [coverLookupError, setCoverLookupError] = useState<string | null>(null);
  const [createPending, setCreatePending] = useState(false);
  const [editPending, setEditPending] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
    retry?: () => Promise<void>;
  } | null>(null);
  const [retryPending, setRetryPending] = useState(false);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const editTriggerRef = useRef<HTMLElement | null>(null);
  const editRegionRef = useRef<HTMLElement | null>(null);
  const quotesTriggerRef = useRef<HTMLElement | null>(null);
  const openedResumeRef = useRef(false);
  const deleteDialog = useConfirmDialog<BookItem>();

  const quotesBook = useMemo(
    () => (quotesBookId ? (books.find((item) => item.id === quotesBookId) ?? null) : null),
    [books, quotesBookId],
  );

  const sortedBooks = useMemo(() => sortBooks(books, sortBy), [books, sortBy]);

  const closeEditing = useCallback(() => {
    setEditingBook(null);
    window.requestAnimationFrame(() => {
      const trigger = editTriggerRef.current;
      editTriggerRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
        return;
      }
      pageFallbackFocusRef.current?.focus();
    });
  }, []);

  const closeQuotesPanel = useCallback(() => {
    setQuotesBookId(null);
    window.requestAnimationFrame(() => {
      const trigger = quotesTriggerRef.current;
      quotesTriggerRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
        return;
      }
      pageFallbackFocusRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!editingBook) return;
    editRegionRef.current?.scrollIntoView({ block: 'start' });
    const frame = window.requestAnimationFrame(() => {
      editRegionRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editingBook]);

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
      if (editingBook?.id === book.id) {
        editTriggerRef.current = null;
        setEditingBook(null);
      }
      if (quotesBookId === book.id) {
        quotesTriggerRef.current = null;
        setQuotesBookId(null);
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

  const totalBooksCount = booksSummary?.total ?? books.length;
  const readingBooksCount =
    booksSummary?.inProgress ?? books.filter((book) => book.status === 'in_progress').length;
  const completedBooksCount =
    booksSummary?.completed ?? books.filter((book) => book.status === 'completed').length;
  const plannedBooksCount =
    booksSummary?.planned ?? books.filter((book) => book.status === 'planned').length;

  const hasActiveFilter =
    booksFilter.status !== 'all' ||
    booksFilter.query.trim().length > 0 ||
    booksFilter.tag.trim().length > 0 ||
    booksFilter.collectionId.trim().length > 0;

  async function handleSearchGoogleBooks() {
    setGbError(null);
    const trimmed = gbQuery.trim();
    if (trimmed.length < 2) {
      setGbError('Digite ao menos 2 caracteres para buscar livros ou ISBN.');
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;

    setGbLoading(true);
    try {
      const results = await searchExternalBooks(trimmed, {
        limit: 8,
        signal: controller.signal,
      });
      setGbSuggestions(results);
      if (results.length === 0) {
        setGbError('Nenhum livro encontrado no catálogo para essa busca.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setGbError(err instanceof Error ? err.message : 'Erro ao buscar no catálogo de livros.');
    } finally {
      setGbLoading(false);
    }
  }

  function applySuggestion(item: GoogleBookSuggestion) {
    setTitle(item.title);
    setAuthor(item.author);
    if (item.totalPages) setTotalPages(String(item.totalPages));
    setIsbn(item.isbn ?? '');
    setPublisher(item.publisher ?? '');
    setCoverUrl(item.coverUrl ?? '');
    if (item.categories.length > 0) {
      setTagsInput(item.categories.join(', '));
    }
    if (!notes.trim() && item.description) {
      setNotes(item.description);
    }
    setGbSuggestions([]);
    setGbError(null);
  }

  function resetCreateForm() {
    setTitle('');
    setAuthor('');
    setTotalPages('250');
    setCurrentPage('0');
    setStatus('in_progress');
    setFormat('physical');
    setIsbn('');
    setPublisher('');
    setCoverUrl('');
    setTagsInput('');
    setNotes('');
    setFormError(null);
    setGbQuery('');
    setGbSuggestions([]);
    setGbError(null);
  }

  async function handleCreateBook(event: React.FormEvent) {
    event.preventDefault();
    setFormError(null);

    const parsed = createBookSchema.safeParse({
      title,
      author,
      totalPages: Number(totalPages),
      currentPage: Number(currentPage),
      status,
      format,
      isbn: isbn.trim() || null,
      publisher: publisher.trim() || null,
      coverUrl: coverUrl.trim() || null,
      tags: parseTagsInput(tagsInput),
      notes,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setCreatePending(true);
    try {
      const outcome = await addBook(parsed.data);
      const savedTitle = parsed.data.title;
      resetCreateForm();
      setShowForm(false);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Livro "${savedTitle}" salvo na fila pendente e será sincronizado ao reconectar.`
            : `Livro "${savedTitle}" salvo na sua estante.`,
      });
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível adicionar o livro.'));
    } finally {
      setCreatePending(false);
    }
  }

  const startEditing = useCallback((book: BookItem, triggerEl?: HTMLElement | null) => {
    editTriggerRef.current = triggerEl ?? null;
    setEditingBook(book);
    setEditTitle(book.title);
    setEditAuthor(book.details.author);
    setEditTotalPages(String(book.details.totalPages));
    setEditCurrentPage(String(book.details.currentPage));
    setEditStatus(book.status);
    setEditFormat(book.details.format);
    setEditPublisher(book.details.publisher ?? '');
    setEditIsbn(book.details.isbn ?? '');
    setEditCoverUrl(book.coverUrl ?? '');
    setEditRating(book.rating ?? null);
    setEditTagsInput(book.tags.join(', '));
    setEditNotes(book.notes);
    setEditError(null);
    setCoverLookupResults([]);
    setCoverLookupError(null);
  }, []);

  useEffect(() => {
    if (!resume.target || openedResumeRef.current) return;
    openedResumeRef.current = true;
    startEditing(resume.target);
  }, [resume.target, startEditing]);

  async function handleFindCoverForEditingBook() {
    if (!editingBook) return;
    const query = `${editTitle.trim()} ${editAuthor.trim()}`.trim();
    if (query.length < 2) {
      setCoverLookupError('Informe título ou autor para buscar capa.');
      return;
    }

    setCoverLookupLoading(true);
    setCoverLookupError(null);
    try {
      const results = await searchExternalBooks(query, { limit: 6 });
      setCoverLookupResults(results);
      if (results.length === 0) {
        setCoverLookupError('Nenhuma capa encontrada para este livro.');
      }
    } catch (err) {
      setCoverLookupError(err instanceof Error ? err.message : 'Falha ao buscar capa.');
    } finally {
      setCoverLookupLoading(false);
    }
  }

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingBook) return;
    setEditError(null);

    const parsed = updateBookSchema.safeParse({
      title: editTitle,
      author: editAuthor,
      totalPages: Number(editTotalPages),
      currentPage: Number(editCurrentPage),
      status: editStatus,
      format: editFormat,
      publisher: editPublisher.trim() || null,
      isbn: editIsbn.trim() || null,
      coverUrl: editCoverUrl.trim() || null,
      rating: editRating,
      tags: parseTagsInput(editTagsInput),
      notes: editNotes,
    });

    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Dados inválidos');
      return;
    }

    setEditPending(true);
    try {
      const outcome = await updateBook(editingBook.id, parsed.data);
      const savedTitle = editTitle.trim() || editingBook.title;
      closeEditing();
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Alterações em "${savedTitle}" salvas na fila pendente para envio posterior.`
            : `Alterações em "${savedTitle}" confirmadas no servidor.`,
      });
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível salvar as alterações do livro.'));
    } finally {
      setEditPending(false);
    }
  }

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
      setQuickIncrementBookId((current) => (current === book.id ? null : current));
      setCustomIncrementInput('');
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

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Minha Estante de Livros"
        description="Organize suas leituras, avalie obras e guarde citações marcantes."
        badge={
          <Badge variant="secondary" className="font-metric">
            {totalBooksCount} {totalBooksCount === 1 ? 'livro' : 'livros'}
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={showCsvImport ? 'secondary' : 'outline'}
              aria-expanded={showCsvImport}
              onClick={() => setShowCsvImport((prev) => !prev)}
            >
              <Upload className="h-4 w-4" />
              Importar CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showForm ? 'outline' : 'default'}
              aria-expanded={showForm}
              onClick={() => {
                setShowForm((prev) => !prev);
                editTriggerRef.current = null;
                setEditingBook(null);
              }}
            >
              <Plus className="h-4 w-4" />
              {showForm ? 'Fechar cadastro' : 'Adicionar livro'}
            </Button>
          </div>
        }
      />

      {showCsvImport ? <BookCsvImport defaultOpen /> : null}

      {targetId && resume.target === undefined && !openedResumeRef.current ? (
        <p role="status" className="text-sm text-muted-foreground">
          Carregando livro…
        </p>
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

      <section
        aria-label="Resumo da estante de livros"
        className="grid grid-cols-2 gap-3 sm:grid-cols-4"
      >
        <Card className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Total na estante</span>
            <Library className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </div>
          <p className="font-metric mt-1.5 text-2xl font-bold text-foreground">{totalBooksCount}</p>
        </Card>

        <Card className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Lendo agora</span>
            <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="font-metric mt-1.5 text-2xl font-bold text-primary">{readingBooksCount}</p>
        </Card>

        <Card className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Concluídos</span>
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="font-metric mt-1.5 text-2xl font-bold text-success">
            {completedBooksCount}
          </p>
        </Card>

        <Card className="px-4 py-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Quero ler</span>
            <BookmarkPlus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </div>
          <p className="font-metric mt-1.5 text-2xl font-bold text-foreground">
            {plannedBooksCount}
          </p>
        </Card>
      </section>

      {showForm ? (
        <Card className="border-primary/25">
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div>
              <CardTitle className="font-serif text-xl">Adicionar livro</CardTitle>
              <CardDescription>
                Busca rápida integrada via Google Livros ou ISBN para preencher capa e metadados.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Fechar formulário de novo livro"
              onClick={() => setShowForm(false)}
            >
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-3 rounded-xl border border-primary/20 bg-secondary/40 p-4">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="google-books-search" className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span>Buscar no Google Livros ou ISBN</span>
                </Label>
                <span className="text-[11px] text-muted-foreground">Capas, ISBN e páginas</span>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="google-books-search"
                    placeholder="Ex: O Peregrino, C. S. Lewis ou 9788578601843"
                    value={gbQuery}
                    onChange={(e) => setGbQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSearchGoogleBooks();
                      }
                    }}
                    className="bg-card pl-9"
                  />
                </div>
                <Button
                  type="button"
                  variant="default"
                  disabled={gbLoading}
                  onClick={() => void handleSearchGoogleBooks()}
                >
                  {gbLoading ? 'Buscando...' : 'Buscar'}
                </Button>
              </div>

              {gbError ? <Alert tone="error">{gbError}</Alert> : null}

              {gbLoading ? (
                <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                  {[1, 2, 3, 4].map((slot) => (
                    <div
                      key={slot}
                      className="flex animate-pulse items-center gap-3 rounded-xl border border-border bg-card p-3"
                    >
                      <div className="h-[78px] w-[52px] shrink-0 rounded-lg bg-muted" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-3/4 rounded bg-muted" />
                        <div className="h-3 w-1/2 rounded bg-muted" />
                        <div className="h-2.5 w-1/3 rounded bg-muted" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {!gbLoading && gbSuggestions.length > 0 ? (
                <div className="grid gap-2.5 pt-1 sm:grid-cols-2">
                  {gbSuggestions.map((item) => (
                    <Button
                      variant="ghost"
                      size="bare"
                      key={item.id}
                      type="button"
                      onClick={() => applySuggestion(item)}
                      className="flex min-w-0 items-start justify-start gap-3 rounded-xl border border-border bg-card p-3 text-left text-card-foreground hover:border-primary/50 hover:bg-secondary/40"
                    >
                      <BookCover
                        title={item.title}
                        author={item.author}
                        coverUrl={item.coverUrl}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                          {item.title}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">{item.author}</p>
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                          {item.publisher ? (
                            <span className="max-w-[140px] truncate">{item.publisher}</span>
                          ) : null}
                          {item.publishYear ? <span>{item.publishYear}</span> : null}
                          {item.totalPages ? (
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {item.totalPages} pág.
                            </Badge>
                          ) : null}
                        </div>
                      </div>
                    </Button>
                  ))}
                </div>
              ) : null}
            </div>

            <form
              onSubmit={handleCreateBook}
              className="grid gap-6 lg:grid-cols-[112px_1fr] lg:items-start"
            >
              <div className="flex flex-row items-center gap-4 lg:flex-col lg:items-center">
                <BookCover
                  title={title || 'Novo livro'}
                  author={author || 'Autor'}
                  coverUrl={coverUrl || null}
                  size="lg"
                />
                <p className="text-center text-[11px] leading-snug text-muted-foreground">
                  Prévia da capa
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="book-title">Título</Label>
                  <Input
                    id="book-title"
                    placeholder="Ex: O Peregrino"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-author">Autor</Label>
                  <Input
                    id="book-author"
                    placeholder="Ex: John Bunyan"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-pages">Total de páginas</Label>
                  <Input
                    id="book-pages"
                    type="number"
                    min={1}
                    value={totalPages}
                    onChange={(e) => setTotalPages(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-current">Página atual</Label>
                  <Input
                    id="book-current"
                    type="number"
                    min={0}
                    value={currentPage}
                    onChange={(e) => setCurrentPage(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-status">Status</Label>
                  <Select value={status} onValueChange={(v) => setStatus(v as MediaStatus)}>
                    <SelectTrigger id="book-status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="planned">Quero ler</SelectItem>
                      <SelectItem value="in_progress">Lendo</SelectItem>
                      <SelectItem value="completed">Concluído</SelectItem>
                      <SelectItem value="paused">Pausado</SelectItem>
                      <SelectItem value="dropped">Abandonado</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <Label htmlFor="book-format">Formato</Label>
                  <Select value={format} onValueChange={(v) => setFormat(v as BookFormat)}>
                    <SelectTrigger id="book-format">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="physical">Físico</SelectItem>
                      <SelectItem value="ebook">E-book</SelectItem>
                      <SelectItem value="audiobook">Audiobook</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <Label htmlFor="book-publisher">Editora</Label>
                  <Input
                    id="book-publisher"
                    placeholder="Ex: Thomas Nelson Brasil"
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                  />
                </Field>

                <Field>
                  <Label htmlFor="book-isbn">ISBN</Label>
                  <Input
                    id="book-isbn"
                    placeholder="Ex: 9788578601843"
                    value={isbn}
                    onChange={(e) => setIsbn(e.target.value)}
                  />
                </Field>

                <Field className="sm:col-span-2">
                  <Label htmlFor="book-cover-url">URL da capa</Label>
                  <Input
                    id="book-cover-url"
                    aria-describedby="book-cover-url-hint"
                    type="url"
                    placeholder="https://books.google.com/..."
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                  />
                  <p id="book-cover-url-hint" className="text-xs text-muted-foreground">
                    Use um link de imagem do Google Livros ou do Open Library.
                  </p>
                </Field>

                <Field className="sm:col-span-2">
                  <Label htmlFor="book-tags">Tags (separadas por vírgula)</Label>
                  <Input
                    id="book-tags"
                    placeholder="Ex: teologia, clássicos, apologética"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                  />
                </Field>

                <Field className="sm:col-span-2">
                  <Label htmlFor="book-notes">Notas</Label>
                  <Textarea
                    id="book-notes"
                    placeholder="Impressões ou observações gerais sobre a obra..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </Field>

                {formError ? (
                  <Alert tone="error" className="sm:col-span-2">
                    {formError}
                  </Alert>
                ) : null}

                <div className="flex justify-end gap-2 sm:col-span-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      resetCreateForm();
                      setShowForm(false);
                    }}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={createPending}>
                    {createPending ? 'Salvando...' : 'Adicionar livro'}
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {editingBook ? (
        <section
          ref={editRegionRef}
          tabIndex={-1}
          aria-labelledby="edit-book-heading"
          className="scroll-mt-20 focus:outline-none"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !editPending) {
              event.stopPropagation();
              closeEditing();
            }
          }}
        >
          <Card className="border-primary/35">
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div>
                <CardTitle id="edit-book-heading" className="font-serif">
                  {editingBook.id === targetId ? editingBook.title : 'Editar livro'}
                </CardTitle>
                <CardDescription>
                  {editingBook.id === targetId
                    ? `Página ${editingBook.details.currentPage} de ${editingBook.details.totalPages}`
                    : 'Atualize página atual, status, metadados ou busque a capa oficial no Google Books.'}
                </CardDescription>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Fechar edição"
                onClick={closeEditing}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={handleSaveEdit}
                className="grid gap-6 lg:grid-cols-[120px_1fr] lg:items-start"
              >
                <div className="flex flex-col items-center gap-2.5">
                  <BookCover
                    title={editTitle || editingBook.title}
                    author={editAuthor || editingBook.details.author}
                    coverUrl={editCoverUrl || null}
                    size="lg"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="soft"
                    disabled={coverLookupLoading}
                    onClick={() => void handleFindCoverForEditingBook()}
                    className="w-full text-xs"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    {coverLookupLoading ? 'Buscando...' : 'Buscar capa'}
                  </Button>
                  {editCoverUrl.trim() ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditCoverUrl('')}
                      className="w-full text-xs text-muted-foreground hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                      Remover capa
                    </Button>
                  ) : null}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {coverLookupError ? (
                    <Alert tone="error" className="sm:col-span-2">
                      {coverLookupError}
                    </Alert>
                  ) : null}

                  {coverLookupResults.length > 0 ? (
                    <div className="space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3 sm:col-span-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-foreground">
                          Escolha uma capa do Google Books
                        </span>
                        <Button
                          variant="ghost"
                          size="bare"
                          type="button"
                          onClick={() => setCoverLookupResults([])}
                          className="min-h-8 px-2 text-xs"
                        >
                          Fechar
                        </Button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {coverLookupResults.map((candidate) => (
                          <Button
                            variant="ghost"
                            size="bare"
                            key={candidate.id}
                            type="button"
                            onClick={() => {
                              if (candidate.coverUrl) setEditCoverUrl(candidate.coverUrl);
                              if (!editIsbn && candidate.isbn) setEditIsbn(candidate.isbn);
                              if (!editPublisher && candidate.publisher) {
                                setEditPublisher(candidate.publisher);
                              }
                              setCoverLookupResults([]);
                            }}
                            className="flex min-w-0 items-center justify-start gap-2.5 rounded-lg border border-border bg-card p-2 text-left text-card-foreground hover:border-primary/50"
                          >
                            <BookCover
                              title={candidate.title}
                              author={candidate.author}
                              coverUrl={candidate.coverUrl}
                              size="xs"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-xs font-medium text-foreground">
                                {candidate.title}
                              </p>
                              <p className="truncate text-[11px] text-muted-foreground">
                                {candidate.publisher ?? candidate.author}
                              </p>
                            </div>
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <Field>
                    <Label htmlFor="edit-title">Título</Label>
                    <Input
                      id="edit-title"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="edit-author">Autor</Label>
                    <Input
                      id="edit-author"
                      value={editAuthor}
                      onChange={(e) => setEditAuthor(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="edit-current-page">Página atual</Label>
                    <Input
                      id="edit-current-page"
                      type="number"
                      min={0}
                      value={editCurrentPage}
                      onChange={(e) => setEditCurrentPage(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="edit-total-pages">Total de páginas</Label>
                    <Input
                      id="edit-total-pages"
                      type="number"
                      min={1}
                      value={editTotalPages}
                      onChange={(e) => setEditTotalPages(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="edit-status">Status</Label>
                    <Select
                      value={editStatus}
                      onValueChange={(v) => setEditStatus(v as MediaStatus)}
                    >
                      <SelectTrigger id="edit-status">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="planned">Quero ler</SelectItem>
                        <SelectItem value="in_progress">Lendo</SelectItem>
                        <SelectItem value="completed">Concluído</SelectItem>
                        <SelectItem value="paused">Pausado</SelectItem>
                        <SelectItem value="dropped">Abandonado</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <Label htmlFor="edit-format">Formato</Label>
                    <Select
                      value={editFormat}
                      onValueChange={(v) => setEditFormat(v as BookFormat)}
                    >
                      <SelectTrigger id="edit-format">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="physical">Físico</SelectItem>
                        <SelectItem value="ebook">E-book</SelectItem>
                        <SelectItem value="audiobook">Audiobook</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field>
                    <Label htmlFor="edit-publisher">Editora</Label>
                    <Input
                      id="edit-publisher"
                      value={editPublisher}
                      onChange={(e) => setEditPublisher(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="edit-isbn">ISBN</Label>
                    <Input
                      id="edit-isbn"
                      value={editIsbn}
                      onChange={(e) => setEditIsbn(e.target.value)}
                    />
                  </Field>
                  <Field className="sm:col-span-2">
                    <Label htmlFor="edit-cover-url">URL da capa</Label>
                    <Input
                      id="edit-cover-url"
                      type="url"
                      value={editCoverUrl}
                      onChange={(e) => setEditCoverUrl(e.target.value)}
                      aria-describedby="edit-cover-url-hint"
                    />
                    <p id="edit-cover-url-hint" className="text-xs text-muted-foreground">
                      Use um link de imagem do Google Livros ou do Open Library.
                    </p>
                  </Field>
                  <Field className="sm:col-span-2">
                    <Label htmlFor="edit-tags">Tags</Label>
                    <Input
                      id="edit-tags"
                      value={editTagsInput}
                      onChange={(e) => setEditTagsInput(e.target.value)}
                    />
                  </Field>
                  <div className="space-y-1.5 sm:col-span-2">
                    <span className="text-sm font-medium leading-none">Avaliação</span>
                    <StarRating
                      value={editRating}
                      onChange={setEditRating}
                      label="Avaliação"
                      clearStyle="text"
                    />
                  </div>
                  <Field className="sm:col-span-2">
                    <Label htmlFor="edit-notes">Notas</Label>
                    <Textarea
                      id="edit-notes"
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                    />
                  </Field>

                  {editError ? (
                    <Alert tone="error" className="sm:col-span-2">
                      {editError}
                    </Alert>
                  ) : null}

                  <div className="flex flex-col-reverse gap-2 sm:col-span-2 sm:flex-row sm:justify-end">
                    <Button type="button" variant="outline" onClick={closeEditing}>
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={editPending}>
                      {editPending ? 'Salvando...' : 'Salvar alterações'}
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        </section>
      ) : null}

      <div className="space-y-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="books-search-input"
                type="search"
                aria-label="Buscar livros por título ou autor"
                placeholder="Buscar por título ou autor..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-9"
              />
            </div>

            <Select value={sortBy} onValueChange={(v) => setSortBy(v as BookShelfSort)}>
              <SelectTrigger
                id="books-sort-select"
                aria-label="Ordenar estante de livros"
                className="w-full sm:w-52"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(BOOK_SHELF_SORT_LABELS) as BookShelfSort[]).map((key) => (
                  <SelectItem key={key} value={key}>
                    Ordenar: {BOOK_SHELF_SORT_LABELS[key]}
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
                className="w-full sm:w-52"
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
            className="inline-flex self-start rounded-xl border border-border bg-surface-subtle p-1"
          >
            <ToggleGroupItem
              value="grid"
              className="min-h-9 gap-1.5 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Grade
            </ToggleGroupItem>
            <ToggleGroupItem
              value="list"
              className="min-h-9 gap-1.5 px-3 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
            >
              <List className="h-3.5 w-3.5" />
              Lista
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        <div
          role="group"
          aria-label="Filtrar livros por status"
          className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3"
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
                  variant={active ? 'soft' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => setBooksFilter({ status: st })}
                  className="font-metric gap-1.5"
                >
                  <span>{FILTER_STATUS_LABELS[st]}</span>
                  {count !== null ? (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[10px]',
                        active
                          ? 'bg-primary/15 text-primary'
                          : 'bg-surface-subtle text-muted-foreground',
                      )}
                    >
                      {count}
                    </span>
                  ) : null}
                </Button>
              );
            },
          )}
        </div>
      </div>

      {quotesBook ? (
        <BookQuotesPanel book={quotesBook} onClose={closeQuotesPanel} onFeedback={setFeedback} />
      ) : null}

      {booksError ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>{booksError}</span>
          <Button type="button" size="sm" variant="outline" onClick={retryBooks}>
            Tentar novamente
          </Button>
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
            <Card className="space-y-4 p-5" aria-busy="true">
              <div className="flex gap-4">
                <Skeleton className="h-[114px] w-[76px] shrink-0 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
              <Skeleton className="h-8 w-full" />
            </Card>
            <Card className="space-y-4 p-5" aria-busy="true">
              <div className="flex gap-4">
                <Skeleton className="h-[114px] w-[76px] shrink-0 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </div>
              <Skeleton className="h-8 w-full" />
            </Card>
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
          sortedBooks.map((book) => {
            const progress = calculateBookProgress(
              book.details.currentPage,
              book.details.totalPages,
            );
            const tone = getStatusTone(book.status);
            const quotesOpen = quotesBookId === book.id;
            const quickIncrementOpen = quickIncrementBookId === book.id;

            return (
              <Card
                key={book.id}
                interactive
                className={cn(
                  'flex min-w-0 flex-col justify-between transition-colors',
                  quotesOpen && 'border-primary/50 ring-1 ring-primary/20',
                )}
              >
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-1 basis-56 items-start gap-4">
                      <BookCover
                        title={book.title}
                        author={book.details.author}
                        coverUrl={book.coverUrl}
                        size={viewMode === 'list' ? 'sm' : 'md'}
                      />

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                            {STATUS_LABELS[book.status]}
                          </Badge>
                          <Badge variant="outline" className="text-[11px]">
                            {FORMAT_LABELS[book.details.format]}
                          </Badge>
                          <ItemSyncBadge state={getItemSyncState('book', book.id)} />
                        </div>

                        <CardTitle className="font-serif line-clamp-2 text-lg leading-snug">
                          {book.title}
                        </CardTitle>

                        <CardDescription className="truncate">
                          {book.details.author}
                          {book.details.publisher ? ` • ${book.details.publisher}` : ''}
                        </CardDescription>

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
                          clearStyle="icon"
                        />
                      </div>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3.5">
                  <div className="space-y-1.5">
                    <div className="font-metric flex items-center justify-between text-xs text-muted-foreground">
                      <span>
                        {progress.currentPage} / {progress.totalPages} págs
                      </span>
                      <span className="font-semibold text-foreground">{progress.percentage}%</span>
                    </div>
                    <Progress
                      value={progress.percentage}
                      label={`Progresso de ${book.title}`}
                      valueText={`${progress.currentPage} de ${progress.totalPages} páginas (${progress.percentage}%)`}
                      size="sm"
                      tone={book.status === 'completed' ? 'success' : 'primary'}
                    />
                  </div>

                  {book.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {book.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {book.notes ? (
                    <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {book.notes}
                    </p>
                  ) : null}

                  <ItemCollectionsPicker
                    itemId={book.id}
                    itemTitle={book.title}
                    itemType="book"
                    collectionIds={book.collectionIds}
                    onFeedback={setFeedback}
                  />

                  {quickIncrementOpen && book.status !== 'completed' ? (
                    <div className="space-y-2 rounded-xl border border-primary/20 bg-secondary/25 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-medium text-foreground">
                          Avançar páginas rapidamente
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {QUICK_PAGE_INCREMENTS.map((delta) => (
                            <Button
                              key={delta}
                              type="button"
                              size="sm"
                              variant="outline"
                              className="font-metric h-7 px-2.5 text-xs"
                              onClick={() => handleAdvanceByDelta(book, delta)}
                            >
                              +{delta}
                            </Button>
                          ))}
                        </div>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleAdvanceByDelta(book, Number(customIncrementInput));
                        }}
                        className="flex items-center gap-2"
                      >
                        <Input
                          id={`quick-page-input-${book.id}`}
                          type="number"
                          min={1}
                          max={Math.max(1, book.details.totalPages - book.details.currentPage)}
                          placeholder="Outra qtd. de páginas"
                          aria-label={`Adicionar páginas personalizadas em ${book.title}`}
                          value={customIncrementInput}
                          onChange={(e) => setCustomIncrementInput(e.target.value)}
                          className="h-8 bg-card text-xs"
                        />
                        <Button type="submit" size="sm" className="h-8 shrink-0 text-xs">
                          Aplicar
                        </Button>
                      </form>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {book.status !== 'completed' ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleAdvanceByDelta(book, 10)}
                          >
                            +10 págs
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant={quickIncrementOpen ? 'secondary' : 'ghost'}
                            className="h-8 w-8"
                            aria-label={`Opções de avanço rápido de páginas para ${book.title}`}
                            aria-expanded={quickIncrementOpen}
                            onClick={() => {
                              setQuickIncrementBookId((current) =>
                                current === book.id ? null : book.id,
                              );
                              setCustomIncrementInput('');
                            }}
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="soft"
                            onClick={() =>
                              void runQuickProgressSession(
                                book,
                                book.details.totalPages,
                                'Conclusão',
                              )
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Concluir
                          </Button>
                        </>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        variant={quotesOpen ? 'secondary' : 'ghost'}
                        aria-expanded={quotesOpen}
                        onClick={(event) => {
                          if (quotesOpen) {
                            closeQuotesPanel();
                          } else {
                            quotesTriggerRef.current = event.currentTarget;
                            setQuotesBookId(book.id);
                          }
                        }}
                      >
                        <Quote className="h-3.5 w-3.5" />
                        Citações ({book.quotesCount})
                      </Button>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button asChild size="sm" variant="ghost">
                        <Link href={`/reading?book=${book.id}&log=1`}>
                          <CalendarRange className="h-3.5 w-3.5" />
                          Sessão
                        </Link>
                      </Button>

                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        aria-label={`Editar ${book.title}`}
                        onClick={(event) => startEditing(book, event.currentTarget)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>

                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                        aria-label={`Excluir ${book.title}`}
                        disabled={deleteDialog.pending && deleteDialog.target?.id === book.id}
                        onClick={(event) => deleteDialog.open(book, event.currentTarget)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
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
