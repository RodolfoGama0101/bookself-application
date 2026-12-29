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
  type CreateBiblePlanInput,
  extractApiErrorMessage,
  formatShortCivilDatePt,
  groupBibleBooksByDivision,
  projectCompletionDate,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
  shiftScheduleForResume,
  shouldConfirmClearBibleBook,
  SyncMutationError,
  toCivilDateIso,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Check,
  MoreHorizontal,
  Play,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BibleBookList, type BibleTestamentFilter } from '@/components/bible/bible-book-list';
import { BibleChapterGrid } from '@/components/bible/bible-chapter-grid';

const BibleMonthlyHistoryDialog = dynamic(
  () =>
    import('@/components/bible/bible-history-card').then((mod) => mod.BibleMonthlyHistoryDialog),
  { ssr: false },
);

const BibleNotesPanel = dynamic(
  () => import('@/components/bible/bible-notes-panel').then((mod) => mod.BibleNotesPanel),
  { ssr: false },
);

const BibleScheduleDialog = dynamic(
  () => import('@/components/bible/bible-schedule-dialog').then((mod) => mod.BibleScheduleDialog),
  { ssr: false },
);

const CreatePlanDialog = dynamic(
  () => import('@/components/bible/create-plan-dialog').then((mod) => mod.CreatePlanDialog),
  { ssr: false },
);

function formatBibleNoteReference(bookName: string, chapter: number, verse: string | null): string {
  return verse ? `${bookName} ${chapter}:${verse}` : `${bookName} ${chapter}`;
}
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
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
import { type BibleNote, type BiblePlan, useBookself } from '@/lib/bookself-provider';
import { createPendingKeyLock } from '@/lib/confirm-action';
import { cn } from '@/lib/utils';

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

