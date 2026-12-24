'use client';

import {
  BIBLE_BOOKS,
  BIBLE_FREQUENCY_LABELS,
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  type BiblePlanSchedule,
  buildArchiveBiblePlanCopy,
  buildBibleReadingGuidance,
  buildClearBibleBookCopy,
  buildDeleteBiblePlanCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  createBibleNoteSchema,
  type CreateBiblePlanInput,
  extractApiErrorMessage,
  formatShortCivilDatePt,
  getChapterButtonLabel,
  groupBibleBooksByDivision,
  projectCompletionDate,
  realignScheduleToToday,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
  shiftScheduleForResume,
  shouldConfirmClearBibleBook,
  SyncMutationError,
  type Testament,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BarChart3,
  BookOpen,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Loader2,
  MoreHorizontal,
  NotebookPen,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CreatePlanDialog } from '@/components/bible/create-plan-dialog';
import { formatCivilDateNumericPt } from '@/components/bible/date-utils';
import { BibleScheduleFields } from '@/components/bible/schedule-fields';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { BibleSplitSkeleton, PageSkeleton } from '@/components/ui/page-skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type BibleNote, type BiblePlan, useBookself } from '@/lib/bookself-provider';
import { createPendingKeyLock } from '@/lib/confirm-action';
import { cn } from '@/lib/utils';

type TestamentFilter = 'ALL' | Testament;

type BibleConfirmTarget =
  | { kind: 'delete-plan'; plan: BiblePlan; isActive: boolean }
  | { kind: 'archive-plan'; plan: BiblePlan; isActive: boolean }
  | {
      kind: 'clear-book';
      bookCode: string;
      bookName: string;
      chapters: number[];
      totalChapters: number;
      planName: string | null;
    }
  | { kind: 'delete-note'; note: BibleNote; referenceLabel: string };

interface BibleFeedbackState {
  tone: 'success' | 'warning' | 'error' | 'info';
  message: string;
  undo?:
    | {
        kind: 'single';
        planId: string;
        bookCode: string;
        chapters: number[];
        completed: boolean;
      }
    | {
        kind: 'batch';
        planId: string;
        items: Array<{ bookCode: string; chapters: number[] }>;
        completed: boolean;
        count: number;
      };
  retry?: () => Promise<void>;
}

const GUIDANCE_STATUS_BADGE: Record<
  string,
  { label: string; variant: 'success' | 'info' | 'warning' | 'secondary' | 'muted' }
> = {
  completed: { label: 'Concluído', variant: 'success' },
  free: { label: 'Ritmo livre', variant: 'secondary' },
  paused: { label: 'Pausado', variant: 'muted' },
  scheduled: { label: 'Agendado', variant: 'info' },
  done_today: { label: 'Hoje concluído', variant: 'success' },
  on_track: { label: 'Em dia', variant: 'info' },
  ahead: { label: 'Adiantado', variant: 'success' },
  behind: { label: 'Em atraso', variant: 'warning' },
};

