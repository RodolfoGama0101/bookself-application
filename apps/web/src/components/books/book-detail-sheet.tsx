'use client';

import {
  type BookFormat,
  calculateBookProgress,
  estimateBookRemainingMinutes,
  extractApiErrorMessage,
  formatRemainingReadingTime,
  type GoogleBookSuggestion,
  type ItemSyncState,
  type MediaStatus,
  QUICK_PAGE_INCREMENTS,
  type ReadingSessionKind,
  type UpdateBookInput,
  updateBookSchema,
} from '@bookself/shared';
import {
  ArrowLeft,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  ImagePlus,
  NotebookPen,
  Pencil,
  Plus,
  Quote,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { BookQuotesTab, type CachedBookQuotesState } from '@/components/books/book-quotes-tab';
import {
  BookSessionsTab,
  type CachedBookSessionsState,
} from '@/components/books/book-sessions-tab';
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import {
  DetailSection,
  DetailSheetFrame,
  DetailSpecGrid,
  type DetailSpecItem,
  formatDetailDate,
} from '@/components/media-detail-shell';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StarRating } from '@/components/ui/star-rating';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  type BookItem,
  type BookQuote,
  type ReadingSession,
  useBookself,
} from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

export type BookDetailTab = 'overview' | 'quotes' | 'sessions';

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

const EMPTY_QUOTES_STATE: CachedBookQuotesState = {
  loaded: false,
  loading: false,
  loadingMore: false,
  error: null,
  items: [],
  nextCursor: null,
};

const EMPTY_SESSIONS_STATE: CachedBookSessionsState = {
  loaded: false,
  loading: false,
  loadingMore: false,
  error: null,
  items: [],
  nextCursor: null,
};

function parseTagsInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  );
}

export interface BookDetailSheetProps {
  book: BookItem | null;
  open: boolean;
  initialTab?: BookDetailTab;
  onOpenChange: (open: boolean) => void;
  syncState?: ItemSyncState;
  onQuickUpdate: (book: BookItem, patch: UpdateBookInput, label: string) => Promise<void>;
  onRequestDelete: (book: BookItem, triggerEl?: HTMLElement | null) => void;
  onFeedback?: (feedback: {
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  }) => void;
}

