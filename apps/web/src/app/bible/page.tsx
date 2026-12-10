'use client';

import {
  BIBLE_BOOKS,
  BIBLE_CATCH_UP_LABELS,
  BIBLE_FREQUENCY_LABELS,
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  BIBLE_WEEKDAY_OPTIONS,
  type BibleCatchUpPolicy,
  type BiblePlanSchedule,
  type BibleReadingFrequency,
  buildArchiveBiblePlanCopy,
  buildBibleReadingGuidance,
  buildClearBibleBookCopy,
  buildDeleteBiblePlanCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  createBiblePlanSchema,
  extractApiErrorMessage,
  formatShortCivilDatePt,
  getChapterButtonLabel,
  groupBibleBooksByDivision,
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
  BookOpen,
  Calendar,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { Field } from '@/components/ui/field';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { type BiblePlan, useBookself } from '@/lib/bookself-provider';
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
    };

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

export default function BiblePage() {
  return (
    <Suspense fallback={<p role="status">Carregando leitura bíblica…</p>}>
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
    syncMode,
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
  } = useBookself();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);
  const [showCalendarPanel, setShowCalendarPanel] = useState(false);

  const [filter, setFilter] = useState<TestamentFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectedBookCode, setSelectedBookCode] = useState<string | null>(bookCode);
  const [highlightChapter, setHighlightChapter] = useState<number | null>(resumeChapter);
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(planId);
  const [showPlanForm, setShowPlanForm] = useState(create);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<'free' | 'sequential' | 'chronological'>(
    'sequential',
  );
  const defaultTodayIso = useMemo(
    () => bibleSummary?.today || new Date().toISOString().slice(0, 10),
    [bibleSummary?.today],
  );
  const [newStartDate, setNewStartDate] = useState(defaultTodayIso);
  const [newChaptersPerDay, setNewChaptersPerDay] = useState(3);
  const [newFrequency, setNewFrequency] = useState<BibleReadingFrequency>('daily');
  const [newCatchUpPolicy, setNewCatchUpPolicy] = useState<BibleCatchUpPolicy>('recalculate');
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
  const [pendingChapter, setPendingChapter] = useState<number | null>(null);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const targetChapterRef = useRef<HTMLButtonElement | null>(null);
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
      button.scrollIntoView({ block: 'center' });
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

  const selectedIndex = useMemo(
    () => (selectedBook ? BIBLE_BOOKS.findIndex((b) => b.code === selectedBook.code) : -1),
    [selectedBook],
  );
  const previousBook = selectedIndex > 0 ? BIBLE_BOOKS[selectedIndex - 1] : undefined;
  const nextBook =
    selectedIndex >= 0 && selectedIndex < BIBLE_BOOKS.length - 1
      ? BIBLE_BOOKS[selectedIndex + 1]
      : undefined;

  async function handleCreatePlan(event: React.FormEvent) {
    event.preventDefault();
    setPlanError(null);

    const parsed = createBiblePlanSchema.safeParse({
      name: newPlanName,
      planType: newPlanType,
      ...(newPlanType !== 'free'
        ? {
            schedule: {
              startDate: newStartDate,
              chaptersPerDay: Number(newChaptersPerDay),
              frequency: newFrequency,
              ...(newFrequency === 'custom' ? { daysOfWeek: [1, 2, 3, 4, 5] } : {}),
              catchUpPolicy: newCatchUpPolicy,
              pausedAt: null,
            },
          }
        : {}),
    });
    if (!parsed.success) {
      setPlanError(parsed.error.issues[0]?.message ?? 'Dados inválidos para o plano');
      return;
    }

    setPlanActionPending('create');
    try {
      const created = await createPlan(parsed.data);
      if (created) {
        setViewingPlanId(created.id);
        setSelectedBookCode(null);
        setHighlightChapter(null);
      }
      setNewPlanName('');
      setShowPlanForm(false);
      setFeedback({
        tone: 'success',
        message: `Plano "${parsed.data.name}" criado e definido como ativo.`,
      });
    } catch (err) {
      setPlanError(extractApiErrorMessage(err, 'Não foi possível criar o plano de leitura.'));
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

  const selectedBookReadList = useMemo(
    () => (selectedBook ? (completedMap[selectedBook.code] ?? []) : []),
    [completedMap, selectedBook],
  );
  const selectedBookRead = selectedBookReadList.length;
  const selectedBookPct = selectedBook
    ? Math.round((selectedBookRead / selectedBook.chapters) * 100)
    : 0;

  const nextUnreadChapter = useMemo(() => {
    if (!selectedBook) return null;
    const readSet = new Set(selectedBookReadList);
    for (let ch = 1; ch <= selectedBook.chapters; ch += 1) {
      if (!readSet.has(ch)) return ch;
    }
    return null;
  }, [selectedBook, selectedBookReadList]);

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
    return buildClearBibleBookCopy({
      bookName: target.bookName,
      readCount: target.chapters.length,
      totalChapters: target.totalChapters,
      planName: target.planName,
    });
  }, [confirmDialog.target, plans]);

  async function runSingleChapterToggle(chapter: number, completed: boolean) {
    if (!selectedBook || !viewingPlan) return;
    const key = `chapter:${viewingPlan.id}:${selectedBook.code}:${chapter}`;
    if (!actionLockRef.current.acquire(key)) return;
    setPendingChapter(chapter);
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
    } finally {
      actionLockRef.current.release(key);
      setPendingChapter((current) => (current === chapter ? null : current));
    }
  }

  function jumpToChapter(targetBookCode: string, targetChapter: number) {
    setFilter('ALL');
    setSearch('');
    setSelectedBookCode(targetBookCode);
    setHighlightChapter(targetChapter);
    focusedResumeRef.current = false;
  }

  async function handleSaveSchedule(nextSchedule: BiblePlanSchedule, successMessage: string) {
    if (!viewingPlan) return;
    const lockKey = `schedule:${viewingPlan.id}`;
    if (!actionLockRef.current.acquire(lockKey)) return;
    setPlanActionPending(lockKey);
    try {
      const updated = await updatePlanSchedule(viewingPlan.id, nextSchedule);
      if (updated?.schedule) {
        setScheduleDraft({ planId: viewingPlan.id, schedule: updated.schedule });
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
    planId: string,
    bookCode: string,
    bookName: string,
    chapters: number[],
  ) {
    if (chapters.length === 0) return;
    const lockKey = `batch:${planId}:${bookCode}`;
    if (!actionLockRef.current.acquire(lockKey)) return;

    setBatchPending(true);
    try {
      const outcome = await toggleChapters(bookCode, chapters, false, planId);
      const countLabel = `${chapters.length} ${chapters.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${bookName}`;
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${countLabel} (salvo na fila pendente).`
            : `${countLabel}.`,
        undo: {
          kind: 'single',
          planId,
          bookCode,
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
        if (!viewingPlan) return;
        await executeClearBook(viewingPlan.id, target.bookCode, target.bookName, target.chapters);
      },
      confirmDialog.target?.kind === 'delete-plan'
        ? 'Não foi possível excluir o plano de leitura.'
        : confirmDialog.target?.kind === 'archive-plan'
          ? 'Não foi possível arquivar o plano de leitura.'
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

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Leitura da Bíblia"
        description={`${BIBLE_TRANSLATION.name} (${BIBLE_TRANSLATION.code}) — ${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos, ${summary.completedBooks} de ${TOTAL_BIBLE_BOOKS} livros concluídos.`}
        badge={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="font-semibold text-foreground">
              {BIBLE_TRANSLATION.code}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {summary.percentage}% completo
            </Badge>
          </div>
        }
        actions={
          <Button
            size="sm"
            variant={showPlanForm ? 'outline' : 'default'}
            onClick={() => setShowPlanForm((prev) => !prev)}
          >
            <Plus className="h-4 w-4" />
            {showPlanForm ? 'Fechar' : 'Novo plano'}
          </Button>
        }
      />

      {planId &&
      (syncMode === 'demo' || queries.plans.status === 'ready') &&
      !plans.some((plan) => plan.id === planId) ? (
        <Alert tone="info">O plano indicado neste link não está disponível.</Alert>
      ) : null}

      {showPlanForm ? (
        <Card>
          <CardHeader>
            <CardTitle className="font-serif">
              Criar plano de leitura ({BIBLE_TRANSLATION.code})
            </CardTitle>
            <CardDescription>
              Inicie um novo ciclo sequencial, cronológico ou livre mantendo seu histórico separado.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreatePlan} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-[1fr_200px_auto]">
                <Field>
                  <Label htmlFor="plan-name">Nome do plano</Label>
                  <Input
                    id="plan-name"
                    placeholder="Ex: Leitura ARC 2026"
                    value={newPlanName}
                    onChange={(e) => setNewPlanName(e.target.value)}
                  />
                </Field>
                <Field>
                  <Label htmlFor="plan-type">Estilo</Label>
                  <NativeSelect
                    id="plan-type"
                    value={newPlanType}
                    onChange={(e) =>
                      setNewPlanType(e.target.value as 'free' | 'sequential' | 'chronological')
                    }
                  >
                    <NativeSelectOption value="sequential">Sequencial</NativeSelectOption>
                    <NativeSelectOption value="chronological">Cronológico</NativeSelectOption>
                    <NativeSelectOption value="free">Livre</NativeSelectOption>
                  </NativeSelect>
                </Field>
                <div className="flex items-end gap-2">
                  <Button type="submit" disabled={planActionPending === 'create'}>
                    {planActionPending === 'create' ? 'Criando...' : 'Criar plano'}
                  </Button>
                </div>
              </div>

              {newPlanType !== 'free' ? (
                <div className="grid gap-3 rounded-xl border border-border/70 bg-surface-subtle/40 p-3 sm:grid-cols-4">
                  <Field>
                    <Label htmlFor="new-plan-start">Data de início</Label>
                    <Input
                      id="new-plan-start"
                      type="date"
                      value={newStartDate}
                      onChange={(e) => setNewStartDate(e.target.value)}
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="new-plan-pace">Capítulos/dia</Label>
                    <Input
                      id="new-plan-pace"
                      type="number"
                      min={1}
                      max={30}
                      value={newChaptersPerDay}
                      onChange={(e) =>
                        setNewChaptersPerDay(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                      }
                    />
                  </Field>
                  <Field>
                    <Label htmlFor="new-plan-freq">Frequência</Label>
                    <NativeSelect
                      id="new-plan-freq"
                      value={newFrequency}
                      onChange={(e) => setNewFrequency(e.target.value as BibleReadingFrequency)}
                    >
                      <NativeSelectOption value="daily">Todos os dias</NativeSelectOption>
                      <NativeSelectOption value="weekdays">Segunda a sexta</NativeSelectOption>
                      <NativeSelectOption value="weekends">Fins de semana</NativeSelectOption>
                      <NativeSelectOption value="custom">
                        Dias específicos (seg–sex)
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field>
                    <Label htmlFor="new-plan-catchup">Em caso de atraso</Label>
                    <NativeSelect
                      id="new-plan-catchup"
                      value={newCatchUpPolicy}
                      onChange={(e) => setNewCatchUpPolicy(e.target.value as BibleCatchUpPolicy)}
                    >
                      <NativeSelectOption value="recalculate">Recalcular ritmo</NativeSelectOption>
                      <NativeSelectOption value="keep_schedule">
                        Acumular para manter prazo
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                </div>
              ) : null}
            </form>
            {planError ? (
              <Alert tone="error" className="mt-4">
                {planError}
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {queries.plans.status === 'error' ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>
            {queries.plans.error ?? 'Não foi possível sincronizar os planos bíblicos com a API.'}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={() => void retryPlans()}>
            Tentar novamente
          </Button>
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
          undoPending={undoPending}
          onUndo={
            feedback.undo && viewingPlan && feedback.undo.planId === viewingPlan.id
              ? handleUndoFeedback
              : undefined
          }
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {plans.length === 0 && syncMode === 'remote' && queries.plans.status === 'loading' ? (
        <Card className="space-y-4 p-6" aria-busy="true" aria-label="Carregando planos bíblicos">
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-40 rounded-xl" />
            <Skeleton className="h-9 w-36 rounded-xl" />
          </div>
          <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
            <Skeleton className="h-80 w-full rounded-2xl" />
            <Skeleton className="h-80 w-full rounded-2xl" />
          </div>
        </Card>
      ) : plans.length === 0 && syncMode === 'remote' && queries.plans.status === 'error' ? (
        <Card className="p-6">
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
        </Card>
      ) : plans.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={BookOpen}
            title="Nenhum plano de leitura bíblica"
            description="Crie um plano sequencial, cronológico ou livre para acompanhar seus 1.189 capítulos."
            action={
              <Button size="sm" onClick={() => setShowPlanForm(true)}>
                <Plus className="h-4 w-4" />
                Criar primeiro plano
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Planos de leitura bíblica"
              className="flex flex-wrap items-center gap-2"
            >
              {plans.map((plan) => {
                const isViewing = viewingPlan?.id === plan.id;
                const isActive = activePlanId === plan.id;
                const isArchived = plan.status === 'archived';
                return (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={plan.id}
                    type="button"
                    aria-pressed={isViewing}
                    onClick={() => {
                      setViewingPlanId(plan.id);
                      setSelectedBookCode(null);
                      setHighlightChapter(null);
                      focusedResumeRef.current = false;
                      setFeedback((current) => (current?.undo ? null : current));
                    }}
                    className={cn(
                      'inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors',
                      isViewing
                        ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                        : 'border-border/80 bg-card text-foreground hover:bg-muted/70',
                      isArchived && !isViewing && 'opacity-75',
                    )}
                  >
                    <span>{plan.name}</span>
                    <span
                      className={cn(
                        'tabular-nums opacity-85',
                        isViewing ? 'text-primary-foreground' : 'text-muted-foreground',
                      )}
                    >
                      {plan.completedCount}/{TOTAL_BIBLE_CHAPTERS}
                    </span>
                    {isActive ? (
                      <Badge
                        variant={isViewing ? 'secondary' : 'success'}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        Ativo
                      </Badge>
                    ) : isArchived ? (
                      <Badge variant="muted" className="px-1.5 py-0 text-[10px]">
                        Arquivado
                      </Badge>
                    ) : plan.status === 'completed' ? (
                      <Badge variant="info" className="px-1.5 py-0 text-[10px]">
                        Concluído
                      </Badge>
                    ) : null}
                  </Button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums text-muted-foreground">
              <span>
                AT {summary.oldTestament.completed}/{summary.oldTestament.total}
              </span>
              <span>
                NT {summary.newTestament.completed}/{summary.newTestament.total}
              </span>
            </div>
          </div>

          {viewingPlan ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-secondary px-5 py-4">
              <div className="space-y-0.5 text-xs">
                <div
                  role="group"
                  aria-label="Planos de leitura bíblica"
                  className="flex flex-wrap items-center gap-2"
                >
                  <p className="font-semibold text-foreground">
                    {viewingPlan.id === activePlanId
                      ? `Plano ativo da conta: ${viewingPlan.name}`
                      : viewingPlan.status === 'archived'
                        ? `Consultando plano arquivado: ${viewingPlan.name}`
                        : `Consultando plano secundário: ${viewingPlan.name}`}
                  </p>
                  <ItemSyncBadge state={getItemSyncState('bible_plan', viewingPlan.id)} />
                </div>
                <p className="text-muted-foreground">
                  {viewingPlan.id === activePlanId
                    ? 'Este plano alimenta o resumo do painel inicial e acompanha suas leituras entre dispositivos.'
                    : viewingPlan.status === 'archived'
                      ? 'Alterações aqui ficam apenas neste histórico e não modificam seu plano ativo.'
                      : 'Você pode consultar ou editar capítulos sem trocar o plano ativo atual.'}
                </p>
              </div>

              <div
                role="group"
                aria-label="Planos de leitura bíblica"
                className="flex flex-wrap items-center gap-2"
              >
                {viewingPlan.id !== activePlanId && viewingPlan.status !== 'archived' ? (
                  <Button
                    size="sm"
                    variant="default"
                    disabled={planActionPending === `activate:${viewingPlan.id}`}
                    onClick={() => void handleActivateViewingPlan(viewingPlan)}
                  >
                    <Star className="h-3.5 w-3.5" />
                    {planActionPending === `activate:${viewingPlan.id}`
                      ? 'Ativando...'
                      : 'Definir como ativo'}
                  </Button>
                ) : null}

                {viewingPlan.status === 'archived' ? (
                  <Button
                    size="sm"
                    variant="soft"
                    disabled={planActionPending === `restore:${viewingPlan.id}`}
                    onClick={() => void handleRestoreViewingPlan(viewingPlan)}
                  >
                    <ArchiveRestore className="h-3.5 w-3.5" />
                    {planActionPending === `restore:${viewingPlan.id}`
                      ? 'Restaurando...'
                      : 'Restaurar plano'}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={confirmDialog.pending}
                    onClick={(event) =>
                      confirmDialog.open(
                        {
                          kind: 'archive-plan',
                          plan: viewingPlan,
                          isActive: viewingPlan.id === activePlanId,
                        },
                        event.currentTarget,
                      )
                    }
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Arquivar
                  </Button>
                )}

                <Button
                  size="sm"
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  disabled={confirmDialog.pending}
                  onClick={(event) =>
                    confirmDialog.open(
                      {
                        kind: 'delete-plan',
                        plan: viewingPlan,
                        isActive: viewingPlan.id === activePlanId,
                      },
                      event.currentTarget,
                    )
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Excluir plano
                </Button>
              </div>
            </div>
          ) : null}

          {viewingPlan && guidance ? (
            <Card className="overflow-hidden">
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-4 border-b border-border/70 bg-surface-subtle/30 pb-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{BIBLE_PLAN_TYPE_LABELS[viewingPlan.planType]}</Badge>
                    <Badge variant={GUIDANCE_STATUS_BADGE[guidance.status]?.variant ?? 'secondary'}>
                      {GUIDANCE_STATUS_BADGE[guidance.status]?.label ?? guidance.status}
                    </Badge>
                    {viewingPlan.planType !== 'free' || viewingPlan.schedule ? (
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {guidance.schedule.chaptersPerDay} cap./dia ·{' '}
                        {BIBLE_FREQUENCY_LABELS[guidance.schedule.frequency]}
                      </span>
                    ) : null}
                  </div>
                  <CardTitle className="font-serif text-lg">
                    {guidance.status === 'completed'
                      ? 'Plano bíblico concluído'
                      : guidance.status === 'paused'
                        ? 'Leitura pausada'
                        : guidance.todaySummaryLabel
                          ? viewingPlan.planType === 'free' && !viewingPlan.schedule
                            ? `Sugestão de leitura: ${guidance.todaySummaryLabel}`
                            : `Leitura de hoje: ${guidance.todaySummaryLabel}`
                          : guidance.nextChapter
                            ? `Próxima leitura: ${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}`
                            : 'Leitura em dia'}
                  </CardTitle>
                  <CardDescription>
                    {guidance.status === 'completed'
                      ? 'Todos os 1.189 capítulos foram concluídos neste ciclo.'
                      : guidance.status === 'paused'
                        ? `Calendário pausado em ${formatShortCivilDatePt(guidance.schedule.pausedAt ?? todayIso)}${guidance.behindChapters > 0 ? ` · ${guidance.behindChapters} capítulos pendentes até a pausa` : ''}. Retome para ajustar o início sem penalidade.`
                        : guidance.status === 'scheduled'
                          ? `Início programado para ${formatShortCivilDatePt(guidance.schedule.startDate)}. Você já pode abrir ${guidance.nextChapter?.book.namePt} ${guidance.nextChapter?.chapter}.`
                          : guidance.status === 'behind'
                            ? `${guidance.behindChapters} ${guidance.behindChapters === 1 ? 'capítulo em atraso' : 'capítulos em atraso'} · ${guidance.schedule.catchUpPolicy === 'recalculate' ? 'Ritmo recalculado a partir de hoje' : 'Acumulando para manter a data final'}${guidance.estimatedEndDate ? ` · Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                            : guidance.status === 'done_today' || guidance.status === 'ahead'
                              ? `Meta do dia concluída${guidance.aheadChapters > 0 ? ` (${guidance.aheadChapters} cap. adiantados)` : ''}${guidance.estimatedEndDate ? ` · Previsão de término: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                              : guidance.nextChapter
                                ? `Próximo ponto: ${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}${guidance.estimatedEndDate ? ` · Previsão de término: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                                : null}
                  </CardDescription>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {guidance.nextChapter ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        jumpToChapter(guidance.nextChapter!.bookCode, guidance.nextChapter!.chapter)
                      }
                    >
                      <ArrowRight className="h-3.5 w-3.5" />
                      Ir para {guidance.nextChapter.book.abbrPt} {guidance.nextChapter.chapter}
                    </Button>
                  ) : null}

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
                      <Play className="h-3.5 w-3.5" />
                      Retomar calendário
                    </Button>
                  ) : guidance.todayGroups.length > 0 && guidance.status !== 'completed' ? (
                    <Button
                      size="sm"
                      disabled={batchPending}
                      onClick={() => void handleCompleteTodayReading()}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {batchPending
                        ? 'Salvando...'
                        : viewingPlan.planType === 'free' && !viewingPlan.schedule
                          ? `Marcar próximos ${guidance.todayTargetCount} cap.`
                          : `Concluir leitura (${guidance.todayTargetCount} cap.)`}
                    </Button>
                  ) : null}

                  <Button
                    size="sm"
                    variant={showCalendarPanel ? 'secondary' : 'outline'}
                    onClick={() => setShowCalendarPanel((prev) => !prev)}
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    {showCalendarPanel ? 'Ocultar calendário' : 'Calendário e ritmo'}
                  </Button>
                </div>
              </CardHeader>

              {showCalendarPanel && activeScheduleDraft ? (
                <CardContent className="space-y-5 pt-5">
                  {guidance.upcomingDays.length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-foreground">
                        Próximos dias de leitura
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                                  jumpToChapter(firstGroup.bookCode, firstChapter);
                                }
                              }}
                              className="flex flex-col items-start gap-1 rounded-xl border border-border/80 bg-surface-subtle/40 px-3 py-2 text-left transition-colors hover:border-primary/40 hover:bg-secondary/50"
                            >
                              <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                                {day.date === todayIso
                                  ? `Hoje (${formatShortCivilDatePt(day.date)})`
                                  : formatShortCivilDatePt(day.date)}
                              </span>
                              <span className="line-clamp-1 text-xs font-medium text-foreground">
                                {day.summaryLabel}
                              </span>
                              <span className="text-[11px] tabular-nums text-muted-foreground">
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
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <Field>
                        <Label htmlFor="sched-start-date">Data de início</Label>
                        <Input
                          id="sched-start-date"
                          type="date"
                          value={activeScheduleDraft.startDate}
                          onChange={(e) =>
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: {
                                ...activeScheduleDraft,
                                startDate: e.target.value,
                              },
                            })
                          }
                        />
                      </Field>

                      <Field>
                        <Label htmlFor="sched-chapters-day">Capítulos por dia</Label>
                        <Input
                          id="sched-chapters-day"
                          type="number"
                          min={1}
                          max={30}
                          value={activeScheduleDraft.chaptersPerDay}
                          onChange={(e) =>
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: {
                                ...activeScheduleDraft,
                                chaptersPerDay: Math.max(
                                  1,
                                  Math.min(30, Number(e.target.value) || 1),
                                ),
                              },
                            })
                          }
                        />
                      </Field>

                      <Field>
                        <Label htmlFor="sched-frequency">Frequência</Label>
                        <NativeSelect
                          id="sched-frequency"
                          value={activeScheduleDraft.frequency}
                          onChange={(e) => {
                            const freq = e.target.value as BibleReadingFrequency;
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: {
                                ...activeScheduleDraft,
                                frequency: freq,
                                ...(freq === 'custom'
                                  ? {
                                      daysOfWeek: activeScheduleDraft.daysOfWeek?.length
                                        ? activeScheduleDraft.daysOfWeek
                                        : [1, 2, 3, 4, 5],
                                    }
                                  : {}),
                              },
                            });
                          }}
                        >
                          {Object.entries(BIBLE_FREQUENCY_LABELS).map(([key, label]) => (
                            <NativeSelectOption key={key} value={key}>
                              {label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </Field>

                      <Field>
                        <Label htmlFor="sched-catchup">Em caso de atraso</Label>
                        <NativeSelect
                          id="sched-catchup"
                          value={activeScheduleDraft.catchUpPolicy}
                          onChange={(e) =>
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: {
                                ...activeScheduleDraft,
                                catchUpPolicy: e.target.value as BibleCatchUpPolicy,
                              },
                            })
                          }
                        >
                          {Object.entries(BIBLE_CATCH_UP_LABELS).map(([key, label]) => (
                            <NativeSelectOption key={key} value={key}>
                              {label}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </Field>
                    </div>

                    {activeScheduleDraft.frequency === 'custom' ? (
                      <div className="space-y-1.5">
                        <span className="text-xs font-medium text-foreground">
                          Dias da semana ativos
                        </span>
                        <div
                          role="group"
                          aria-label="Dias da semana para leitura"
                          className="flex flex-wrap gap-1.5"
                        >
                          {BIBLE_WEEKDAY_OPTIONS.map((option) => {
                            const selectedDays = activeScheduleDraft.daysOfWeek ?? [1, 2, 3, 4, 5];
                            const pressed = selectedDays.includes(option.day);
                            return (
                              <Button
                                variant="ghost"
                                size="bare"
                                key={option.day}
                                type="button"
                                aria-pressed={pressed}
                                aria-label={option.label}
                                onClick={() => {
                                  const nextDays = pressed
                                    ? selectedDays.filter((d) => d !== option.day)
                                    : [...selectedDays, option.day].sort((a, b) => a - b);
                                  if (nextDays.length === 0) return;
                                  setScheduleDraft({
                                    planId: viewingPlan.id,
                                    schedule: {
                                      ...activeScheduleDraft,
                                      daysOfWeek: nextDays,
                                    },
                                  });
                                }}
                                className={cn(
                                  'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                                  pressed
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                                )}
                              >
                                {option.short}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {activeScheduleDraft.pausedAt ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={planActionPending === `schedule:${viewingPlan.id}`}
                            onClick={() =>
                              void handleSaveSchedule(
                                shiftScheduleForResume(activeScheduleDraft, todayIso),
                                'Calendário retomado e ajustado para hoje.',
                              )
                            }
                          >
                            <Play className="h-3.5 w-3.5" />
                            Retomar
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={planActionPending === `schedule:${viewingPlan.id}`}
                            onClick={() =>
                              void handleSaveSchedule(
                                { ...activeScheduleDraft, pausedAt: todayIso },
                                'Calendário pausado. Seu progresso foi preservado.',
                              )
                            }
                          >
                            <Pause className="h-3.5 w-3.5" />
                            Pausar plano
                          </Button>
                        )}

                        {guidance.behindChapters > 0 ? (
                          <Button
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
                              )
                            }
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Zerar atraso a partir de hoje
                          </Button>
                        ) : null}
                      </div>

                      <Button
                        size="sm"
                        disabled={planActionPending === `schedule:${viewingPlan.id}`}
                        onClick={() =>
                          void handleSaveSchedule(
                            activeScheduleDraft,
                            'Calendário e ritmo do plano salvos.',
                          )
                        }
                      >
                        {planActionPending === `schedule:${viewingPlan.id}`
                          ? 'Salvando...'
                          : 'Salvar calendário'}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              ) : null}
            </Card>
          ) : null}

          <Card className="overflow-hidden">
            <div className="grid xl:grid-cols-[minmax(240px,0.8fr)_minmax(0,1.6fr)] xl:divide-x xl:divide-border">
              <div className="min-w-0 border-b border-border xl:border-b-0">
                <div className="space-y-3 border-b border-border/80 bg-surface-subtle/40 p-4">
                  <div className="relative">
                    <Search
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      type="search"
                      aria-label="Buscar livro, sigla ou divisão da Bíblia"
                      placeholder="Buscar livro, sigla ou divisão (ex: Sl, Jonas)"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="bg-card pl-9"
                    />
                  </div>

                  <div
                    role="group"
                    aria-label="Filtrar livros da Bíblia"
                    className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-muted/60 p-1"
                  >
                    {(
                      [
                        { key: 'ALL', label: 'Todos (66)' },
                        { key: 'OT', label: `Antigo (${summary.oldTestament.percentage}%)` },
                        { key: 'NT', label: `Novo (${summary.newTestament.percentage}%)` },
                      ] as const
                    ).map((tab) => {
                      const active = filter === tab.key;
                      return (
                        <Button
                          variant="ghost"
                          size="bare"
                          key={tab.key}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFilter(tab.key)}
                          className={cn(
                            'rounded-lg px-2 py-1.5 text-xs font-medium tabular-nums transition-colors',
                            active
                              ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                              : 'text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {tab.label}
                        </Button>
                      );
                    })}
                  </div>

                  <Progress
                    value={summary.percentage}
                    label={`Progresso do plano ${viewingPlan?.name ?? 'bíblico'}`}
                    valueText={`${summary.completedChapters} de ${TOTAL_BIBLE_CHAPTERS} capítulos (${summary.percentage}%)`}
                    size="sm"
                  />
                </div>

                {divisionGroups.length === 0 ? (
                  <div className="p-4">
                    <EmptyState
                      icon={BookOpen}
                      title="Nenhum livro encontrado"
                      description="Tente buscar por outro nome, sigla ARC ou visualize todos os testamentos."
                      action={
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
                      }
                    />
                  </div>
                ) : (
                  <div className="scrollbar-thin max-h-[300px] overflow-y-auto xl:max-h-[580px]">
                    {divisionGroups.map((group) => (
                      <div key={`${group.testament}-${group.division}`}>
                        <div className="sticky top-0 z-10 flex items-center justify-between border-y border-border/70 bg-surface-subtle/95 px-4 py-1.5 backdrop-blur-sm">
                          <span className="text-[11px] font-semibold text-muted-foreground">
                            {group.division}
                          </span>
                          <span className="text-[10px] font-medium tabular-nums text-muted-foreground/80">
                            {group.books.length} {group.books.length === 1 ? 'livro' : 'livros'}
                          </span>
                        </div>

                        <div className="divide-y divide-border/50">
                          {group.books.map((book) => {
                            const readCount = (completedMap[book.code] ?? []).length;
                            const pct = Math.round((readCount / book.chapters) * 100);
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
                                }}
                                className={cn(
                                  'relative flex w-full flex-col items-stretch gap-1.5 rounded-none px-4 py-2.5 text-left text-foreground',
                                  isSelected
                                    ? 'bg-secondary text-secondary-foreground'
                                    : 'hover:bg-surface-subtle/70',
                                )}
                              >
                                {isSelected ? (
                                  <span
                                    aria-hidden="true"
                                    className="absolute inset-y-0 left-0 w-[3px] bg-primary"
                                  />
                                ) : null}

                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex min-w-0 items-center gap-2.5">
                                    <span
                                      className={cn(
                                        'h-2 w-2 shrink-0 rounded-full',
                                        isDone
                                          ? 'bg-success'
                                          : readCount > 0
                                            ? 'bg-primary'
                                            : 'bg-border',
                                      )}
                                    />
                                    <span className="inline-flex w-8 shrink-0 items-center justify-center rounded bg-muted px-1 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                                      {book.abbrPt}
                                    </span>
                                    <span
                                      className={cn(
                                        'truncate text-sm',
                                        isSelected
                                          ? 'font-semibold text-foreground'
                                          : 'font-medium text-foreground',
                                      )}
                                    >
                                      {book.namePt}
                                    </span>
                                  </div>
                                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                                    {readCount}/{book.chapters}
                                  </span>
                                </div>

                                {readCount > 0 ? (
                                  <Progress
                                    aria-hidden="true"
                                    label={book.namePt}
                                    value={pct}
                                    tone={isDone ? 'success' : 'primary'}
                                    className="h-0.5"
                                  />
                                ) : null}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {selectedBook ? (
                <div className="flex flex-col justify-between p-5 sm:p-7">
                  <div className="space-y-6">
                    <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-5">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="font-serif text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-3xl">
                            {selectedBook.namePt}
                          </h2>
                          <Badge variant="outline" className="font-semibold">
                            {selectedBook.abbrPt}
                          </Badge>
                          <Badge variant={selectedBook.testament === 'OT' ? 'secondary' : 'info'}>
                            {selectedBook.testament === 'OT'
                              ? 'Antigo Testamento'
                              : 'Novo Testamento'}
                          </Badge>
                          <Badge variant="muted">{selectedBook.division}</Badge>
                        </div>
                        <p className="text-xs tabular-nums text-muted-foreground">
                          Capítulos na edição {BIBLE_TRANSLATION.code}: {selectedBookRead} de{' '}
                          {selectedBook.chapters} marcados ({selectedBookPct}%)
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {nextUnreadChapter !== null ? (
                          <Button
                            size="sm"
                            variant="default"
                            disabled={batchPending || pendingChapter === nextUnreadChapter}
                            onClick={() => void runSingleChapterToggle(nextUnreadChapter, true)}
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                            Marcar cap. {nextUnreadChapter}
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="soft"
                          disabled={batchPending || selectedBookRead === selectedBook.chapters}
                          onClick={() => void handleMarkWholeBook()}
                        >
                          <CheckCheck className="h-3.5 w-3.5" />
                          Marcar livro
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={batchPending || selectedBookRead === 0}
                          onClick={(event) => void handleClearBookClick(event.currentTarget)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Limpar
                        </Button>
                      </div>
                    </div>

                    <Progress
                      value={selectedBookPct}
                      label={`Progresso em ${selectedBook.namePt}`}
                      valueText={`${selectedBookRead} de ${selectedBook.chapters} capítulos (${selectedBookPct}%)`}
                      size="sm"
                      tone={selectedBookRead === selectedBook.chapters ? 'success' : 'primary'}
                    />

                    <div className="scrollbar-thin grid grid-cols-5 gap-2 pr-1 sm:grid-cols-8 md:grid-cols-10 lg:max-h-[430px] lg:overflow-y-auto">
                      {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                        (chapter) => {
                          const isRead = selectedBookReadList.includes(chapter);
                          const isResumeChapter =
                            selectedBook.code === effectiveSelectedBookCode &&
                            chapter === effectiveHighlightChapter &&
                            (highlightChapter !== null || !planId || viewingPlan?.id === planId);
                          return (
                            <Button
                              variant="ghost"
                              size="bare"
                              key={chapter}
                              type="button"
                              ref={isResumeChapter ? targetChapterRef : undefined}
                              aria-pressed={isRead}
                              aria-label={getChapterButtonLabel(selectedBook.namePt, chapter)}
                              disabled={batchPending || pendingChapter === chapter}
                              onClick={() => void runSingleChapterToggle(chapter, !isRead)}
                              className={cn(
                                'group relative flex h-11 items-center justify-center rounded-lg text-sm font-semibold tabular-nums transition-colors active:scale-95',
                                isResumeChapter &&
                                  'ring-2 ring-ring ring-offset-2 ring-offset-background',
                                isRead
                                  ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90'
                                  : 'border border-border bg-surface-subtle/50 text-foreground hover:border-primary/40 hover:bg-secondary/70',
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

                    <span className="hidden text-xs tabular-nums text-muted-foreground sm:inline">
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
                </div>
              ) : null}
            </div>
          </Card>

          {viewingPlan ? (
            <Card>
              <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="font-serif text-base">
                    Histórico mensal de leitura
                  </CardTitle>
                  <CardDescription>
                    Consultado sob demanda para manter o carregamento inicial leve.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const next = !showMonthlyHistory;
                    setShowMonthlyHistory(next);
                    if (next) {
                      void ensureActivityLoaded(viewingPlan.id);
                    }
                  }}
                >
                  {showMonthlyHistory ? 'Ocultar histórico' : 'Ver histórico do mês'}
                </Button>
              </CardHeader>
              {showMonthlyHistory ? (
                <CardContent className="space-y-3">
                  {queries.activity.status === 'loading' ? (
                    <div className="space-y-2" aria-busy="true">
                      <Skeleton className="h-5 w-48" />
                      <Skeleton className="h-16 w-full" />
                    </div>
                  ) : queries.activity.status === 'error' ? (
                    <Alert
                      tone="error"
                      className="flex flex-wrap items-center justify-between gap-3"
                    >
                      <span>
                        {queries.activity.error ?? 'Não foi possível carregar o histórico mensal.'}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void ensureActivityLoaded(viewingPlan.id)}
                      >
                        Tentar novamente
                      </Button>
                    </Alert>
                  ) : activity && Object.keys(activity.days).length > 0 ? (
                    <div className="space-y-2">
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {activity.totalChaptersInMonth} capítulos lidos em {activity.month} ·
                        Sequência atual: {activity.currentStreakDays} dias (recorde:{' '}
                        {activity.longestStreakDays} dias)
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(activity.days)
                          .sort(([a], [b]) => b.localeCompare(a))
                          .map(([day, count]) => (
                            <Badge key={day} variant="outline" className="tabular-nums">
                              {day}: {count} {count === 1 ? 'capítulo' : 'capítulos'}
                            </Badge>
                          ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Nenhuma leitura registrada neste mês para o plano selecionado.
                    </p>
                  )}
                </CardContent>
              ) : null}
            </Card>
          ) : null}
        </>
      )}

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