function formatNoteDatePt(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

function formatMonthLabelPt(monthIso: string): string {
  const [year, month] = monthIso.split('-').map(Number);
  if (!year || !month) return monthIso;
  const dt = new Date(Date.UTC(year, month - 1, 1));
  const label = dt.toLocaleDateString('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function formatNoteReference(bookName: string, chapter: number, verse: string | null): string {
  return verse ? `${bookName} ${chapter}:${verse}` : `${bookName} ${chapter}`;
}

export default function BiblePage() {
  return (
    <Suspense fallback={<PageSkeleton variant="bible" label="Carregando leitura bíblica…" />}>
      <BibleRoute />
    </Suspense>
  );
}

function BibleRoute() {
  const params = useSearchParams();
  const book = BIBLE_BOOKS.find((entry) => entry.code === params.get('book')?.toUpperCase());
  const chapter = Number(params.get('chapter'));
  const target =
    book && Number.isInteger(chapter) && chapter > 0 && chapter <= book.chapters ? chapter : null;
  const planId = params.get('plan');
  const create = params.has('new');
  return (
    <BibleReader
      key={JSON.stringify([book?.code, target, planId, create])}
      bookCode={book?.code ?? null}
      chapter={target}
      planId={planId}
      create={create}
    />
  );
}

function BibleReader({
  bookCode,
  chapter: resumeChapter,
  planId,
  create,
}: {
  bookCode: string | null;
  chapter: number | null;
  planId: string | null;
  create: boolean;
}) {
  const {
    plans,
    activePlanId,
    bibleSummary,
    activity,
    queries,
    ensurePlansLoaded,
    ensureActivityLoaded,
    retryPlans,
    getItemSyncState,
    setActivePlan,
    createPlan,
    updatePlanSchedule,
    archivePlan,
    unarchivePlan,
    deletePlan,
    toggleChapters,
    toggleChaptersBatch,
    toggleWholeBook,
    chapterSyncError,
    retryChapterSync,
    dismissChapterSyncError,
    fetchBibleNotes,
    createBibleNote,
    deleteBibleNote,
  } = useBookself();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);
  const [showCalendarPanel, setShowCalendarPanel] = useState(false);
  const [showCycleOptions, setShowCycleOptions] = useState(false);
  const [showNotesSection, setShowNotesSection] = useState(false);

  const [filter, setFilter] = useState<TestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState<string | null>(bookCode);
  const [highlightChapter, setHighlightChapter] = useState<number | null>(resumeChapter);
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(planId);
  const [showPlanForm, setShowPlanForm] = useState(create);
  const defaultTodayIso = useMemo(
    () => bibleSummary?.today || new Date().toISOString().slice(0, 10),
    [bibleSummary?.today],
  );
  const [scheduleDraft, setScheduleDraft] = useState<{
    planId: string;
    schedule: BiblePlanSchedule;
  } | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planActionPending, setPlanActionPending] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<BibleFeedbackState | null>(null);
  const [batchPending, setBatchPending] = useState(false);
  const [undoPending, setUndoPending] = useState(false);
  const [retryPending, setRetryPending] = useState(false);

  // Study notes state (scoped to the currently selected Bible book)
  const [notes, setNotes] = useState<BibleNote[]>([]);
  const [notesNextCursor, setNotesNextCursor] = useState<string | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesLoadingMore, setNotesLoadingMore] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [noteChapterFilter, setNoteChapterFilter] = useState<number>(0);
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [mobileBookListOpen, setMobileBookListOpen] = useState(false);
  const [noteChapterInput, setNoteChapterInput] = useState<number>(resumeChapter ?? 1);
  const [noteVerseInput, setNoteVerseInput] = useState('');
  const [noteVerseTextInput, setNoteVerseTextInput] = useState('');
  const [noteTextInput, setNoteTextInput] = useState('');
  const [noteFormError, setNoteFormError] = useState<string | null>(null);
  const [noteSaving, setNoteSaving] = useState(false);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const targetChapterRef = useRef<HTMLButtonElement | null>(null);
  const chapterGridRef = useRef<HTMLDivElement | null>(null);
  const chapterRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const focusedResumeRef = useRef(false);
  const actionLockRef = useRef(createPendingKeyLock());
  const confirmDialog = useConfirmDialog<BibleConfirmTarget>();

  const effectiveViewingPlanId = useMemo(
    () => resolveViewingBiblePlanId(plans, viewingPlanId, activePlanId),
    [activePlanId, plans, viewingPlanId],
  );

  const viewingPlan = useMemo(
    () => plans.find((plan) => plan.id === effectiveViewingPlanId) ?? null,
    [effectiveViewingPlanId, plans],
  );

  const todayIso = useMemo(() => {
    if (viewingPlan?.id === activePlanId && bibleSummary?.today) {
      return bibleSummary.today;
    }
    if (activity?.planId === viewingPlan?.id && activity?.today) {
      return activity.today;
    }
    return defaultTodayIso;
  }, [activePlanId, activity, bibleSummary?.today, defaultTodayIso, viewingPlan?.id]);

  const todayReadCount = useMemo(() => {
    if (viewingPlan?.id === activePlanId && bibleSummary?.today === todayIso) {
      return bibleSummary.recentDays?.[todayIso] ?? 0;
    }
    if (activity?.planId === viewingPlan?.id && activity?.today === todayIso) {
      return activity.days[todayIso] ?? 0;
    }
    return 0;
  }, [activePlanId, activity, bibleSummary, todayIso, viewingPlan?.id]);

  const guidance = useMemo(
    () =>
      viewingPlan ? buildBibleReadingGuidance(viewingPlan, todayIso, { todayReadCount }) : null,
    [todayIso, todayReadCount, viewingPlan],
  );

  const effectiveSelectedBookCode = selectedBookCode ?? guidance?.nextChapter?.bookCode ?? 'GEN';
  const effectiveHighlightChapter =
    highlightChapter ??
    (selectedBookCode === null ? (guidance?.nextChapter?.chapter ?? null) : null);

  useEffect(() => {
    const button = targetChapterRef.current;
    if (!button || focusedResumeRef.current) return;
    focusedResumeRef.current = true;
    if (resumeChapter !== null || highlightChapter !== null) {
      const grid = chapterGridRef.current;
      if (grid && grid.scrollHeight > grid.clientHeight) {
        const gridRect = grid.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const targetTop =
          grid.scrollTop +
          (buttonRect.top - gridRect.top) -
          grid.clientHeight / 2 +
          buttonRect.height / 2;
        grid.scrollTop = Math.max(0, targetTop);
      }
      button.focus({ preventScroll: true });
    }
  }, [effectiveSelectedBookCode, highlightChapter, resumeChapter, viewingPlan?.id]);

  const completedMap = useMemo(() => viewingPlan?.completedChapters ?? {}, [viewingPlan]);

  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const filteredBooks = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

  const divisionGroups = useMemo(() => groupBibleBooksByDivision(filteredBooks), [filteredBooks]);

  const selectedBook = useMemo(
    () => BIBLE_BOOKS.find((book) => book.code === effectiveSelectedBookCode) ?? BIBLE_BOOKS[0],
    [effectiveSelectedBookCode],
  );

  const activeScheduleDraft = useMemo(() => {
    if (!viewingPlan || !guidance) return null;
    if (scheduleDraft?.planId === viewingPlan.id) return scheduleDraft.schedule;
    return guidance.schedule;
  }, [guidance, scheduleDraft, viewingPlan]);

  const isScheduleDirty = useMemo(() => {
    if (!guidance || !activeScheduleDraft) return false;
    const base = guidance.schedule;
    if (
      activeScheduleDraft.startDate !== base.startDate ||
      activeScheduleDraft.chaptersPerDay !== base.chaptersPerDay ||
      activeScheduleDraft.frequency !== base.frequency ||
      activeScheduleDraft.catchUpPolicy !== base.catchUpPolicy
    ) {
      return true;
    }
    if (activeScheduleDraft.frequency === 'custom') {
      const a = [...(activeScheduleDraft.daysOfWeek ?? [1, 2, 3, 4, 5])].sort((x, y) => x - y);
      const b = [...(base.daysOfWeek ?? [1, 2, 3, 4, 5])].sort((x, y) => x - y);
      return a.length !== b.length || a.some((day, idx) => day !== b[idx]);
    }
    return false;
  }, [activeScheduleDraft, guidance]);

  const draftRemainingChapters = Math.max(0, TOTAL_BIBLE_CHAPTERS - summary.completedChapters);
  const draftProjectedEndDate = useMemo(() => {
    if (!activeScheduleDraft || draftRemainingChapters === 0) return null;
    const projectionStart =
      activeScheduleDraft.startDate > todayIso ? activeScheduleDraft.startDate : todayIso;
    return projectCompletionDate(projectionStart, draftRemainingChapters, activeScheduleDraft);
  }, [activeScheduleDraft, draftRemainingChapters, todayIso]);
  const draftEstimatedDays = activeScheduleDraft
    ? Math.ceil(draftRemainingChapters / Math.max(1, activeScheduleDraft.chaptersPerDay))
    : 0;

  const selectedIndex = useMemo(
    () => (selectedBook ? BIBLE_BOOKS.findIndex((b) => b.code === selectedBook.code) : -1),
    [selectedBook],
  );
  const previousBook = selectedIndex > 0 ? BIBLE_BOOKS[selectedIndex - 1] : undefined;
  const nextBook =
    selectedIndex >= 0 && selectedIndex < BIBLE_BOOKS.length - 1
      ? BIBLE_BOOKS[selectedIndex + 1]
      : undefined;

  const selectedBookReadList = useMemo(
    () => (selectedBook ? (completedMap[selectedBook.code] ?? []) : []),
    [completedMap, selectedBook],
  );
  const selectedBookRead = selectedBookReadList.length;
  const selectedBookPct = selectedBook
    ? Math.round((selectedBookRead / selectedBook.chapters) * 100)
    : 0;

  const todayChaptersForSelectedBook = useMemo(() => {
    const set = new Set<number>();
    if (!selectedBook || !guidance) return set;
    for (const group of guidance.todayGroups) {
      if (group.bookCode === selectedBook.code) {
        for (const ch of group.chapters) {
          set.add(ch);
        }
      }
    }
    return set;
  }, [guidance, selectedBook]);

  const nextUnreadChapter = useMemo(() => {
    if (!selectedBook) return null;
    const readSet = new Set(selectedBookReadList);
    for (let ch = 1; ch <= selectedBook.chapters; ch += 1) {
      if (!readSet.has(ch)) return ch;
    }
    return null;
  }, [selectedBook, selectedBookReadList]);

  const loadNotesForBook = useCallback(
    async (targetBookCode: string, chapterFilter: number) => {
      setNotesLoading(true);
      setNotesError(null);
      try {
        const res = await fetchBibleNotes({
          bookCode: targetBookCode,
          ...(chapterFilter > 0 ? { chapter: chapterFilter } : {}),
          limit: 20,
        });
        setNotes(res.items);
        setNotesNextCursor(res.nextCursor);
      } catch (err) {
        setNotesError(
          extractApiErrorMessage(err, 'Não foi possível carregar as notas deste livro.'),
        );
      } finally {
        setNotesLoading(false);
      }
    },
    [fetchBibleNotes],
  );

  const nextUnreadChapterRef = useRef<number | null>(nextUnreadChapter);
  nextUnreadChapterRef.current = nextUnreadChapter;
  const selectedBookCodeForNotes = selectedBook?.code ?? null;

  useEffect(() => {
    if (!selectedBookCodeForNotes) return;
    setNoteChapterFilter(0);
    setNoteChapterInput(nextUnreadChapterRef.current ?? 1);
    setNoteFormError(null);
    void loadNotesForBook(selectedBookCodeForNotes, 0);
  }, [loadNotesForBook, selectedBookCodeForNotes]);

  async function handleLoadMoreNotes() {
    if (!selectedBook || !notesNextCursor || notesLoadingMore) return;
    setNotesLoadingMore(true);
    setNotesError(null);
    try {
      const res = await fetchBibleNotes({
        bookCode: selectedBook.code,
        ...(noteChapterFilter > 0 ? { chapter: noteChapterFilter } : {}),
        limit: 20,
        cursor: notesNextCursor,
      });
      setNotes((prev) => {
        const seen = new Set(prev.map((item) => item.id));
        const merged = [...prev];
        for (const item of res.items) {
          if (!seen.has(item.id)) {
            seen.add(item.id);
            merged.push(item);
          }
        }
        return merged;
      });
      setNotesNextCursor(res.nextCursor);
    } catch (err) {
      setNotesError(extractApiErrorMessage(err, 'Não foi possível carregar mais anotações.'));
    } finally {
      setNotesLoadingMore(false);
    }
  }

  async function handleCreateNote(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedBook) return;
    setNoteFormError(null);

    const parsed = createBibleNoteSchema.safeParse({
      bookCode: selectedBook.code,
      chapter: Number(noteChapterInput),
      verse: noteVerseInput.trim() ? noteVerseInput.trim() : null,
      verseText: noteVerseTextInput.trim() ? noteVerseTextInput.trim() : null,
      note: noteTextInput,
    });
    if (!parsed.success) {
      setNoteFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos para a anotação.');
      return;
    }

    setNoteSaving(true);
    try {
      const created = await createBibleNote(parsed.data);
      if (created) {
        if (noteChapterFilter === 0 || noteChapterFilter === created.chapter) {
          setNotes((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
        } else {
          setNoteChapterFilter(0);
          await loadNotesForBook(selectedBook.code, 0);
        }
        setNoteVerseInput('');
        setNoteVerseTextInput('');
        setNoteTextInput('');
        setShowNoteForm(false);
        setFeedback({
          tone: 'success',
          message: `Anotação salva em ${formatNoteReference(selectedBook.namePt, created.chapter, created.verse ?? null)}.`,
        });
      }
    } catch (err) {
      setNoteFormError(extractApiErrorMessage(err, 'Não foi possível salvar a anotação.'));
    } finally {
      setNoteSaving(false);
    }
  }

  async function handleCreatePlan(input: CreateBiblePlanInput): Promise<boolean> {
    setPlanError(null);
    setPlanActionPending('create');
    try {
      const created = await createPlan(input);
      if (created) {
        setViewingPlanId(created.id);
        setSelectedBookCode(null);
        setHighlightChapter(null);
      }
      setFeedback({
        tone: 'success',
        message: `Plano "${input.name}" criado e definido como ativo.`,
      });
      return true;
    } catch (err) {
      setPlanError(extractApiErrorMessage(err, 'Não foi possível criar o plano de leitura.'));
      return false;
    } finally {
      setPlanActionPending((cur) => (cur === 'create' ? null : cur));
    }
  }

  async function handleActivateViewingPlan(plan: BiblePlan) {
    if (plan.status === 'archived') return;
    const key = `activate:${plan.id}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPlanActionPending(key);
    try {
      await setActivePlan(plan.id);
      setFeedback({
        tone: 'success',
        message: `Plano "${plan.name}" agora é o plano ativo no painel e nos seus dispositivos.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível definir o plano ativo.'),
      });
    } finally {
      actionLockRef.current.release(key);
      setPlanActionPending((cur) => (cur === key ? null : cur));
    }
  }

  async function handleRestoreViewingPlan(plan: BiblePlan) {
    const key = `restore:${plan.id}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPlanActionPending(key);
    const willBePromoted = activePlanId === null;
    try {
      await unarchivePlan(plan.id);
      setFeedback({
        tone: 'success',
        message: willBePromoted
          ? `Plano "${plan.name}" restaurado e definido como plano ativo.`
          : `Plano "${plan.name}" restaurado. O plano ativo atual foi mantido.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível restaurar o plano.'),
      });
    } finally {
      actionLockRef.current.release(key);
      setPlanActionPending((cur) => (cur === key ? null : cur));
    }
  }

  const confirmCopy = useMemo(() => {
    const target = confirmDialog.target;
    if (!target) return null;
    if (target.kind === 'delete-plan') {
      const planSummary = calculateBibleProgress(target.plan.completedChapters);
      const fallback = target.isActive
        ? selectFallbackActiveBiblePlan(plans, target.plan.id)
        : null;
      return buildDeleteBiblePlanCopy({
        name: target.plan.name,
        completedCount: target.plan.completedCount,
        completedBooks: planSummary.completedBooks,
        isActive: target.isActive,
        remainingActiveFallbackName: fallback?.name ?? null,
      });
    }
    if (target.kind === 'archive-plan') {
      const fallback = target.isActive
        ? selectFallbackActiveBiblePlan(plans, target.plan.id)
        : null;
      return buildArchiveBiblePlanCopy({
        name: target.plan.name,
        completedCount: target.plan.completedCount,
        isActive: target.isActive,
        remainingActiveFallbackName: fallback?.name ?? null,
      });
    }
    if (target.kind === 'delete-note') {
      return {
        title: `Excluir anotação de ${target.referenceLabel}?`,
        targetName: target.referenceLabel,
        description: 'A anotação e o versículo em destaque serão removidos permanentemente.',
        details: [
          target.note.verseText ? `Versículo: “${target.note.verseText}”` : 'Sem versículo citado.',
        ],
        confirmLabel: 'Excluir anotação',
        pendingLabel: 'Excluindo...',
        cancelLabel: 'Cancelar',
        tone: 'destructive' as const,
      };
    }
    return buildClearBibleBookCopy({
      bookName: target.bookName,
      readCount: target.chapters.length,
      totalChapters: target.totalChapters,
      planName: target.planName,
    });
  }, [confirmDialog.target, plans]);

  async function runSingleChapterToggle(chapter: number, completed: boolean) {
    if (!selectedBook || !viewingPlan) return;
    try {
      const outcome = await toggleChapters(selectedBook.code, [chapter], completed, viewingPlan.id);
      if (outcome.status === 'queued') {
        setFeedback({
          tone: 'warning',
          message: `Capítulo ${chapter} de ${selectedBook.namePt} salvo na fila pendente para envio ao reconectar.`,
        });
      }
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível atualizar o capítulo selecionado.'),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => runSingleChapterToggle(chapter, completed) }
          : {}),
      });
    }
  }

  function handleChapterGridKeyDown(
    event: React.KeyboardEvent<HTMLButtonElement>,
    chapter: number,
    totalChapters: number,
  ) {
    const gridEl = chapterGridRef.current;
    let columns = 5;
    if (gridEl && typeof window !== 'undefined') {
      const cols = window.getComputedStyle(gridEl).gridTemplateColumns.split(' ').filter(Boolean);
      if (cols.length > 0) columns = cols.length;
    }

    let nextChapter: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
        nextChapter = Math.min(totalChapters, chapter + 1);
        break;
      case 'ArrowLeft':
        nextChapter = Math.max(1, chapter - 1);
        break;
      case 'ArrowDown':
        nextChapter = Math.min(totalChapters, chapter + columns);
        break;
      case 'ArrowUp':
        nextChapter = Math.max(1, chapter - columns);
        break;
      case 'Home':
        nextChapter = 1;
        break;
      case 'End':
        nextChapter = totalChapters;
        break;
      default:
        return;
    }

    if (nextChapter !== null && nextChapter !== chapter) {
      event.preventDefault();
      const targetBtn = chapterRefs.current.get(nextChapter);
      targetBtn?.focus();
    }
  }

  function jumpToChapter(targetBookCode: string, targetChapter: number) {
    setFilter('ALL');
    setSearch('');
    setSelectedBookCode(targetBookCode);
    setHighlightChapter(targetChapter);
    focusedResumeRef.current = false;
  }

  async function handleSaveSchedule(
    nextSchedule: BiblePlanSchedule,
    successMessage: string,
    closeOnSuccess = false,
  ) {
    if (!viewingPlan) return;
    const lockKey = `schedule:${viewingPlan.id}`;
    if (!actionLockRef.current.acquire(lockKey)) return;
    setPlanActionPending(lockKey);
    try {
      const updated = await updatePlanSchedule(viewingPlan.id, nextSchedule);
      if (updated?.schedule) {
        setScheduleDraft({ planId: viewingPlan.id, schedule: updated.schedule });
      }
      if (closeOnSuccess) {
        setShowCalendarPanel(false);
      }
      setFeedback({ tone: 'success', message: successMessage });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível salvar o calendário do plano.'),
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setPlanActionPending((cur) => (cur === lockKey ? null : cur));
    }
  }

  async function handleCompleteTodayReading() {
    if (!viewingPlan || !guidance || guidance.todayGroups.length === 0) return;
    const items = guidance.todayGroups.map((group) => ({
      bookCode: group.bookCode,
      chapters: [...group.chapters],
    }));
    const lockKey = `batch-today:${viewingPlan.id}`;
    if (!actionLockRef.current.acquire(lockKey)) return;
    setBatchPending(true);
    const label = guidance.todaySummaryLabel ?? `${guidance.todayTargetCount} capítulos`;
    try {
      const outcome = await toggleChaptersBatch(items, true, viewingPlan.id);
      setSelectedBookCode(null);
      setHighlightChapter(null);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Leitura concluída (${label}) salva na fila pendente.`
            : `Leitura concluída: ${label}.`,
        undo: {
          kind: 'batch',
          planId: viewingPlan.id,
          items,
          completed: false,
          count: guidance.todayTargetCount,
        },
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível registrar a leitura de hoje.'),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => handleCompleteTodayReading() }
          : {}),
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function handleMarkNextBatchInBook() {
    if (!selectedBook || !viewingPlan) return;
    const unread = computeUnreadChapters(selectedBook.chapters, selectedBookReadList);
    const pace = Math.min(3, unread.length);
    const slice = unread.slice(0, pace);
    if (slice.length === 0) return;

    const lockKey = `batch-book-next:${viewingPlan.id}:${selectedBook.code}`;
    if (!actionLockRef.current.acquire(lockKey)) return;
    setBatchPending(true);
    try {
      const outcome = await toggleChapters(selectedBook.code, slice, true, viewingPlan.id);
      const rangeLabel =
        slice.length === 1 ? `cap. ${slice[0]}` : `cap. ${slice[0]}–${slice[slice.length - 1]}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${selectedBook.namePt} (${rangeLabel}) salvo na fila pendente.`
            : `${selectedBook.namePt} (${rangeLabel}) marcado como lido.`,
        undo: {
          kind: 'single',
          planId: viewingPlan.id,
          bookCode: selectedBook.code,
          chapters: slice,
          completed: false,
        },
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível marcar os próximos capítulos.'),
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function handleMarkWholeBook() {
    if (!selectedBook || !viewingPlan) return;
    const unreadChapters = computeUnreadChapters(selectedBook.chapters, selectedBookReadList);
    if (unreadChapters.length === 0) return;

    const lockKey = `batch:${viewingPlan.id}:${selectedBook.code}`;
    if (!actionLockRef.current.acquire(lockKey)) return;

    setBatchPending(true);
    try {
      const outcome = await toggleWholeBook(selectedBook.code, true, viewingPlan.id);
      const countLabel = `${unreadChapters.length} ${unreadChapters.length === 1 ? 'capítulo marcado' : 'capítulos marcados'} em ${selectedBook.namePt}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${countLabel} (salvo na fila pendente).`
            : `${countLabel}.`,
        undo: {
          kind: 'single',
          planId: viewingPlan.id,
          bookCode: selectedBook.code,
          chapters: unreadChapters,
          completed: false,
        },
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível marcar ${selectedBook.namePt}.`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => handleMarkWholeBook() }
          : {}),
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function executeClearBook(
    targetPlanId: string,
    targetBookCode: string,
    bookName: string,
    chapters: number[],
  ) {
    if (chapters.length === 0) return;
    const lockKey = `batch:${targetPlanId}:${targetBookCode}`;
    if (!actionLockRef.current.acquire(lockKey)) return;

    setBatchPending(true);
    try {
      const outcome = await toggleChapters(targetBookCode, chapters, false, targetPlanId);
      const countLabel = `${chapters.length} ${chapters.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${bookName}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${countLabel} (salvo na fila pendente).`
            : `${countLabel}.`,
        undo: {
          kind: 'single',
          planId: targetPlanId,
          bookCode: targetBookCode,
          chapters,
          completed: true,
        },
      });
    } finally {
      actionLockRef.current.release(lockKey);
      setBatchPending(false);
    }
  }

  async function handleClearBookClick(triggerEl: HTMLButtonElement) {
    if (!selectedBook || !viewingPlan || selectedBookReadList.length === 0 || batchPending) return;
    const chaptersToClear = [...selectedBookReadList];

    if (shouldConfirmClearBibleBook(chaptersToClear.length)) {
      confirmDialog.open(
        {
          kind: 'clear-book',
          bookCode: selectedBook.code,
          bookName: selectedBook.namePt,
          chapters: chaptersToClear,
          totalChapters: selectedBook.chapters,
          planName: viewingPlan.name,
        },
        triggerEl,
      );
      return;
    }

    try {
      await executeClearBook(
        viewingPlan.id,
        selectedBook.code,
        selectedBook.namePt,
        chaptersToClear,
      );
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(
          err,
          `Não foi possível limpar o progresso de ${selectedBook.namePt}.`,
        ),
      });
    }
  }

  async function handleConfirmDialog() {
    await confirmDialog.confirm(
      async (target) => {
        if (target.kind === 'delete-plan') {
          await deletePlan(target.plan.id);
          setFeedback({
            tone: 'success',
            message: `Plano "${target.plan.name}" e seu histórico foram excluídos permanentemente.`,
          });
          return;
        }
        if (target.kind === 'archive-plan') {
          await archivePlan(target.plan.id);
          setFeedback({
            tone: 'info',
            message: `Plano "${target.plan.name}" arquivado. Seu progresso e histórico foram preservados.`,
          });
          return;
        }
        if (target.kind === 'delete-note') {
          await deleteBibleNote(target.note.id);
          setNotes((prev) => prev.filter((item) => item.id !== target.note.id));
          setFeedback({
            tone: 'info',
            message: `Anotação de ${target.referenceLabel} removida.`,
          });
          return;
        }
        if (!viewingPlan) return;
        await executeClearBook(viewingPlan.id, target.bookCode, target.bookName, target.chapters);
      },
      confirmDialog.target?.kind === 'delete-plan'
        ? 'Não foi possível excluir o plano de leitura.'
        : confirmDialog.target?.kind === 'archive-plan'
          ? 'Não foi possível arquivar o plano de leitura.'
          : confirmDialog.target?.kind === 'delete-note'
            ? 'Não foi possível excluir a anotação.'
            : 'Não foi possível limpar os capítulos selecionados.',
    );
  }

  async function handleUndoFeedback() {
    const undo = feedback?.undo;
    if (!undo || !viewingPlan || undo.planId !== viewingPlan.id) return;
    if (!actionLockRef.current.acquire('undo-bible')) return;

    setUndoPending(true);
    try {
      if (undo.kind === 'batch') {
        await toggleChaptersBatch(undo.items, undo.completed, undo.planId);
        setFeedback({
          tone: 'info',
          message: `Leitura em lote (${undo.count} ${undo.count === 1 ? 'capítulo' : 'capítulos'}) desfeita.`,
        });
      } else {
        await toggleChapters(undo.bookCode, undo.chapters, undo.completed, undo.planId);
        setFeedback({
          tone: 'info',
          message: undo.completed
            ? `${undo.chapters.length} ${undo.chapters.length === 1 ? 'capítulo restaurado' : 'capítulos restaurados'}.`
            : 'Marcação em lote desfeita.',
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível desfazer a última alteração.'),
      });
    } finally {
      actionLockRef.current.release('undo-bible');
      setUndoPending(false);
    }
  }

  const unreadInSelectedBookCount = selectedBook ? selectedBook.chapters - selectedBookRead : 0;
  const quickBatchCount = Math.min(3, unreadInSelectedBookCount);

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Bíblia"
        description={`${BIBLE_TRANSLATION.name} (${BIBLE_TRANSLATION.code})`}
        className="border-0 pb-0"
        actions={
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {plans.length > 0 && viewingPlan ? (
              <div className="min-w-0 flex-1 sm:min-w-[220px] sm:max-w-[300px]">
                <Select
                  value={viewingPlan.id}
                  onValueChange={(nextPlanId) => {
                    setViewingPlanId(nextPlanId);
                    setSelectedBookCode(null);
                    setHighlightChapter(null);
                    focusedResumeRef.current = false;
                    setFeedback((current) => (current?.undo ? null : current));
                  }}
                >
                  <SelectTrigger
                    id="bible-plan-select"
                    aria-label="Selecionar plano de leitura"
                    className="h-9 bg-card"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="end">
                    {plans.map((plan) => {
                      const suffix =
                        plan.id === activePlanId
                          ? 'Ativo'
                          : plan.status === 'archived'
                            ? 'Arquivado'
                            : plan.status === 'completed'
                              ? 'Concluído'
                              : 'Secundário';
                      return (
                        <SelectItem key={plan.id} value={plan.id}>
                          <span>{plan.name}</span>{' '}
                          <span className="font-metric text-xs text-muted-foreground">
                            ({plan.completedCount}/{TOTAL_BIBLE_CHAPTERS} · {suffix})
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <Button size="sm" onClick={() => setShowPlanForm(true)} className="shrink-0">
              <Plus aria-hidden="true" className="h-4 w-4" />
              Novo ciclo
            </Button>
          </div>
        }
      />

      {planId && queries.plans.status === 'ready' && !plans.some((plan) => plan.id === planId) ? (
        <Alert tone="info">O plano indicado neste link não está disponível.</Alert>
      ) : null}

      {queries.plans.status === 'error' && plans.length > 0 ? (
        <Alert tone="error">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>
              {queries.plans.error ?? 'Não foi possível sincronizar os planos bíblicos com a API.'}
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full shrink-0 bg-card sm:w-auto"
              onClick={() => void retryPlans()}
            >
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {chapterSyncError && viewingPlan && chapterSyncError.planId === viewingPlan.id ? (
        <ActionFeedbackBanner
          tone="error"
          message={chapterSyncError.message}
          actionPending={retryPending}
          onAction={
            chapterSyncError.recoverable
              ? async () => {
                  setRetryPending(true);
                  try {
                    await retryChapterSync();
                  } finally {
                    setRetryPending(false);
                  }
                }
              : undefined
          }
          onDismiss={dismissChapterSyncError}
        />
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
          undoPending={undoPending}
          onUndo={
            feedback.undo && viewingPlan && feedback.undo.planId === viewingPlan.id
              ? handleUndoFeedback
              : undefined
          }
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {plans.length === 0 && queries.plans.status === 'loading' ? (
        <div aria-busy="true">
          <p role="status" aria-live="polite" className="sr-only">
            Carregando planos bíblicos…
          </p>
          <BibleSplitSkeleton />
        </div>
      ) : plans.length === 0 && queries.plans.status === 'error' ? (
        <EmptyState
          icon={BookOpen}
          title="Não foi possível carregar os planos bíblicos"
          description={queries.plans.error ?? 'Tente novamente para sincronizar seus planos.'}
          action={
            <Button type="button" size="sm" variant="outline" onClick={() => void retryPlans()}>
              Tentar novamente
            </Button>
          }
        />
      ) : plans.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="Nenhum plano de leitura bíblica"
          description="Crie um ciclo sequencial, cronológico ou livre para acompanhar os 1.189 capítulos."
          action={
            <Button size="sm" onClick={() => setShowPlanForm(true)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Criar primeiro ciclo
            </Button>
          }
        />
      ) : (
        <>
          {viewingPlan ? (
            <Card aria-label="Progresso do ciclo e leitura de hoje" className="p-5 sm:p-6">
              <div className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                      <h2 className="font-metric text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                        {summary.completedChapters.toLocaleString('pt-BR')} de{' '}
                        {TOTAL_BIBLE_CHAPTERS.toLocaleString('pt-BR')} capítulos lidos
                      </h2>
                      <span
                        className={cn(
                          'font-metric text-sm font-semibold',
                          summary.percentage > 0 ? 'text-success' : 'text-muted-foreground',
                        )}
                      >
                        {summary.percentage}%
                      </span>
                    </div>
                    <p className="font-metric text-xs text-muted-foreground">
                      {viewingPlan.name} · {BIBLE_PLAN_TYPE_LABELS[viewingPlan.planType]} · AT{' '}
                      {summary.oldTestament.completed}/{summary.oldTestament.total} · NT{' '}
                      {summary.newTestament.completed}/{summary.newTestament.total} ·{' '}
                      {summary.completedBooks}/{TOTAL_BIBLE_BOOKS} livros
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        viewingPlan.id === activePlanId
                          ? 'success'
                          : viewingPlan.status === 'archived'
                            ? 'muted'
                            : 'secondary'
                      }
                    >
                      {viewingPlan.id === activePlanId
                        ? 'Plano ativo'
                        : viewingPlan.status === 'archived'
                          ? 'Arquivado'
                          : viewingPlan.status === 'completed'
                            ? 'Concluído'
                            : 'Secundário'}
                    </Badge>
                    {guidance ? (
                      <Badge
                        variant={GUIDANCE_STATUS_BADGE[guidance.status]?.variant ?? 'secondary'}
                      >
                        {GUIDANCE_STATUS_BADGE[guidance.status]?.label ?? guidance.status}
                      </Badge>
                    ) : null}
                    <ItemSyncBadge state={getItemSyncState('bible_plan', viewingPlan.id)} />
                  </div>
                </div>

                <Progress
                  value={summary.percentage}
                  tone="success"
                  size="sm"
                  label={`Progresso geral de ${viewingPlan.name}`}
                  valueText={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos (${summary.percentage}%)`}
                />

                {guidance ? (
                  <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        Leitura de hoje
                        {viewingPlan.planType !== 'free' || viewingPlan.schedule
                          ? ` · ${guidance.schedule.chaptersPerDay} cap./dia (${BIBLE_FREQUENCY_LABELS[guidance.schedule.frequency]})`
                          : ''}
                      </p>
                      <p className="text-sm font-semibold text-foreground">
                        {guidance.status === 'completed'
                          ? 'Ciclo concluído'
                          : guidance.status === 'paused'
                            ? 'Leitura pausada'
                            : guidance.todaySummaryLabel
                              ? guidance.todaySummaryLabel
                              : guidance.nextChapter
                                ? `${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}`
                                : 'Leitura em dia'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {guidance.status === 'completed'
                          ? 'Todos os 1.189 capítulos foram concluídos neste ciclo.'
                          : guidance.status === 'paused'
                            ? `Pausado em ${formatShortCivilDatePt(guidance.schedule.pausedAt ?? todayIso)}${guidance.behindChapters > 0 ? ` · ${guidance.behindChapters} cap. pendentes` : ''}.`
                            : guidance.status === 'scheduled'
                              ? `Início programado para ${formatShortCivilDatePt(guidance.schedule.startDate)}.`
                              : guidance.status === 'behind'
                                ? `${guidance.behindChapters} ${guidance.behindChapters === 1 ? 'capítulo em atraso' : 'capítulos em atraso'}${guidance.estimatedEndDate ? ` · Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                                : guidance.status === 'done_today' || guidance.status === 'ahead'
                                  ? `Meta do dia concluída${guidance.aheadChapters > 0 ? ` (${guidance.aheadChapters} cap. adiantados)` : ''}${guidance.estimatedEndDate ? ` · Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                                  : guidance.nextChapter && guidance.estimatedEndDate
                                    ? `Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}.`
                                    : null}
                      </p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {guidance.status === 'paused' ? (
                        <Button
                          size="sm"
                          disabled={planActionPending === `schedule:${viewingPlan.id}`}
                          onClick={() =>
                            void handleSaveSchedule(
                              shiftScheduleForResume(guidance.schedule, todayIso),
                              'Plano retomado e calendário ajustado para hoje.',
                            )
                          }
                        >
                          <Play aria-hidden="true" className="h-3.5 w-3.5" />
                          Retomar
                        </Button>
                      ) : guidance.todayGroups.length > 0 && guidance.status !== 'completed' ? (
                        <Button
                          size="sm"
                          disabled={batchPending}
                          onClick={() => void handleCompleteTodayReading()}
                        >
                          <Check aria-hidden="true" className="h-3.5 w-3.5" />
                          {batchPending ? 'Salvando...' : 'Concluir hoje'}
                        </Button>
                      ) : null}

                      {guidance.nextChapter ? (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            jumpToChapter(
                              guidance.nextChapter!.bookCode,
                              guidance.nextChapter!.chapter,
                            )
                          }
                        >
                          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                          Abrir {guidance.nextChapter.book.abbrPt} {guidance.nextChapter.chapter}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setShowCalendarPanel(true)}
                  >
                    <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
                    Ritmo e calendário
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setShowMonthlyHistory(true);
                      void ensureActivityLoaded(viewingPlan.id);
                    }}
                  >
                    <BarChart3 aria-hidden="true" className="h-3.5 w-3.5" />
                    Histórico mensal
                  </Button>

                  <Popover open={showCycleOptions} onOpenChange={setShowCycleOptions}>
                    <PopoverTrigger asChild>
                      <Button type="button" size="sm" variant="ghost">
                        <MoreHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                        Opções do ciclo
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-56 p-1.5 sm:p-1.5">
                      <div className="flex flex-col gap-0.5">
                        {viewingPlan.id !== activePlanId && viewingPlan.status !== 'archived' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start text-foreground"
                            disabled={planActionPending === `activate:${viewingPlan.id}`}
                            onClick={() => {
                              setShowCycleOptions(false);
                              void handleActivateViewingPlan(viewingPlan);
                            }}
                          >
                            <Star aria-hidden="true" className="h-4 w-4" />
                            <span>
                              {planActionPending === `activate:${viewingPlan.id}`
                                ? 'Ativando...'
                                : 'Definir como ativo'}
                            </span>
                          </Button>
                        ) : null}

                        {viewingPlan.status === 'archived' ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start text-foreground"
                            disabled={planActionPending === `restore:${viewingPlan.id}`}
                            onClick={() => {
                              setShowCycleOptions(false);
                              void handleRestoreViewingPlan(viewingPlan);
                            }}
                          >
                            <ArchiveRestore aria-hidden="true" className="h-4 w-4" />
                            <span>
                              {planActionPending === `restore:${viewingPlan.id}`
                                ? 'Restaurando...'
                                : 'Restaurar ciclo'}
                            </span>
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start text-foreground"
                            disabled={confirmDialog.pending}
                            onClick={(event) => {
                              setShowCycleOptions(false);
                              confirmDialog.open(
                                {
                                  kind: 'archive-plan',
                                  plan: viewingPlan,
                                  isActive: viewingPlan.id === activePlanId,
                                },
                                event.currentTarget,
                              );
                            }}
                          >
                            <Archive aria-hidden="true" className="h-4 w-4" />
                            <span>Arquivar ciclo</span>
                          </Button>
                        )}

                        <Button
                          size="sm"
                          variant="ghost"
                          className="w-full justify-start text-destructive hover:bg-destructive-subtle hover:text-destructive-foreground"
                          disabled={confirmDialog.pending}
                          onClick={(event) => {
                            setShowCycleOptions(false);
                            confirmDialog.open(
                              {
                                kind: 'delete-plan',
                                plan: viewingPlan,
                                isActive: viewingPlan.id === activePlanId,
                              },
                              event.currentTarget,
                            );
                          }}
                        >
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                          <span>Excluir ciclo</span>
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            </Card>
          ) : null}

          {viewingPlan && guidance && activeScheduleDraft ? (
            <Dialog
              open={showCalendarPanel}
              onOpenChange={(open) => {
                if (planActionPending !== `schedule:${viewingPlan.id}`) {
                  setShowCalendarPanel(open);
                }
              }}
            >
              <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
                <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
                    >
                      <Calendar className="h-4 w-4" />
                    </span>
                    <DialogTitle>Calendário e ritmo do ciclo</DialogTitle>
                    {isScheduleDirty ? (
                      <Badge variant="warning">Alterações não salvas</Badge>
                    ) : null}
                  </div>
                  <DialogDescription>
                    Ajuste capítulos por dia, frequência semanal ou realinhe o cronograma sem perder
                    o que já foi lido.
                  </DialogDescription>
                </DialogHeader>

                <div className="scrollbar-thin flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
                  {guidance.upcomingDays.length > 0 ? (
                    <div className="space-y-2.5">
                      <p className="text-xs font-semibold text-foreground">
                        Próximos dias de leitura
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {guidance.upcomingDays.map((day) => {
                          const firstGroup = day.groups[0];
                          const firstChapter = firstGroup?.chapters[0];
                          return (
                            <Button
                              variant="ghost"
                              size="bare"
                              key={day.date}
                              type="button"
                              onClick={() => {
                                if (firstGroup && firstChapter) {
                                  setShowCalendarPanel(false);
                                  jumpToChapter(firstGroup.bookCode, firstChapter);
                                }
                              }}
                              className="group flex flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-subtle/40 px-3 py-2.5 text-left transition-colors hover:border-primary/40 hover:bg-secondary/50"
                            >
                              <span className="flex w-full items-center justify-between gap-1 font-metric text-[11px] font-semibold tabular-nums text-muted-foreground">
                                <span>
                                  {day.date === todayIso
                                    ? `Hoje (${formatShortCivilDatePt(day.date)})`
                                    : formatShortCivilDatePt(day.date)}
                                </span>
                                <ChevronRight
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100"
                                />
                              </span>
                              <span className="line-clamp-1 text-xs font-medium text-foreground">
                                {day.summaryLabel}
                              </span>
                              <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                                {day.chapterCount}{' '}
                                {day.chapterCount === 1 ? 'capítulo' : 'capítulos'}
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-4 rounded-xl border border-border/80 bg-surface-subtle/30 p-4">
                    <BibleScheduleFields
                      idPrefix="sched"
                      columns={2}
                      value={activeScheduleDraft}
                      disabled={planActionPending === `schedule:${viewingPlan.id}`}
                      onChange={(next) =>
                        setScheduleDraft({
                          planId: viewingPlan.id,
                          schedule: {
                            ...activeScheduleDraft,
                            ...next,
                          },
                        })
                      }
                    />

                    {draftRemainingChapters > 0 ? (
                      <p className="font-metric text-xs tabular-nums text-muted-foreground">
                        Previsão restante:{' '}
                        <strong className="text-foreground">
                          {draftEstimatedDays} {draftEstimatedDays === 1 ? 'dia' : 'dias'}
                        </strong>{' '}
                        de leitura ({draftRemainingChapters}{' '}
                        {draftRemainingChapters === 1 ? 'capítulo' : 'capítulos'})
                        {draftProjectedEndDate
                          ? ` · término em ${formatCivilDateNumericPt(draftProjectedEndDate)}`
                          : ''}
                      </p>
                    ) : null}
                  </div>
                </div>

                <DialogFooter className="shrink-0 flex-col gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {activeScheduleDraft.pausedAt ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() =>
                          void handleSaveSchedule(
                            shiftScheduleForResume(activeScheduleDraft, todayIso),
                            'Calendário retomado e ajustado para hoje.',
                            true,
                          )
                        }
                      >
                        <Play aria-hidden="true" className="h-3.5 w-3.5" />
                        Retomar
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() =>
                          void handleSaveSchedule(
                            { ...activeScheduleDraft, pausedAt: todayIso },
                            'Calendário pausado. Seu progresso foi preservado.',
                            true,
                          )
                        }
                      >
                        <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                        Pausar plano
                      </Button>
                    )}

                    {guidance.behindChapters > 0 ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() =>
                          void handleSaveSchedule(
                            realignScheduleToToday(
                              activeScheduleDraft,
                              viewingPlan.completedCount,
                              todayIso,
                            ),
                            'Início realinhado para zerar atrasos mantendo os capítulos já lidos.',
                            true,
                          )
                        }
                      >
                        <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                        Zerar atraso
                      </Button>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {isScheduleDirty ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() => setScheduleDraft(null)}
                      >
                        Descartar
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() => setShowCalendarPanel(false)}
                      >
                        Fechar
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={planActionPending === `schedule:${viewingPlan.id}`}
                      onClick={() =>
                        void handleSaveSchedule(
                          activeScheduleDraft,
                          'Calendário e ritmo do plano salvos.',
                          true,
                        )
                      }
                    >
                      {planActionPending === `schedule:${viewingPlan.id}` ? (
                        <>
                          <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                          <span>Salvando...</span>
                        </>
                      ) : (
                        'Salvar calendário'
                      )}
                    </Button>
                  </div>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : null}

          <section
            aria-label="Navegador de livros e capítulos da Bíblia"
            className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:items-stretch"
          >
            <div className="lg:relative lg:col-span-4 lg:min-h-[680px]">
              <Card className="flex flex-col overflow-hidden lg:absolute lg:inset-0">
                {selectedBook ? (
                  <div className="lg:hidden">
                    <Button
                      type="button"
                      variant="ghost"
                      size="bare"
                      aria-expanded={mobileBookListOpen}
                      aria-controls="bible-book-browser-panel"
                      onClick={() => setMobileBookListOpen((open) => !open)}
                      className={cn(
                        'flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-subtle',
                        mobileBookListOpen && 'border-b border-border',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="font-metric inline-flex h-8 w-10 shrink-0 items-center justify-center rounded-md bg-surface-subtle text-xs font-medium text-muted-foreground">
                          {selectedBook.abbrPt}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-foreground">
                            {selectedBook.namePt}
                          </p>
                          <p className="font-metric truncate text-xs text-muted-foreground">
                            {selectedBook.division} · {selectedBookRead}/{selectedBook.chapters}{' '}
                            cap.
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground">
                        <span>{mobileBookListOpen ? 'Fechar' : 'Trocar livro'}</span>
                        {mobileBookListOpen ? (
                          <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </Button>
                  </div>
                ) : null}

                <div
                  id="bible-book-browser-panel"
                  className={cn(
                    'flex flex-col lg:flex lg:min-h-0 lg:flex-1',
                    mobileBookListOpen ? 'flex' : 'hidden',
                  )}
                >
                  <div className="space-y-2.5 border-b border-border p-3.5">
                    <ToggleGroup
                      type="single"
                      aria-label="Filtrar livros por testamento"
                      value={filter}
                      onValueChange={(value) => {
                        if (value) setFilter(value as TestamentFilter);
                      }}
                      className="grid w-full grid-cols-3 gap-1 rounded-lg bg-surface-subtle p-1"
                    >
                      {(
                        [
                          { key: 'ALL', label: 'Todos (66)' },
                          { key: 'OT', label: 'AT (39)' },
                          { key: 'NT', label: 'NT (27)' },
                        ] as const
                      ).map((tab) => (
                        <ToggleGroupItem
                          key={tab.key}
                          value={tab.key}
                          className="font-metric h-9 w-full rounded-md px-2 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:bg-card data-[state=on]:font-semibold data-[state=on]:text-foreground data-[state=on]:ring-0 lg:h-8"
                        >
                          {tab.label}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>

                    <div className="relative">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        id="bible-book-search"
                        type="text"
                        aria-label="Buscar livro, sigla ou divisão da Bíblia"
                        placeholder="Buscar livro (ex: Sl, Salmos)..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className={cn(
                          'h-10 bg-card pl-9 text-base sm:text-sm lg:h-9',
                          search ? 'pr-9' : '',
                        )}
                      />
                      {search ? (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label="Limpar busca de livros"
                          className="absolute right-0.5 top-1/2 h-8 w-8 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          onClick={() => setSearch('')}
                        >
                          <X aria-hidden="true" className="h-3.5 w-3.5" />
                        </Button>
                      ) : null}
                    </div>

                    {search.trim() || filter !== 'ALL' ? (
                      <p className="font-metric text-xs text-muted-foreground">
                        {filteredBooks.length} de {TOTAL_BIBLE_BOOKS} livros
                      </p>
                    ) : null}
                  </div>

                  {divisionGroups.length === 0 ? (
                    <div className="space-y-2 p-6 text-center">
                      <p className="text-sm font-medium text-foreground">Nenhum livro encontrado</p>
                      <p className="text-xs text-muted-foreground">
                        Tente outro nome, sigla ou visualize todos os livros.
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSearch('');
                          setFilter('ALL');
                        }}
                      >
                        Limpar filtros
                      </Button>
                    </div>
                  ) : (
                    <div className="scrollbar-thin max-h-[55vh] flex-1 overflow-y-auto overscroll-contain lg:max-h-none">
                      <div>
                        {divisionGroups.map((group) => (
                          <div key={`${group.testament}-${group.division}`}>
                            <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-surface-subtle px-3.5 py-2">
                              <span className="text-xs font-medium text-muted-foreground">
                                {group.division}
                              </span>
                              <span className="font-metric text-xs text-muted-foreground">
                                {group.books.length}
                              </span>
                            </div>

                            <div className="space-y-0.5 p-2">
                              {group.books.map((book) => {
                                const readCount = (completedMap[book.code] ?? []).length;
                                const isSelected = selectedBook?.code === book.code;
                                const isDone = readCount === book.chapters;

                                return (
                                  <Button
                                    variant="ghost"
                                    size="bare"
                                    key={book.code}
                                    type="button"
                                    aria-pressed={isSelected}
                                    onClick={() => {
                                      setSelectedBookCode(book.code);
                                      setHighlightChapter(null);
                                      setMobileBookListOpen(false);
                                    }}
                                    className={cn(
                                      'flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors lg:min-h-9 lg:py-1.5',
                                      isSelected
                                        ? 'bg-secondary font-medium text-foreground'
                                        : 'font-normal text-foreground hover:bg-surface-subtle',
                                    )}
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <span className="font-metric w-8 shrink-0 text-[11px] text-muted-foreground">
                                        {book.abbrPt}
                                      </span>
                                      <span className="truncate text-sm">{book.namePt}</span>
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="font-metric text-xs text-muted-foreground">
                                        {readCount}/{book.chapters}
                                      </span>
                                      {isDone ? (
                                        <Check
                                          aria-label="Livro concluído"
                                          className="h-3.5 w-3.5 text-success"
                                        />
                                      ) : null}
                                    </div>
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            </div>

            {selectedBook ? (
              <Card className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-8 lg:min-h-[680px]">
                <div className="space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                          {selectedBook.namePt}
                        </h2>
                        <Badge variant="muted">{selectedBook.abbrPt}</Badge>
                        {selectedBookRead === selectedBook.chapters ? (
                          <Badge variant="success">Concluído</Badge>
                        ) : null}
                      </div>
                      <p className="font-metric text-xs text-muted-foreground">
                        {selectedBook.division} · {selectedBookRead} de {selectedBook.chapters}{' '}
                        capítulos ({selectedBookPct}%)
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {quickBatchCount > 0 ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={batchPending}
                          onClick={() => void handleMarkNextBatchInBook()}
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
                        disabled={batchPending || selectedBookRead === selectedBook.chapters}
                        onClick={() => void handleMarkWholeBook()}
                      >
                        <CheckCheck aria-hidden="true" className="h-3.5 w-3.5" />
                        Livro inteiro
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={batchPending || selectedBookRead === 0}
                        onClick={(event) => void handleClearBookClick(event.currentTarget)}
                      >
                        <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                        Limpar
                      </Button>
                    </div>
                  </div>

                  <Progress
                    value={selectedBookPct}
                    label={`Progresso em ${selectedBook.namePt}`}
                    valueText={`${selectedBookRead} de ${selectedBook.chapters} capítulos (${selectedBookPct}%)`}
                    size="sm"
                    tone="success"
                  />

                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-metric text-xs text-muted-foreground">
                        Capítulos 1 – {selectedBook.chapters}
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
                      aria-label={`Grade de capítulos de ${selectedBook.namePt}`}
                      className="scrollbar-thin grid grid-cols-5 gap-2 p-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[380px] lg:overflow-y-auto"
                    >
                      {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                        (chapter) => {
                          const isRead = selectedBookReadList.includes(chapter);
                          const isTodaySuggested = todayChaptersForSelectedBook.has(chapter);
                          const isResumeChapter =
                            selectedBook.code === effectiveSelectedBookCode &&
                            chapter === effectiveHighlightChapter &&
                            (highlightChapter !== null || !planId || viewingPlan?.id === planId);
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
                              aria-label={`${getChapterButtonLabel(selectedBook.namePt, chapter)}, ${statusHint}`}
                              disabled={batchPending}
                              onKeyDown={(event) =>
                                handleChapterGridKeyDown(event, chapter, selectedBook.chapters)
                              }
                              onClick={() => void runSingleChapterToggle(chapter, !isRead)}
                              className={cn(
                                'font-metric relative flex h-11 items-center justify-center rounded-lg text-sm transition-colors active:scale-95',
                                isResumeChapter &&
                                  'ring-2 ring-ring ring-offset-2 ring-offset-background',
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
                        },
                      )}
                    </div>
                  </div>

                  {/* Notas e Versículos em Destaque — barra compacta abrindo modais sem empurrar o layout */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
                    <div className="flex items-center gap-2">
                      <NotebookPen aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                      <h3 className="text-sm font-semibold text-foreground">
                        Anotações de {selectedBook.namePt}
                      </h3>
                      <span className="font-metric rounded-full bg-surface-subtle px-2 py-0.5 text-xs text-muted-foreground tabular-nums">
                        {notes.length}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setNoteFormError(null);
                          setNoteChapterInput(
                            noteChapterFilter > 0 ? noteChapterFilter : (nextUnreadChapter ?? 1),
                          );
                          setShowNoteForm(true);
                        }}
                      >
                        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                        Nova anotação
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowNotesSection(true)}
                      >
                        Ver anotações
                      </Button>
                    </div>
                  </div>

                  {/* Modal: Lista de anotações do livro */}
                  <Dialog open={showNotesSection} onOpenChange={setShowNotesSection}>
                    <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
                      <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
                          >
                            <NotebookPen className="h-4 w-4" />
                          </span>
                          <DialogTitle>Anotações de {selectedBook.namePt}</DialogTitle>
                          <Badge variant="secondary" className="font-metric tabular-nums">
                            {notes.length}
                          </Badge>
                        </div>
                        <DialogDescription>
                          Consulte, filtre por capítulo ou adicione novas reflexões e versículos em
                          destaque.
                        </DialogDescription>
                      </DialogHeader>

                      <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Select
                            value={String(noteChapterFilter)}
                            onValueChange={(value) => {
                              const nextCh = Number(value) || 0;
                              setNoteChapterFilter(nextCh);
                              void loadNotesForBook(selectedBook.code, nextCh);
                            }}
                          >
                            <SelectTrigger
                              id="bible-notes-chapter-filter"
                              aria-label="Filtrar anotações por capítulo"
                              className="h-9 w-full bg-card text-xs sm:w-auto sm:min-w-[180px]"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent align="start">
                              <SelectItem value="0">Todos os capítulos</SelectItem>
                              {Array.from({ length: selectedBook.chapters }, (_, i) => i + 1).map(
                                (ch) => (
                                  <SelectItem key={ch} value={String(ch)}>
                                    Capítulo {ch}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                        </div>

                        {notesLoading ? (
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-busy="true">
                            <Skeleton className="h-24 w-full rounded-xl" />
                            <Skeleton className="h-24 w-full rounded-xl" />
                          </div>
                        ) : notesError ? (
                          <Alert tone="error">
                            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                              <span>{notesError}</span>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="w-full shrink-0 sm:w-auto"
                                onClick={() =>
                                  void loadNotesForBook(selectedBook.code, noteChapterFilter)
                                }
                              >
                                Tentar novamente
                              </Button>
                            </div>
                          </Alert>
                        ) : notes.length === 0 ? (
                          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-10 text-center">
                            <p className="text-xs text-muted-foreground">
                              Nenhuma anotação salva para {selectedBook.namePt}
                              {noteChapterFilter > 0 ? ` (capítulo ${noteChapterFilter})` : ''}.
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setNoteFormError(null);
                                setNoteChapterInput(
                                  noteChapterFilter > 0
                                    ? noteChapterFilter
                                    : (nextUnreadChapter ?? 1),
                                );
                                setShowNoteForm(true);
                              }}
                            >
                              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                              Adicionar primeira anotação
                            </Button>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              {notes.map((item) => {
                                const refLabel = formatNoteReference(
                                  selectedBook.namePt,
                                  item.chapter,
                                  item.verse ?? null,
                                );
                                return (
                                  <article
                                    key={item.id}
                                    className="flex flex-col justify-between gap-2.5 rounded-xl border border-border/70 bg-surface-subtle/50 p-4"
                                  >
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="font-metric text-xs font-semibold text-foreground">
                                          {refLabel}
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-metric text-xs text-muted-foreground">
                                            {formatNoteDatePt(item.createdAt)}
                                          </span>
                                          <Button
                                            type="button"
                                            size="icon"
                                            variant="ghost"
                                            aria-label={`Excluir anotação de ${refLabel}`}
                                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                                            onClick={(event) =>
                                              confirmDialog.open(
                                                {
                                                  kind: 'delete-note',
                                                  note: item,
                                                  referenceLabel: refLabel,
                                                },
                                                event.currentTarget,
                                              )
                                            }
                                          >
                                            <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                                          </Button>
                                        </div>
                                      </div>

                                      {item.verseText ? (
                                        <blockquote className="border-l-2 border-border bg-surface-subtle px-3 py-1.5 text-xs italic leading-relaxed text-foreground">
                                          “{item.verseText}”
                                        </blockquote>
                                      ) : null}

                                      <p className="whitespace-pre-line text-sm leading-relaxed text-foreground">
                                        {item.note}
                                      </p>
                                    </div>
                                  </article>
                                );
                              })}
                            </div>

                            {notesNextCursor ? (
                              <div className="flex justify-center">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={notesLoadingMore}
                                  onClick={() => void handleLoadMoreNotes()}
                                >
                                  {notesLoadingMore ? (
                                    <>
                                      <Loader2
                                        aria-hidden="true"
                                        className="h-3.5 w-3.5 animate-spin"
                                      />
                                      <span>Carregando...</span>
                                    </>
                                  ) : (
                                    'Carregar mais anotações'
                                  )}
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>

                      <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowNotesSection(false)}
                        >
                          Fechar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setNoteFormError(null);
                            setNoteChapterInput(
                              noteChapterFilter > 0 ? noteChapterFilter : (nextUnreadChapter ?? 1),
                            );
                            setShowNoteForm(true);
                          }}
                        >
                          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                          Nova anotação
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>

                  {/* Modal: Criar nova anotação de estudo */}
                  <Dialog
                    open={showNoteForm}
                    onOpenChange={(open) => {
                      if (!noteSaving) {
                        setShowNoteForm(open);
                        if (!open) setNoteFormError(null);
                      }
                    }}
                  >
                    <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
                      <DialogHeader className="shrink-0 border-b border-border/70 px-5 pb-4 pt-5 pr-12 sm:px-6 sm:pt-6">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
                          >
                            <NotebookPen className="h-4 w-4" />
                          </span>
                          <DialogTitle>Nova anotação</DialogTitle>
                        </div>
                        <DialogDescription>
                          Registre uma reflexão, contexto histórico ou versículo em destaque em{' '}
                          {selectedBook.namePt}.
                        </DialogDescription>
                      </DialogHeader>

                      <form
                        id="bible-note-form"
                        onSubmit={handleCreateNote}
                        className="scrollbar-thin flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4 sm:px-6 sm:py-5"
                      >
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field>
                            <Label htmlFor="bible-note-chapter">Capítulo</Label>
                            <Select
                              value={String(noteChapterInput)}
                              disabled={noteSaving}
                              onValueChange={(value) => setNoteChapterInput(Number(value) || 1)}
                            >
                              <SelectTrigger id="bible-note-chapter" className="bg-background">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {Array.from({ length: selectedBook.chapters }, (_, i) => i + 1).map(
                                  (ch) => (
                                    <SelectItem key={ch} value={String(ch)}>
                                      {selectedBook.namePt} {ch}
                                    </SelectItem>
                                  ),
                                )}
                              </SelectContent>
                            </Select>
                          </Field>

                          <Field>
                            <Label htmlFor="bible-note-verse">Versículo (opcional)</Label>
                            <Input
                              id="bible-note-verse"
                              maxLength={24}
                              disabled={noteSaving}
                              placeholder="Ex: 1 ou 1-3"
                              value={noteVerseInput}
                              onChange={(event) => setNoteVerseInput(event.target.value)}
                            />
                          </Field>
                        </div>

                        <Field>
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="bible-note-verse-text">
                              Versículo em destaque (opcional)
                            </Label>
                            <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                              {noteVerseTextInput.length}/600
                            </span>
                          </div>
                          <Textarea
                            id="bible-note-verse-text"
                            rows={2}
                            maxLength={600}
                            disabled={noteSaving}
                            placeholder="Trecho ou versículo para destacar..."
                            value={noteVerseTextInput}
                            onChange={(event) => setNoteVerseTextInput(event.target.value)}
                          />
                        </Field>

                        <Field>
                          <div className="flex items-center justify-between gap-2">
                            <Label htmlFor="bible-note-body">Anotação de estudo</Label>
                            <span className="font-metric text-[11px] tabular-nums text-muted-foreground">
                              {noteTextInput.length}/1000
                            </span>
                          </div>
                          <Textarea
                            id="bible-note-body"
                            rows={4}
                            maxLength={1000}
                            disabled={noteSaving}
                            placeholder="Reflexão, contexto histórico ou aplicação prática..."
                            value={noteTextInput}
                            onChange={(event) => setNoteTextInput(event.target.value)}
                          />
                        </Field>

                        {noteFormError ? <Alert tone="error">{noteFormError}</Alert> : null}
                      </form>

                      <DialogFooter className="shrink-0 flex-row items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={noteSaving}
                          onClick={() => setShowNoteForm(false)}
                        >
                          Cancelar
                        </Button>
                        <Button
                          type="submit"
                          form="bible-note-form"
                          size="sm"
                          disabled={noteSaving}
                        >
                          {noteSaving ? (
                            <>
                              <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                              <span>Salvando...</span>
                            </>
                          ) : (
                            'Salvar anotação'
                          )}
                        </Button>
                      </DialogFooter>
                    </DialogContent>
                  </Dialog>
                </div>

                <div className="mt-6 flex items-center justify-between gap-3 border-t border-border/80 pt-4">
                  {previousBook ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedBookCode(previousBook.code);
                        setHighlightChapter(null);
                      }}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      <span className="truncate">{previousBook.namePt}</span>
                    </Button>
                  ) : (
                    <span />
                  )}

                  <span className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">
                    Livro {selectedBook.order} de {TOTAL_BIBLE_BOOKS} ({BIBLE_TRANSLATION.code})
                  </span>

                  {nextBook ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedBookCode(nextBook.code);
                        setHighlightChapter(null);
                      }}
                    >
                      <span className="truncate">{nextBook.namePt}</span>
                      <ChevronRight className="h-4 w-4" />
                    </Button>
                  ) : (
                    <span />
                  )}
                </div>
              </Card>
            ) : null}
          </section>

          {viewingPlan ? (
            <Dialog open={showMonthlyHistory} onOpenChange={setShowMonthlyHistory}>
              <DialogContent className="sm:max-w-lg">
                <DialogHeader>
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground"
                    >
                      <BarChart3 className="h-4 w-4" />
                    </span>
                    <DialogTitle>Histórico mensal de leitura</DialogTitle>
                  </div>
                  <DialogDescription>
                    {activity?.month
                      ? `${viewingPlan.name} · ${formatMonthLabelPt(activity.month)}`
                      : `Acompanhe o volume diário lido em ${viewingPlan.name}.`}
                  </DialogDescription>
                </DialogHeader>

                {queries.activity.status === 'loading' ? (
                  <div className="space-y-3" aria-busy="true">
                    <div className="grid grid-cols-3 gap-2">
                      <Skeleton className="h-16 rounded-xl" />
                      <Skeleton className="h-16 rounded-xl" />
                      <Skeleton className="h-16 rounded-xl" />
                    </div>
                    <Skeleton className="h-28 w-full rounded-xl" />
                  </div>
                ) : queries.activity.status === 'error' ? (
                  <Alert tone="error">
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                      <span>
                        {queries.activity.error ?? 'Não foi possível carregar o histórico mensal.'}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="w-full shrink-0 bg-card sm:w-auto"
                        onClick={() => void ensureActivityLoaded(viewingPlan.id)}
                      >
                        Tentar novamente
                      </Button>
                    </div>
                  </Alert>
                ) : activity && Object.keys(activity.days).length > 0 ? (
                  (() => {
                    const sortedDays = Object.entries(activity.days).sort(([a], [b]) =>
                      b.localeCompare(a),
                    );
                    const maxChapters = Math.max(...sortedDays.map(([, count]) => count), 1);
                    return (
                      <div className="space-y-4">
                        <div className="grid grid-cols-3 divide-x divide-border/80 rounded-xl border border-border/80 bg-surface-subtle/50">
                          <div className="px-3 py-2.5 text-center">
                            <p className="text-[11px] font-medium text-muted-foreground">No mês</p>
                            <p className="font-metric mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                              {activity.totalChaptersInMonth}
                            </p>
                            <p className="text-[10px] text-muted-foreground">capítulos</p>
                          </div>
                          <div className="px-3 py-2.5 text-center">
                            <p className="text-[11px] font-medium text-muted-foreground">
                              Sequência
                            </p>
                            <p className="font-metric mt-0.5 text-lg font-semibold text-success tabular-nums">
                              {activity.currentStreakDays}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {activity.currentStreakDays === 1 ? 'dia' : 'dias'}
                            </p>
                          </div>
                          <div className="px-3 py-2.5 text-center">
                            <p className="text-[11px] font-medium text-muted-foreground">Recorde</p>
                            <p className="font-metric mt-0.5 text-lg font-semibold text-foreground tabular-nums">
                              {activity.longestStreakDays}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {activity.longestStreakDays === 1 ? 'dia' : 'dias'}
                            </p>
                          </div>
                        </div>

                        <div className="scrollbar-thin max-h-64 space-y-2 overflow-y-auto overscroll-contain pr-1">
                          {sortedDays.map(([day, count]) => {
                            const widthPct = Math.max(8, Math.round((count / maxChapters) * 100));
                            return (
                              <div key={day} className="flex items-center gap-3 text-xs">
                                <span className="font-metric w-12 shrink-0 text-muted-foreground tabular-nums">
                                  {formatShortCivilDatePt(day)}
                                </span>
                                <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-subtle">
                                  <div
                                    className="h-full rounded-full bg-success/80 transition-all"
                                    style={{ width: `${widthPct}%` }}
                                  />
                                </div>
                                <span className="font-metric w-16 shrink-0 text-right font-medium text-foreground tabular-nums">
                                  {count} {count === 1 ? 'cap.' : 'caps.'}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <p className="rounded-xl border border-dashed border-border bg-surface-subtle/30 px-4 py-8 text-center text-xs text-muted-foreground">
                    Nenhuma leitura registrada neste mês para o plano selecionado.
                  </p>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowMonthlyHistory(false)}
                  >
                    Fechar
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : null}
        </>
      )}

      <CreatePlanDialog
        open={showPlanForm}
        defaultStartDate={defaultTodayIso}
        pending={planActionPending === 'create'}
        serverError={planError}
        onOpenChange={setShowPlanForm}
        onClearServerError={() => setPlanError(null)}
        onCreatePlan={handleCreatePlan}
      />

      <ConfirmDialog
        open={confirmDialog.isOpen}
        copy={confirmCopy}
        pending={confirmDialog.pending}
        error={confirmDialog.error}
        returnFocusTo={confirmDialog.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => confirmDialog.cancel('button')}
        onConfirm={handleConfirmDialog}
      />
    </div>
  );
}