export function BiblePageClient() {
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
    <BibleReader bookCode={book?.code ?? null} chapter={target} planId={planId} create={create} />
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
  const [showNoteForm, setShowNoteForm] = useState(false);
  const [mobileBookListOpen, setMobileBookListOpen] = useState(false);

  const [filter, setFilter] = useState<BibleTestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState<string | null>(bookCode);
  const [highlightChapter, setHighlightChapter] = useState<number | null>(resumeChapter);
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(planId);
  const [showPlanForm, setShowPlanForm] = useState(create);
  const defaultTodayIso = useMemo(
    () => bibleSummary?.today || toCivilDateIso(),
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

  const [notes, setNotes] = useState<BibleNote[]>([]);
  const [notesNextCursor, setNotesNextCursor] = useState<string | null>(null);
  const [notesLoading, setNotesLoading] = useState(false);
  const [notesLoadingMore, setNotesLoadingMore] = useState(false);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [noteChapterFilter, setNoteChapterFilter] = useState<number>(0);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const targetChapterRef = useRef<HTMLButtonElement | null>(null);
  const chapterGridRef = useRef<HTMLDivElement | null>(null);
  const chapterRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const focusedResumeRef = useRef(false);
  const actionLockRef = useRef(createPendingKeyLock());
  const confirmDialog = useConfirmDialog<BibleConfirmTarget>();

  useEffect(() => {
    setSelectedBookCode(bookCode);
    setHighlightChapter(resumeChapter);
    focusedResumeRef.current = false;
  }, [bookCode, resumeChapter]);

  useEffect(() => {
    setViewingPlanId(planId);
  }, [planId]);

  useEffect(() => {
    if (create) setShowPlanForm(true);
  }, [create]);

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

  const selectedBookCodeForNotes = selectedBook?.code ?? null;
  useEffect(() => {
    if (!selectedBookCodeForNotes) return;
    setNoteChapterFilter(0);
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
      chapterRefs.current.get(nextChapter)?.focus();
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
            <Button
              asChild
              size="icon"
              variant="outline"
              className="h-9 w-9 shrink-0"
              aria-label="Programar alertas da Bíblia"
            >
              <Link
                href="/account?tab=lembretes"
                aria-label="Programar alertas da Bíblia"
                title="Alertas de leitura"
              >
                <Bell aria-hidden="true" className="h-4 w-4" />
              </Link>
            </Button>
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

          {viewingPlan && guidance && activeScheduleDraft && showCalendarPanel ? (
            <BibleScheduleDialog
              open={showCalendarPanel}
              onOpenChange={setShowCalendarPanel}
              planCompletedCount={viewingPlan.completedCount}
              guidance={guidance}
              draft={activeScheduleDraft}
              isDirty={isScheduleDirty}
              todayIso={todayIso}
              remainingChapters={draftRemainingChapters}
              estimatedDays={draftEstimatedDays}
              projectedEndDate={draftProjectedEndDate}
              pending={planActionPending === `schedule:${viewingPlan.id}`}
              onChangeDraft={(next) => setScheduleDraft({ planId: viewingPlan.id, schedule: next })}
              onDiscard={() => setScheduleDraft(null)}
              onSave={(nextSchedule, message, close) =>
                void handleSaveSchedule(nextSchedule, message, close)
              }
              onJumpToChapter={jumpToChapter}
            />
          ) : null}

          <section
            aria-label="Navegador de livros e capítulos da Bíblia"
            className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12 lg:items-stretch"
          >
            <BibleBookList
              selectedBook={selectedBook}
              selectedBookRead={selectedBookRead}
              mobileOpen={mobileBookListOpen}
              onToggleMobileOpen={() => setMobileBookListOpen((open) => !open)}
              filter={filter}
              onFilterChange={setFilter}
              search={search}
              onSearchChange={setSearch}
              filteredBooksCount={filteredBooks.length}
              divisionGroups={divisionGroups}
              completedMap={completedMap}
              onSelectBook={(code) => {
                setSelectedBookCode(code);
                setHighlightChapter(null);
                setMobileBookListOpen(false);
              }}
            />

            {selectedBook ? (
              <BibleChapterGrid
                book={selectedBook}
                readList={selectedBookReadList}
                readPct={selectedBookPct}
                quickBatchCount={quickBatchCount}
                nextUnreadChapter={nextUnreadChapter}
                batchPending={batchPending}
                todayChapters={todayChaptersForSelectedBook}
                effectiveSelectedBookCode={effectiveSelectedBookCode}
                effectiveHighlightChapter={effectiveHighlightChapter}
                shouldHighlightResume={
                  highlightChapter !== null || !planId || viewingPlan?.id === planId
                }
                previousBook={previousBook}
                nextBook={nextBook}
                chapterGridRef={chapterGridRef}
                chapterRefs={chapterRefs}
                targetChapterRef={targetChapterRef}
                onChapterKeyDown={handleChapterGridKeyDown}
                onToggleChapter={(chapter, completed) =>
                  void runSingleChapterToggle(chapter, completed)
                }
                onMarkNextBatch={() => void handleMarkNextBatchInBook()}
                onMarkWholeBook={() => void handleMarkWholeBook()}
                onClearBook={(trigger) => void handleClearBookClick(trigger)}
                onNavigateBook={(code) => {
                  setSelectedBookCode(code);
                  setHighlightChapter(null);
                }}
                notesSlot={
                  <BibleNotesPanel
                    book={selectedBook}
                    notes={notes}
                    notesNextCursor={notesNextCursor}
                    notesLoading={notesLoading}
                    notesLoadingMore={notesLoadingMore}
                    notesError={notesError}
                    chapterFilter={noteChapterFilter}
                    defaultChapter={nextUnreadChapter ?? 1}
                    showListDialog={showNotesSection}
                    onShowListDialogChange={setShowNotesSection}
                    showCreateDialog={showNoteForm}
                    onShowCreateDialogChange={setShowNoteForm}
                    onChangeChapterFilter={(nextCh) => {
                      setNoteChapterFilter(nextCh);
                      void loadNotesForBook(selectedBook.code, nextCh);
                    }}
                    onRetryNotes={() => void loadNotesForBook(selectedBook.code, noteChapterFilter)}
                    onLoadMore={() => void handleLoadMoreNotes()}
                    onCreateNote={createBibleNote}
                    onNoteCreated={(created) => {
                      if (noteChapterFilter === 0 || noteChapterFilter === created.chapter) {
                        setNotes((prev) => [
                          created,
                          ...prev.filter((item) => item.id !== created.id),
                        ]);
                      } else {
                        setNoteChapterFilter(0);
                        void loadNotesForBook(selectedBook.code, 0);
                      }
                      setFeedback({
                        tone: 'success',
                        message: `Anotação salva em ${formatBibleNoteReference(selectedBook.namePt, created.chapter, created.verse ?? null)}.`,
                      });
                    }}
                    onRequestDeleteNote={(note, referenceLabel, trigger) =>
                      confirmDialog.open({ kind: 'delete-note', note, referenceLabel }, trigger)
                    }
                  />
                }
              />
            ) : null}
          </section>

          {viewingPlan && showMonthlyHistory ? (
            <BibleMonthlyHistoryDialog
              open={showMonthlyHistory}
              onOpenChange={setShowMonthlyHistory}
              planName={viewingPlan.name}
              activity={activity}
              status={queries.activity.status}
              error={queries.activity.error}
              onRetry={() => void ensureActivityLoaded(viewingPlan.id)}
            />
          ) : null}
        </>
      )}

      {showPlanForm ? (
        <CreatePlanDialog
          open={showPlanForm}
          defaultStartDate={defaultTodayIso}
          pending={planActionPending === 'create'}
          serverError={planError}
          onOpenChange={setShowPlanForm}
          onClearServerError={() => setPlanError(null)}
          onCreatePlan={handleCreatePlan}
        />
      ) : null}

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