export function BookDetailSheet({
  book,
  open,
  initialTab = 'overview',
  onOpenChange,
  syncState,
  onQuickUpdate,
  onRequestDelete,
  onFeedback,
}: BookDetailSheetProps) {
  const { listBookQuotes, listBookReadingSessions, logReadingSession, searchExternalBooks } =
    useBookself();

  const [activeTab, setActiveTab] = useState<BookDetailTab>(initialTab);
  const [isEditing, setIsEditing] = useState(false);
  const [specsOpen, setSpecsOpen] = useState(false);

  // Unified page updater state (overview tab)
  const [pageInputMode, setPageInputMode] = useState<'page' | 'delta'>('page');
  const [pageInputValue, setPageInputValue] = useState('');
  const [recordAsSession, setRecordAsSession] = useState(true);
  const [pendingAction, setPendingAction] = useState(false);
  const [recentProgressBanner, setRecentProgressBanner] = useState<{
    toPage: number;
    delta: number;
  } | null>(null);

  // Inline notes editor (overview tab)
  const [editingNotes, setEditingNotes] = useState(false);
  const [notesDraft, setNotesDraft] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);

  // Lazy-loaded caches per open book session
  const [quotesState, setQuotesState] = useState<CachedBookQuotesState>(EMPTY_QUOTES_STATE);
  const [quoteFormOpen, setQuoteFormOpen] = useState(false);
  const [quotePrefillPage, setQuotePrefillPage] = useState<number | null>(null);

  const [sessionsState, setSessionsState] = useState<CachedBookSessionsState>(EMPTY_SESSIONS_STATE);
  const [sessionFormOpen, setSessionFormOpen] = useState(false);
  const [sessionInitialKind, setSessionInitialKind] = useState<ReadingSessionKind | undefined>(
    undefined,
  );

  // Inline full edit form state (replaces separate edit Dialog)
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
  const [editPending, setEditPending] = useState(false);
  const [coverLookupLoading, setCoverLookupLoading] = useState(false);
  const [coverLookupResults, setCoverLookupResults] = useState<GoogleBookSuggestion[]>([]);
  const [coverLookupError, setCoverLookupError] = useState<string | null>(null);

  const bookId = book?.id ?? null;

  // Reset per-book UI state when switching book or opening/closing
  useEffect(() => {
    if (!open || !bookId) return;
    setActiveTab(initialTab);
    setIsEditing(false);
    setSpecsOpen(false);
    setEditingNotes(false);
    setRecentProgressBanner(null);
    setPageInputValue('');
    setPageInputMode('page');
    setRecordAsSession(true);
    setQuotesState(EMPTY_QUOTES_STATE);
    setQuoteFormOpen(false);
    setQuotePrefillPage(null);
    setSessionsState(EMPTY_SESSIONS_STATE);
    setSessionFormOpen(false);
    setSessionInitialKind(undefined);
    setEditError(null);
    setCoverLookupResults([]);
    setCoverLookupError(null);
  }, [bookId, initialTab, open]);

  const loadQuotesInitial = useCallback(async () => {
    if (!bookId) return;
    setQuotesState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await listBookQuotes(bookId, { limit: 10 });
      setQuotesState({
        loaded: true,
        loading: false,
        loadingMore: false,
        error: null,
        items: res.items,
        nextCursor: res.nextCursor,
      });
    } catch (err) {
      setQuotesState((prev) => ({
        ...prev,
        loading: false,
        error: extractApiErrorMessage(err, 'Não foi possível carregar as citações deste livro.'),
      }));
    }
  }, [bookId, listBookQuotes]);

  const loadQuotesMore = useCallback(async () => {
    if (!bookId || !quotesState.nextCursor || quotesState.loadingMore) return;
    setQuotesState((prev) => ({ ...prev, loadingMore: true, error: null }));
    try {
      const res = await listBookQuotes(bookId, { limit: 10, cursor: quotesState.nextCursor });
      setQuotesState((prev) => {
        const seen = new Set(prev.items.map((item) => item.id));
        const merged = [...prev.items];
        for (const item of res.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return {
          ...prev,
          loadingMore: false,
          items: merged,
          nextCursor: res.nextCursor,
        };
      });
    } catch (err) {
      setQuotesState((prev) => ({
        ...prev,
        loadingMore: false,
        error: extractApiErrorMessage(err, 'Não foi possível carregar mais citações.'),
      }));
    }
  }, [bookId, listBookQuotes, quotesState.loadingMore, quotesState.nextCursor]);

  const loadSessionsInitial = useCallback(async () => {
    if (!bookId) return;
    setSessionsState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await listBookReadingSessions(bookId, { limit: 10 });
      setSessionsState({
        loaded: true,
        loading: false,
        loadingMore: false,
        error: null,
        items: res.items,
        nextCursor: res.nextCursor,
      });
    } catch (err) {
      setSessionsState((prev) => ({
        ...prev,
        loading: false,
        error: extractApiErrorMessage(err, 'Não foi possível carregar as sessões deste livro.'),
      }));
    }
  }, [bookId, listBookReadingSessions]);

  const loadSessionsMore = useCallback(async () => {
    if (!bookId || !sessionsState.nextCursor || sessionsState.loadingMore) return;
    setSessionsState((prev) => ({ ...prev, loadingMore: true, error: null }));
    try {
      const res = await listBookReadingSessions(bookId, {
        limit: 10,
        cursor: sessionsState.nextCursor,
      });
      setSessionsState((prev) => {
        const seen = new Set(prev.items.map((item) => item.id));
        const merged = [...prev.items];
        for (const item of res.items) {
          if (!seen.has(item.id)) merged.push(item);
        }
        return {
          ...prev,
          loadingMore: false,
          items: merged,
          nextCursor: res.nextCursor,
        };
      });
    } catch (err) {
      setSessionsState((prev) => ({
        ...prev,
        loadingMore: false,
        error: extractApiErrorMessage(err, 'Não foi possível carregar mais sessões.'),
      }));
    }
  }, [bookId, listBookReadingSessions, sessionsState.loadingMore, sessionsState.nextCursor]);

  // Lazy-load only when user opens Quotes or Sessions tab
  useEffect(() => {
    if (!open || !bookId || isEditing) return;
    if (
      activeTab === 'quotes' &&
      !quotesState.loaded &&
      !quotesState.loading &&
      !quotesState.error
    ) {
      void loadQuotesInitial();
    }
    if (
      activeTab === 'sessions' &&
      !sessionsState.loaded &&
      !sessionsState.loading &&
      !sessionsState.error
    ) {
      void loadSessionsInitial();
    }
  }, [
    activeTab,
    bookId,
    isEditing,
    loadQuotesInitial,
    loadSessionsInitial,
    open,
    quotesState.error,
    quotesState.loaded,
    quotesState.loading,
    sessionsState.error,
    sessionsState.loaded,
    sessionsState.loading,
  ]);

  const handleQuoteCreated = useCallback((quote: BookQuote) => {
    setQuotesState((prev) => ({
      ...prev,
      loaded: true,
      items: [quote, ...prev.items.filter((item) => item.id !== quote.id)],
    }));
  }, []);

  const handleQuoteDeleted = useCallback((quoteId: string) => {
    setQuotesState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== quoteId),
    }));
  }, []);

  const handleSessionCreated = useCallback((session: ReadingSession) => {
    setSessionsState((prev) => ({
      ...prev,
      loaded: true,
      items: [session, ...prev.items.filter((item) => item.id !== session.id)],
    }));
  }, []);

  const handleSessionDeleted = useCallback((sessionId: string) => {
    setSessionsState((prev) => ({
      ...prev,
      items: prev.items.filter((item) => item.id !== sessionId),
    }));
  }, []);

  if (!book) {
    return null;
  }

  const currentBook = book;
  const progress = calculateBookProgress(
    currentBook.details.currentPage,
    currentBook.details.totalPages,
  );
  const remainingMinutes =
    currentBook.status === 'completed'
      ? null
      : estimateBookRemainingMinutes(progress.currentPage, progress.totalPages);
  const startedLabel = formatDetailDate(currentBook.startedAt);
  const finishedLabel = formatDetailDate(currentBook.finishedAt);

  const specItems: DetailSpecItem[] = [
    { label: 'Formato', value: FORMAT_LABELS[currentBook.details.format] },
    { label: 'Páginas', value: String(currentBook.details.totalPages), tabular: true },
    ...(currentBook.details.publisher
      ? [{ label: 'Editora', value: currentBook.details.publisher }]
      : []),
    ...(currentBook.details.isbn
      ? [{ label: 'ISBN', value: currentBook.details.isbn, tabular: true }]
      : []),
    ...(startedLabel ? [{ label: 'Iniciado em', value: startedLabel, tabular: true }] : []),
    ...(finishedLabel ? [{ label: 'Concluído em', value: finishedLabel, tabular: true }] : []),
  ];

  // Preview transition for the unified page input
  const parsedRawInput = pageInputValue.trim() === '' ? null : Number(pageInputValue);
  const computedTargetPage =
    parsedRawInput !== null && Number.isFinite(parsedRawInput) && Number.isInteger(parsedRawInput)
      ? pageInputMode === 'delta'
        ? Math.min(currentBook.details.totalPages, currentBook.details.currentPage + parsedRawInput)
        : parsedRawInput
      : null;
  const computedDelta =
    computedTargetPage !== null ? computedTargetPage - currentBook.details.currentPage : null;
  const isTargetValid =
    computedTargetPage !== null &&
    computedTargetPage >= 0 &&
    computedTargetPage <= currentBook.details.totalPages &&
    computedDelta !== 0;

  function openEditMode() {
    setEditTitle(currentBook.title);
    setEditAuthor(currentBook.details.author);
    setEditTotalPages(String(currentBook.details.totalPages));
    setEditCurrentPage(String(currentBook.details.currentPage));
    setEditStatus(currentBook.status);
    setEditFormat(currentBook.details.format);
    setEditPublisher(currentBook.details.publisher ?? '');
    setEditIsbn(currentBook.details.isbn ?? '');
    setEditCoverUrl(currentBook.coverUrl ?? '');
    setEditRating(currentBook.rating ?? null);
    setEditTagsInput(currentBook.tags.join(', '));
    setEditNotes(currentBook.notes);
    setEditError(null);
    setCoverLookupResults([]);
    setCoverLookupError(null);
    setIsEditing(true);
  }

  async function applyTargetPage(targetPage: number, sourceLabel?: string) {
    if (pendingAction) return;
    const clampedTarget = Math.max(0, Math.min(currentBook.details.totalPages, targetPage));
    const delta = clampedTarget - currentBook.details.currentPage;
    if (delta === 0) return;

    setPendingAction(true);
    try {
      const shouldLogSession = recordAsSession && delta > 0;
      if (shouldLogSession) {
        const label = sourceLabel ?? `+${delta} págs`;
        const outcome = await logReadingSession({
          bookId: currentBook.id,
          kind: 'reading',
          source: 'progress_advance',
          toPage: clampedTarget,
          note: '',
          syncBookProgress: true,
        });
        if (outcome.data?.session && sessionsState.loaded) {
          handleSessionCreated(outcome.data.session);
        }
        onFeedback?.({
          tone: outcome.status === 'queued' ? 'warning' : 'success',
          message:
            outcome.status === 'queued'
              ? `${label} em "${currentBook.title}" salvo como pendente.`
              : `${label} e sessão registrados para "${currentBook.title}".`,
        });
      } else {
        const label = sourceLabel ?? `Página ${clampedTarget}`;
        await onQuickUpdate(currentBook, { currentPage: clampedTarget }, label);
      }

      setPageInputValue('');
      setRecentProgressBanner({ toPage: clampedTarget, delta });
    } catch (err) {
      onFeedback?.({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível atualizar "${currentBook.title}".`),
      });
    } finally {
      setPendingAction(false);
    }
  }

  async function handleSubmitUnifiedPage(event: React.FormEvent) {
    event.preventDefault();
    if (!isTargetValid || computedTargetPage === null || computedDelta === null) return;
    const label = computedDelta > 0 ? `+${computedDelta} págs` : `Página ${computedTargetPage}`;
    await applyTargetPage(computedTargetPage, label);
  }

  async function handleSaveInlineNotes() {
    if (notesSaving) return;
    setNotesSaving(true);
    try {
      await onQuickUpdate(currentBook, { notes: notesDraft }, 'Notas pessoais');
      setEditingNotes(false);
    } finally {
      setNotesSaving(false);
    }
  }

  async function handleFindCover() {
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

  async function handleSaveFullEdit(event: React.FormEvent) {
    event.preventDefault();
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
      setEditError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setEditPending(true);
    try {
      await onQuickUpdate(currentBook, parsed.data, 'Alterações');
      setIsEditing(false);
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível salvar as alterações.'));
    } finally {
      setEditPending(false);
    }
  }

  const headerLeft = isEditing ? (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      disabled={editPending}
      onClick={() => setIsEditing(false)}
      className="-ml-2 h-9 px-2.5 text-xs"
    >
      <ArrowLeft aria-hidden="true" className="h-4 w-4" />
      Voltar aos detalhes
    </Button>
  ) : null;

  const footer = isEditing ? (
    <div key="footer-editing" className="flex items-center justify-end gap-2">
      <Button
        key="footer-edit-cancel"
        type="button"
        variant="outline"
        disabled={editPending}
        onClick={() => setIsEditing(false)}
        className="min-h-10"
      >
        Cancelar
      </Button>
      <Button
        key="footer-edit-submit"
        type="submit"
        form={`edit-book-sheet-form-${currentBook.id}`}
        disabled={editPending}
        className="min-h-10"
      >
        {editPending ? 'Salvando...' : 'Salvar alterações'}
      </Button>
    </div>
  ) : activeTab === 'overview' ? (
    <div key="footer-overview" className="flex items-center gap-2">
      {currentBook.status !== 'completed' ? (
        <>
          <Button
            key="footer-advance-10"
            type="button"
            className="font-metric min-h-10 flex-1 sm:flex-none"
            disabled={pendingAction}
            onClick={() =>
              void applyTargetPage(
                Math.min(currentBook.details.totalPages, currentBook.details.currentPage + 10),
                '+10 págs',
              )
            }
          >
            +10 págs
          </Button>
          <Button
            key="footer-complete"
            type="button"
            variant="outline"
            className="min-h-10"
            disabled={pendingAction}
            onClick={() => void applyTargetPage(currentBook.details.totalPages, 'Conclusão')}
          >
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            Concluir
          </Button>
        </>
      ) : (
        <Button
          key="footer-reread"
          type="button"
          variant="outline"
          className="min-h-10 flex-1 sm:flex-none"
          onClick={() => {
            setSessionInitialKind('reread');
            setSessionFormOpen(true);
            setActiveTab('sessions');
          }}
        >
          <CalendarRange aria-hidden="true" className="h-4 w-4" />
          Registrar releitura
        </Button>
      )}

      <Button
        key="footer-open-edit"
        type="button"
        variant="outline"
        className="min-h-10 sm:ml-auto"
        onClick={openEditMode}
      >
        <Pencil aria-hidden="true" className="h-4 w-4" />
        Editar
      </Button>
    </div>
  ) : activeTab === 'quotes' ? (
    <div key="footer-quotes" className="flex items-center justify-between gap-2">
      <p className="font-metric text-xs text-muted-foreground">
        {currentBook.quotesCount}{' '}
        {currentBook.quotesCount === 1 ? 'citação salva' : 'citações salvas'}
      </p>
      {!quoteFormOpen ? (
        <Button
          type="button"
          size="sm"
          onClick={() => {
            setQuotePrefillPage(
              currentBook.details.currentPage > 0 ? currentBook.details.currentPage : null,
            );
            setQuoteFormOpen(true);
          }}
          className="min-h-10 sm:min-h-9"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          Nova citação
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setQuoteFormOpen(false)}
          className="min-h-10 sm:min-h-9"
        >
          Fechar formulário
        </Button>
      )}
    </div>
  ) : (
    <div key="footer-sessions" className="flex items-center justify-between gap-2">
      <p className="font-metric text-xs text-muted-foreground">
        Pág. {currentBook.details.currentPage} / {currentBook.details.totalPages}
      </p>
      {!sessionFormOpen ? (
        <Button
          type="button"
          size="sm"
          onClick={() => setSessionFormOpen(true)}
          className="min-h-10 sm:min-h-9"
        >
          <Plus aria-hidden="true" className="h-4 w-4" />
          Nova sessão
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setSessionFormOpen(false)}
          className="min-h-10 sm:min-h-9"
        >
          Fechar formulário
        </Button>
      )}
    </div>
  );

  return (
    <DetailSheetFrame
      open={open}
      onOpenChange={onOpenChange}
      closeDisabled={editPending}
      backdropCoverUrl={currentBook.coverUrl}
      headerLeft={headerLeft}
      hero={
        <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-5 sm:text-left">
          <BookCover
            title={isEditing ? editTitle || currentBook.title : currentBook.title}
            author={
              isEditing ? editAuthor || currentBook.details.author : currentBook.details.author
            }
            coverUrl={isEditing ? editCoverUrl || null : currentBook.coverUrl}
            size="lg"
            priority
            className="shrink-0 shadow-md"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
              {!isEditing ? (
                <Select
                  value={currentBook.status}
                  onValueChange={(nextStatus) =>
                    void onQuickUpdate(
                      currentBook,
                      { status: nextStatus as MediaStatus },
                      `Status: ${STATUS_LABELS[nextStatus as MediaStatus]}`,
                    )
                  }
                >
                  <SelectTrigger
                    id={`sheet-book-status-${currentBook.id}`}
                    aria-label={`Alterar status de ${currentBook.title}`}
                    className="h-7 w-auto gap-1.5 rounded-full border-border bg-card/90 px-2.5 text-xs font-medium shadow-none"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(STATUS_LABELS) as MediaStatus[]).map((status) => (
                      <SelectItem key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Badge variant="secondary">Editando ficha</Badge>
              )}

              <Badge variant="outline">{FORMAT_LABELS[currentBook.details.format]}</Badge>
              {syncState ? <ItemSyncBadge state={syncState} /> : null}
            </div>

            <div className="space-y-0.5">
              <DialogTitle className="break-words text-lg font-semibold leading-tight tracking-[-0.015em] text-foreground sm:text-xl">
                {isEditing ? `Editar: ${currentBook.title}` : currentBook.title}
              </DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {currentBook.details.author}
                {currentBook.details.publisher ? ` · ${currentBook.details.publisher}` : ''}
              </DialogDescription>
            </div>

            {!isEditing ? (
              <div className="flex justify-center sm:justify-start">
                <StarRating
                  value={currentBook.rating ?? null}
                  onChange={(next) =>
                    void onQuickUpdate(
                      currentBook,
                      { rating: next },
                      next === null ? 'Remoção de avaliação' : 'Avaliação',
                    )
                  }
                  label={`Avaliação de ${currentBook.title}`}
                  clearStyle="text"
                />
              </div>
            ) : null}
          </div>
        </div>
      }
      footer={footer}
    >
      {isEditing ? (
        <form
          id={`edit-book-sheet-form-${currentBook.id}`}
          onSubmit={handleSaveFullEdit}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="soft"
              disabled={coverLookupLoading}
              onClick={() => void handleFindCover()}
              className="text-xs"
            >
              <ImagePlus aria-hidden="true" className="h-3.5 w-3.5" />
              {coverLookupLoading ? 'Buscando capas...' : 'Buscar capa no Google Books'}
            </Button>
            {editCoverUrl.trim() ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setEditCoverUrl('')}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
                Remover capa
              </Button>
            ) : null}
          </div>

          {coverLookupError ? <Alert tone="error">{coverLookupError}</Alert> : null}

          {coverLookupResults.length > 0 ? (
            <div className="space-y-2 rounded-xl border border-border bg-surface-subtle/60 p-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-foreground">
                  Escolha uma capa do Google Books
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setCoverLookupResults([])}
                  className="h-7 px-2 text-xs"
                >
                  Fechar
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <Label htmlFor={`sheet-edit-title-${currentBook.id}`}>Título</Label>
              <Input
                id={`sheet-edit-title-${currentBook.id}`}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="text-base sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-author-${currentBook.id}`}>Autor</Label>
              <Input
                id={`sheet-edit-author-${currentBook.id}`}
                value={editAuthor}
                onChange={(e) => setEditAuthor(e.target.value)}
                className="text-base sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-current-${currentBook.id}`}>Página atual</Label>
              <Input
                id={`sheet-edit-current-${currentBook.id}`}
                type="number"
                min={0}
                value={editCurrentPage}
                onChange={(e) => setEditCurrentPage(e.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-total-${currentBook.id}`}>Total de páginas</Label>
              <Input
                id={`sheet-edit-total-${currentBook.id}`}
                type="number"
                min={1}
                value={editTotalPages}
                onChange={(e) => setEditTotalPages(e.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-status-${currentBook.id}`}>Status</Label>
              <Select
                value={editStatus}
                onValueChange={(value) => setEditStatus(value as MediaStatus)}
              >
                <SelectTrigger id={`sheet-edit-status-${currentBook.id}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABELS) as MediaStatus[]).map((status) => (
                    <SelectItem key={status} value={status}>
                      {STATUS_LABELS[status]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-format-${currentBook.id}`}>Formato</Label>
              <Select
                value={editFormat}
                onValueChange={(value) => setEditFormat(value as BookFormat)}
              >
                <SelectTrigger id={`sheet-edit-format-${currentBook.id}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(FORMAT_LABELS) as BookFormat[]).map((format) => (
                    <SelectItem key={format} value={format}>
                      {FORMAT_LABELS[format]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-publisher-${currentBook.id}`}>Editora</Label>
              <Input
                id={`sheet-edit-publisher-${currentBook.id}`}
                value={editPublisher}
                onChange={(e) => setEditPublisher(e.target.value)}
                className="text-base sm:text-sm"
              />
            </Field>
            <Field>
              <Label htmlFor={`sheet-edit-isbn-${currentBook.id}`}>ISBN</Label>
              <Input
                id={`sheet-edit-isbn-${currentBook.id}`}
                value={editIsbn}
                onChange={(e) => setEditIsbn(e.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>
            <Field className="sm:col-span-2">
              <Label htmlFor={`sheet-edit-cover-${currentBook.id}`}>URL da capa</Label>
              <Input
                id={`sheet-edit-cover-${currentBook.id}`}
                type="url"
                value={editCoverUrl}
                onChange={(e) => setEditCoverUrl(e.target.value)}
                className="text-base sm:text-sm"
              />
            </Field>
            <Field className="sm:col-span-2">
              <Label htmlFor={`sheet-edit-tags-${currentBook.id}`}>
                Tags (separadas por vírgula)
              </Label>
              <Input
                id={`sheet-edit-tags-${currentBook.id}`}
                value={editTagsInput}
                onChange={(e) => setEditTagsInput(e.target.value)}
                className="text-base sm:text-sm"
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
              <Label htmlFor={`sheet-edit-notes-${currentBook.id}`}>Notas pessoais</Label>
              <Textarea
                id={`sheet-edit-notes-${currentBook.id}`}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="min-h-24 text-base sm:text-sm"
              />
            </Field>
          </div>

          {editError ? <Alert tone="error">{editError}</Alert> : null}
        </form>
      ) : (
        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as BookDetailTab)}
          className="space-y-5"
        >
          <TabsList className="-mx-5 w-[calc(100%+2.5rem)] gap-0.5 px-3 sm:-mx-7 sm:w-[calc(100%+3.5rem)] sm:gap-1 sm:px-7">
            <TabsTrigger
              value="overview"
              className="flex-1 gap-1 px-2 text-[13px] sm:flex-none sm:gap-2 sm:px-3.5 sm:text-sm"
            >
              Progresso
            </TabsTrigger>
            <TabsTrigger
              value="quotes"
              className="flex-1 gap-1 px-2 text-[13px] sm:flex-none sm:gap-2 sm:px-3.5 sm:text-sm"
            >
              <Quote aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              Citações
              <span className="font-metric text-xs text-muted-foreground">
                ({currentBook.quotesCount})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="sessions"
              className="flex-1 gap-1 px-2 text-[13px] sm:flex-none sm:gap-2 sm:px-3.5 sm:text-sm"
            >
              <CalendarRange aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              Sessões
            </TabsTrigger>
          </TabsList>

          <TabsContent value="overview" className="space-y-5">
            <div className="space-y-3.5 rounded-xl border border-border bg-surface-subtle/60 p-4">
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
                      currentBook.status === 'completed' ? 'text-success' : 'text-foreground',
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
                label={`Progresso de ${currentBook.title}`}
                valueText={`${progress.currentPage} de ${progress.totalPages} páginas (${progress.percentage}%)`}
                size="md"
                tone="success"
              />

              {currentBook.status !== 'completed' ? (
                <div className="space-y-3 border-t border-border/60 pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ToggleGroup
                      type="single"
                      aria-label="Modo de atualização de página"
                      value={pageInputMode}
                      onValueChange={(value) => {
                        if (value === 'page' || value === 'delta') {
                          setPageInputMode(value);
                          setPageInputValue('');
                        }
                      }}
                      className="inline-flex rounded-lg border border-border bg-card p-0.5"
                    >
                      <ToggleGroupItem
                        value="page"
                        className="h-8 rounded-md px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                      >
                        Ir para pág.
                      </ToggleGroupItem>
                      <ToggleGroupItem
                        value="delta"
                        className="h-8 rounded-md px-2.5 text-xs data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                      >
                        Avançar (+N)
                      </ToggleGroupItem>
                    </ToggleGroup>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_PAGE_INCREMENTS.map((delta) => (
                        <Button
                          key={delta}
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={pendingAction}
                          className="font-metric min-h-9 bg-card px-2.5 text-xs"
                          onClick={() =>
                            void applyTargetPage(
                              Math.min(
                                currentBook.details.totalPages,
                                currentBook.details.currentPage + delta,
                              ),
                              `+${delta} págs`,
                            )
                          }
                        >
                          +{delta}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleSubmitUnifiedPage} className="flex items-center gap-2">
                    <Input
                      id={`sheet-unified-page-${currentBook.id}`}
                      type="number"
                      min={pageInputMode === 'delta' ? 1 : 0}
                      max={
                        pageInputMode === 'delta'
                          ? Math.max(
                              1,
                              currentBook.details.totalPages - currentBook.details.currentPage,
                            )
                          : currentBook.details.totalPages
                      }
                      placeholder={
                        pageInputMode === 'delta'
                          ? 'Ex: 20 páginas lidas'
                          : `Estou na pág. (0–${currentBook.details.totalPages})`
                      }
                      aria-label={
                        pageInputMode === 'delta'
                          ? `Adicionar páginas lidas em ${currentBook.title}`
                          : `Definir página atual de ${currentBook.title}`
                      }
                      value={pageInputValue}
                      onChange={(e) => setPageInputValue(e.target.value)}
                      className="font-metric h-10 bg-card text-base sm:h-9 sm:text-sm"
                    />
                    <Button
                      type="submit"
                      size="sm"
                      disabled={pendingAction || !isTargetValid}
                      className="h-10 shrink-0 px-4 sm:h-9"
                    >
                      Atualizar
                    </Button>
                  </form>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`sheet-log-session-toggle-${currentBook.id}`}
                        checked={recordAsSession}
                        onCheckedChange={(checked) => setRecordAsSession(checked === true)}
                      />
                      <Label
                        htmlFor={`sheet-log-session-toggle-${currentBook.id}`}
                        className="cursor-pointer text-xs font-normal text-muted-foreground"
                      >
                        Registrar no histórico de sessões
                      </Label>
                    </div>

                    {computedTargetPage !== null &&
                    computedDelta !== null &&
                    computedDelta !== 0 ? (
                      <span
                        className={cn(
                          'font-metric text-xs font-medium',
                          isTargetValid ? 'text-foreground' : 'text-destructive',
                        )}
                      >
                        {isTargetValid
                          ? `Pág. ${currentBook.details.currentPage} → ${computedTargetPage} (${computedDelta > 0 ? '+' : ''}${computedDelta} págs)`
                          : `Use um valor entre 0 e ${currentBook.details.totalPages}`}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            {recentProgressBanner ? (
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/30 bg-success-subtle px-3.5 py-2.5 text-xs"
              >
                <span className="font-metric font-medium text-foreground">
                  Pág. {recentProgressBanner.toPage} salva (
                  {recentProgressBanner.delta > 0 ? '+' : ''}
                  {recentProgressBanner.delta} págs)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 bg-card px-2.5 text-xs"
                    onClick={() => {
                      setQuotePrefillPage(recentProgressBanner.toPage);
                      setQuoteFormOpen(true);
                      setActiveTab('quotes');
                    }}
                  >
                    <Quote aria-hidden="true" className="h-3.5 w-3.5" />
                    Adicionar citação
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-xs"
                    onClick={() => setActiveTab('sessions')}
                  >
                    Ver sessões
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Dispensar aviso de progresso"
                    className="h-7 w-7"
                    onClick={() => setRecentProgressBanner(null)}
                  >
                    <X aria-hidden="true" className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ) : null}

            <DetailSection
              title="Notas pessoais"
              action={
                !editingNotes && currentBook.notes.trim() ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-xs"
                    onClick={() => {
                      setNotesDraft(currentBook.notes);
                      setEditingNotes(true);
                    }}
                  >
                    Editar
                  </Button>
                ) : null
              }
            >
              {editingNotes ? (
                <div className="space-y-2.5 rounded-xl border border-border bg-surface-subtle/50 p-3.5">
                  <Textarea
                    id={`sheet-inline-notes-${currentBook.id}`}
                    aria-label={`Notas pessoais de ${currentBook.title}`}
                    placeholder="Escreva impressões, resumos ou ideias sobre esta leitura..."
                    value={notesDraft}
                    onChange={(e) => setNotesDraft(e.target.value)}
                    className="min-h-24 bg-card text-base sm:text-sm"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={notesSaving}
                      onClick={() => setEditingNotes(false)}
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      disabled={notesSaving}
                      onClick={() => void handleSaveInlineNotes()}
                    >
                      {notesSaving ? 'Salvando...' : 'Salvar notas'}
                    </Button>
                  </div>
                </div>
              ) : currentBook.notes.trim() ? (
                <div className="rounded-xl border border-border bg-card p-4">
                  <p className="max-w-[65ch] whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                    {currentBook.notes}
                  </p>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto w-full justify-start gap-2.5 rounded-xl border-dashed bg-surface-subtle/30 px-4 py-3 text-left text-sm font-normal text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setNotesDraft('');
                    setEditingNotes(true);
                  }}
                >
                  <NotebookPen aria-hidden="true" className="h-4 w-4 shrink-0" />
                  <span>Adicionar notas e impressões sobre esta leitura</span>
                </Button>
              )}
            </DetailSection>

            <DetailSection title="Coleções">
              <ItemCollectionsPicker
                itemId={currentBook.id}
                itemTitle={currentBook.title}
                itemType="book"
                collectionIds={currentBook.collectionIds}
                onFeedback={onFeedback}
              />
            </DetailSection>

            {currentBook.tags.length > 0 ? (
              <DetailSection title="Tags">
                <div className="flex flex-wrap gap-1.5">
                  {currentBook.tags.map((tag) => (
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

            <Collapsible open={specsOpen} onOpenChange={setSpecsOpen} className="space-y-2.5">
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  className="h-auto w-full justify-between rounded-xl border border-border bg-surface-subtle/40 px-4 py-3 text-left hover:bg-surface-subtle"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground">Ficha da edição</p>
                    <p className="truncate text-xs font-normal text-muted-foreground">
                      {FORMAT_LABELS[currentBook.details.format]} · {currentBook.details.totalPages}{' '}
                      págs
                      {currentBook.details.publisher ? ` · ${currentBook.details.publisher}` : ''}
                    </p>
                  </div>
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150',
                      specsOpen && 'rotate-180',
                    )}
                  />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-3 pt-1">
                <DetailSpecGrid items={specItems} />
              </CollapsibleContent>
            </Collapsible>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
              <Button type="button" size="sm" variant="outline" onClick={openEditMode}>
                <Pencil aria-hidden="true" className="h-4 w-4" />
                Editar ficha completa
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="text-destructive hover:bg-destructive-subtle hover:text-destructive-foreground"
                onClick={(event) => onRequestDelete(currentBook, event.currentTarget)}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" />
                Excluir livro
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="quotes">
            <BookQuotesTab
              book={currentBook}
              state={quotesState}
              formOpen={quoteFormOpen}
              onFormOpenChange={setQuoteFormOpen}
              prefillPage={quotePrefillPage}
              onClearPrefillPage={() => setQuotePrefillPage(null)}
              onRetry={() => void loadQuotesInitial()}
              onLoadMore={() => void loadQuotesMore()}
              onQuoteCreated={handleQuoteCreated}
              onQuoteDeleted={handleQuoteDeleted}
              onFeedback={onFeedback}
            />
          </TabsContent>

          <TabsContent value="sessions">
            <BookSessionsTab
              book={currentBook}
              state={sessionsState}
              formOpen={sessionFormOpen}
              onFormOpenChange={setSessionFormOpen}
              initialKind={sessionInitialKind}
              onClearInitialKind={() => setSessionInitialKind(undefined)}
              onRetry={() => void loadSessionsInitial()}
              onLoadMore={() => void loadSessionsMore()}
              onSessionCreated={handleSessionCreated}
              onSessionDeleted={handleSessionDeleted}
              onFeedback={onFeedback}
            />
          </TabsContent>
        </Tabs>
      )}
    </DetailSheetFrame>
  );
}
