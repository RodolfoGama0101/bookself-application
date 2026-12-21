'use client';

import {
  buildActiveGoalCards,
  buildDeleteReadingSessionCopy,
  buildReadingHeatmapWeeks,
  createReadingSessionSchema,
  deriveReadingMilestones,
  extractApiErrorMessage,
  getReadingPeriodPreset,
  READING_GOAL_METRIC_LABELS,
  READING_GOAL_PERIOD_LABELS,
  READING_PERIOD_PRESET_LABELS,
  READING_SESSION_KIND_LABELS,
  READING_SESSION_SOURCE_LABELS,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  type ReadingMilestone,
  type ReadingPeriodPresetKey,
  type ReadingSessionKind,
  upsertReadingGoalSchema,
} from '@bookself/shared';
import {
  Award,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Flame,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Target,
  Timer,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { ConsistencyHeatmap } from '@/components/reading/consistency-heatmap';
import { FocusTimerCard } from '@/components/reading/focus-timer-card';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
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
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { type ReadingSession, useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const KIND_BADGE_VARIANT: Record<ReadingSessionKind, BadgeProps['variant']> = {
  reading: 'secondary',
  reread: 'info',
  correction: 'warning',
  edition_change: 'outline',
};

const PERIOD_PRESETS: readonly ReadingPeriodPresetKey[] = ['7d', '28d', 'month', '90d', 'year'];

function renderMilestoneIcon(icon: ReadingMilestone['icon']) {
  switch (icon) {
    case 'flame':
      return <Flame className="h-4 w-4" />;
    case 'bible':
      return <BookOpen className="h-4 w-4" />;
    case 'pages':
      return <Sparkles className="h-4 w-4" />;
    case 'multimedia':
      return <Layers className="h-4 w-4" />;
    case 'timer':
      return <Timer className="h-4 w-4" />;
  }
}

export default function ReadingPage() {
  return (
    <Suspense fallback={<p role="status">Carregando histórico de leitura…</p>}>
      <ReadingRoute />
    </Suspense>
  );
}

function ReadingRoute() {
  const params = useSearchParams();
  const initialBookId = params.get('book') ?? '';
  const openLog = params.has('log') || Boolean(initialBookId);
  const autoFocus = params.get('focus') === '1' || params.get('focus') === 'true';
  const rawMode = params.get('mode');
  const initialTimerMode: 'pomodoro' | 'livre' | undefined =
    rawMode === 'pomodoro' || rawMode === 'livre' ? rawMode : undefined;

  return (
    <ReadingWorkspace
      key={`${initialBookId}:${openLog ? '1' : '0'}:${autoFocus ? '1' : '0'}`}
      initialBookId={initialBookId}
      initialOpenForm={openLog && !autoFocus}
      autoStartFocus={autoFocus}
      initialTimerMode={initialTimerMode}
    />
  );
}

function ReadingWorkspace({
  initialBookId,
  initialOpenForm,
  autoStartFocus,
  initialTimerMode,
}: {
  initialBookId: string;
  initialOpenForm: boolean;
  autoStartFocus: boolean;
  initialTimerMode?: 'pomodoro' | 'livre';
}) {
  const {
    books,
    activePlan,
    activity,
    dashboardSummary,
    readingSessions,
    readingFilter,
    readingSessionsHasMore,
    readingSessionsLoading,
    readingSessionsLoadingMore,
    readingSessionsError,
    readingSummary,
    readingSummaryError,
    readingHeatmapSummary,
    readingHeatmapLoading,
    readingGoal,
    ensureBooksLoaded,
    ensureReadingLoaded,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    ensureActivityLoaded,
    setReadingFilter,
    loadMoreReadingSessions,
    retryReading,
    logReadingSession,
    deleteReadingSession,
    saveReadingGoal,
    toggleChaptersBatch,
    getItemSyncState,
  } = useBookself();

  useEffect(() => {
    void ensureBooksLoaded();
    void ensureReadingLoaded();
    void ensureDashboardLoaded();
    void ensurePlansLoaded();
  }, [ensureBooksLoaded, ensureDashboardLoaded, ensurePlansLoaded, ensureReadingLoaded]);

  useEffect(() => {
    if (activePlan?.id) {
      void ensureActivityLoaded(activePlan.id);
    }
  }, [activePlan?.id, ensureActivityLoaded]);

  const todayStr = readingSummary?.today ?? new Date().toISOString().slice(0, 10);

  const [showSessionForm, setShowSessionForm] = useState(initialOpenForm);
  const [selectedBookId, setSelectedBookId] = useState(initialBookId);
  const [sessionKind, setSessionKind] = useState<ReadingSessionKind>('reading');
  const [inputMode, setInputMode] = useState<'delta' | 'toPage'>('delta');
  const [pagesDeltaInput, setPagesDeltaInput] = useState('20');
  const [toPageInput, setToPageInput] = useState('');
  const [toTotalPagesInput, setToTotalPagesInput] = useState('');
  const [durationInput, setDurationInput] = useState('');
  const [loggedDateInput, setLoggedDateInput] = useState(todayStr);
  const [noteInput, setNoteInput] = useState('');
  const [syncBookProgress, setSyncBookProgress] = useState(true);
  const [sessionFormError, setSessionFormError] = useState<string | null>(null);
  const [sessionPending, setSessionPending] = useState(false);

  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [goalMetric, setGoalMetric] = useState<ReadingGoalMetric>(readingGoal?.metric ?? 'pages');
  const [goalPeriod, setGoalPeriod] = useState<ReadingGoalPeriod>(readingGoal?.period ?? 'weekly');
  const [goalTarget, setGoalTarget] = useState(String(readingGoal?.target ?? 100));
  const [goalActive, setGoalActive] = useState(readingGoal?.active ?? true);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [goalPending, setGoalPending] = useState(false);

  const [revertOnDelete, setRevertOnDelete] = useState(true);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);

  const fallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const deleteDialog = useConfirmDialog<ReadingSession>();

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      const preferred = books.find((b) => b.status === 'in_progress') ?? books[0];
      if (preferred) {
        setSelectedBookId(preferred.id);
      }
    }
  }, [books, selectedBookId]);

  useEffect(() => {
    if (!readingGoal) return;
    setGoalMetric(readingGoal.metric);
    setGoalPeriod(readingGoal.period);
    setGoalTarget(String(readingGoal.target));
    setGoalActive(readingGoal.active);
  }, [readingGoal]);

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? null,
    [books, selectedBookId],
  );

  useEffect(() => {
    if (!selectedBook) return;
    if (sessionKind === 'edition_change') {
      setToTotalPagesInput(String(selectedBook.details.totalPages));
      setToPageInput(String(selectedBook.details.currentPage));
      setSyncBookProgress(true);
    } else if (sessionKind === 'correction') {
      setInputMode('toPage');
      setToPageInput(String(selectedBook.details.currentPage));
    } else if (sessionKind === 'reread') {
      const startPage = selectedBook.status === 'completed' ? 0 : selectedBook.details.currentPage;
      setToPageInput(String(Math.min(selectedBook.details.totalPages, startPage + 20)));
    } else {
      setToPageInput(
        String(Math.min(selectedBook.details.totalPages, selectedBook.details.currentPage + 20)),
      );
    }
  }, [selectedBook, sessionKind]);

  const previewTransition = useMemo(() => {
    if (!selectedBook) return null;
    const fromPage =
      sessionKind === 'reread' && selectedBook.status === 'completed'
        ? 0
        : selectedBook.details.currentPage;
    if (sessionKind === 'edition_change') {
      const newTotal = Number(toTotalPagesInput) || selectedBook.details.totalPages;
      const nextPage = toPageInput.trim() ? Number(toPageInput) : fromPage;
      return {
        fromPage,
        toPage: nextPage,
        delta: 0,
        subtitle: `Total: ${selectedBook.details.totalPages} → ${newTotal} pág. (0 pág. somadas ao ritmo)`,
      };
    }
    const useToPage = sessionKind === 'correction' || inputMode === 'toPage';
    const nextPage = useToPage
      ? Number(toPageInput || fromPage)
      : fromPage + Number(pagesDeltaInput || 0);
    const delta = nextPage - fromPage;
    const sign = delta > 0 ? '+' : '';
    return {
      fromPage,
      toPage: nextPage,
      delta,
      subtitle: `Pág. ${fromPage} → ${nextPage} (${sign}${delta} pág.)`,
    };
  }, [inputMode, pagesDeltaInput, selectedBook, sessionKind, toPageInput, toTotalPagesInput]);

  const activePreset = useMemo<ReadingPeriodPresetKey | null>(() => {
    for (const preset of PERIOD_PRESETS) {
      const range = getReadingPeriodPreset(preset, todayStr);
      if (range.from === readingFilter.from && range.to === readingFilter.to) {
        return preset;
      }
    }
    return null;
  }, [readingFilter.from, readingFilter.to, todayStr]);

  const weeklyStats = useMemo(() => {
    const allWeeks = readingSummary?.weekly ?? [];
    const visibleWeeks = allWeeks.slice(-8);
    const maxPages = Math.max(...visibleWeeks.map((w) => Math.abs(w.pagesRead)), 1);
    const totalPages = allWeeks.reduce((sum, w) => sum + w.pagesRead, 0);
    const totalSessions = allWeeks.reduce((sum, w) => sum + w.sessionsCount, 0);
    const periodDays = Math.max(1, readingSummary?.period.days ?? 1);
    const avgPagesPerDay = Math.round(totalPages / periodDays);
    return { weeks: visibleWeeks, maxPages, totalPages, totalSessions, avgPagesPerDay };
  }, [readingSummary?.period.days, readingSummary?.weekly]);

  const heatmapDaily = readingHeatmapSummary?.daily ?? readingSummary?.daily ?? [];
  const heatmapStreaks = useMemo(
    () => buildReadingHeatmapWeeks(heatmapDaily, todayStr, 52).streaks,
    [heatmapDaily, todayStr],
  );

  const activeGoals = useMemo(
    () =>
      buildActiveGoalCards({
        goalProgress: readingSummary?.goal ?? null,
        readingSummary,
        heatmapSummary: readingHeatmapSummary,
        booksCompletedTotal: dashboardSummary?.books.completed ?? 0,
        bibleMonthlyChapters: activity?.totalChaptersInMonth ?? 0,
        bibleSchedule: activePlan?.schedule ?? null,
        todayStr,
      }),
    [
      activePlan?.schedule,
      activity?.totalChaptersInMonth,
      dashboardSummary?.books.completed,
      readingHeatmapSummary,
      readingSummary,
      todayStr,
    ],
  );

  const milestones = useMemo(
    () =>
      deriveReadingMilestones({
        bestStreak: heatmapStreaks.bestStreak,
        pagesReadTotal: Math.max(
          dashboardSummary?.books.pagesReadTotal ?? 0,
          readingHeatmapSummary?.period.pagesRead ?? 0,
        ),
        booksTotal: dashboardSummary?.books.total ?? books.length,
        mediaTotal: dashboardSummary?.media.total ?? 0,
        completedChapters: activePlan?.completedChapters,
        hasTimerSession: readingSessions.some(
          (s) => s.source === 'timer' || (s.durationMinutes ?? 0) >= 25,
        ),
      }),
    [
      activePlan?.completedChapters,
      books.length,
      dashboardSummary?.books.pagesReadTotal,
      dashboardSummary?.books.total,
      dashboardSummary?.media.total,
      heatmapStreaks.bestStreak,
      readingHeatmapSummary?.period.pagesRead,
      readingSessions,
    ],
  );

  const unlockedMilestonesCount = useMemo(
    () => milestones.filter((m) => m.unlocked).length,
    [milestones],
  );

  const deleteCopy = useMemo(() => {
    const target = deleteDialog.target;
    if (!target) return null;
    return buildDeleteReadingSessionCopy({
      bookTitle: target.bookTitle,
      kindLabel: READING_SESSION_KIND_LABELS[target.kind],
      amount: target.amount,
      loggedDate: target.loggedDate,
      fromPage: target.fromPage,
      toPage: target.toPage,
      revertProgress: revertOnDelete,
    });
  }, [deleteDialog.target, revertOnDelete]);

  async function handleSaveSession(event: React.FormEvent) {
    event.preventDefault();
    setSessionFormError(null);

    if (!selectedBookId) {
      setSessionFormError('Selecione um livro para registrar a sessão.');
      return;
    }

    const useToPage =
      sessionKind === 'correction' || sessionKind === 'edition_change' || inputMode === 'toPage';

    const parsed = createReadingSessionSchema.safeParse({
      bookId: selectedBookId,
      kind: sessionKind,
      source: 'manual',
      ...(sessionKind === 'edition_change'
        ? {
            toTotalPages: toTotalPagesInput.trim() ? Number(toTotalPagesInput) : undefined,
            toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
            syncBookProgress: true,
          }
        : useToPage
          ? {
              toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
              syncBookProgress,
            }
          : {
              pagesDelta: pagesDeltaInput.trim() ? Number(pagesDeltaInput) : undefined,
              syncBookProgress,
            }),
      durationMinutes: durationInput.trim() ? Number(durationInput) : null,
      loggedDate: loggedDateInput.trim() || null,
      note: noteInput,
    });

    if (!parsed.success) {
      setSessionFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos para a sessão.');
      return;
    }

    setSessionPending(true);
    try {
      const outcome = await logReadingSession(parsed.data);
      setNoteInput('');
      setDurationInput('');
      setShowSessionForm(false);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Registro salvo na fila pendente para envio ao reconectar.'
            : 'Sessão de leitura confirmada e sincronizada com a estante.',
      });
    } catch (err) {
      setSessionFormError(
        extractApiErrorMessage(err, 'Não foi possível registrar a sessão de leitura.'),
      );
    } finally {
      setSessionPending(false);
    }
  }

  async function handleSaveGoal(event: React.FormEvent) {
    event.preventDefault();
    setGoalError(null);

    const parsed = upsertReadingGoalSchema.safeParse({
      metric: goalMetric,
      period: goalPeriod,
      target: Number(goalTarget),
      active: goalActive,
    });
    if (!parsed.success) {
      setGoalError(parsed.error.issues[0]?.message ?? 'Meta inválida.');
      return;
    }

    setGoalPending(true);
    try {
      await saveReadingGoal(parsed.data);
      setShowGoalEditor(false);
      setFeedback({
        tone: 'success',
        message: 'Meta de leitura atualizada.',
      });
    } catch (err) {
      setGoalError(extractApiErrorMessage(err, 'Não foi possível salvar a meta de leitura.'));
    } finally {
      setGoalPending(false);
    }
  }

  async function handleConfirmDelete() {
    await deleteDialog.confirm(async (target) => {
      await deleteReadingSession(target.id, revertOnDelete);
      setFeedback({
        tone: 'success',
        message: 'Registro de leitura removido e totais recalculados.',
      });
    }, 'Não foi possível remover o registro de leitura.');
  }

  const periodMetrics = readingSummary?.period;
  const previous = readingSummary?.previousPeriod;
  const todayBibleReadCount = activity?.days[todayStr] ?? 0;

  return (
    <div ref={fallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      {/* 1. Editorial Page Header */}
      <PageHeader
        title="Leitura, Metas & Estatísticas"
        description="Cronômetro de foco, constância diária, metas ativas e linha do tempo sincronizada com a estante."
        badge={
          <Badge variant="secondary" className="font-metric">
            {periodMetrics?.pagesRead ?? 0} pág. no período
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/books">
                <Layers className="h-4 w-4" />
                Estante
              </Link>
            </Button>
            <Button
              type="button"
              size="sm"
              variant={showSessionForm ? 'outline' : 'default'}
              onClick={() => setShowSessionForm((prev) => !prev)}
            >
              <Plus className="h-4 w-4" />
              {showSessionForm ? 'Fechar registro' : 'Registrar sessão manual'}
            </Button>
          </div>
        }
      />

      {/* Period Preset Pills + Compact Book Filter */}
      <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between">
        <ToggleGroup
          type="single"
          aria-label="Período"
          value={activePreset ?? ''}
          onValueChange={(value) => {
            if (!value) return;
            const range = getReadingPeriodPreset(value as ReadingPeriodPresetKey, todayStr);
            setReadingFilter({ from: range.from, to: range.to });
          }}
          className="gap-1.5"
        >
          {PERIOD_PRESETS.map((preset) => (
            <ToggleGroupItem
              key={preset}
              value={preset}
              className="min-h-9 rounded-full bg-surface-subtle px-3.5 font-metric text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground data-[state=on]:bg-secondary data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-none data-[state=on]:ring-0"
            >
              {READING_PERIOD_PRESET_LABELS[preset]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <Select
            value={readingFilter.bookId || '__all__'}
            onValueChange={(value) =>
              setReadingFilter({ bookId: value === '__all__' ? '' : value })
            }
          >
            <SelectTrigger
              id="filter-book"
              aria-label="Filtrar por livro"
              className="h-9 w-full text-xs sm:w-52"
            >
              <SelectValue placeholder="Todos os livros" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">Todos os livros</SelectItem>
              {books.map((book) => (
                <SelectItem key={book.id} value={book.id}>
                  {book.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <DatePicker
              id="filter-from"
              ariaLabel="Data inicial"
              format="numeric"
              value={readingFilter.from}
              onChange={(dateIso) => {
                if (dateIso) setReadingFilter({ from: dateIso });
              }}
              className="h-9 w-full sm:w-36"
            />
            <DatePicker
              id="filter-to"
              ariaLabel="Data final"
              format="numeric"
              align="end"
              value={readingFilter.to}
              onChange={(dateIso) => {
                if (dateIso) setReadingFilter({ to: dateIso });
              }}
              className="h-9 w-full sm:w-36"
            />
          </div>
        </div>
      </div>

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {(readingSessionsError || readingSummaryError) && (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
          <span>{readingSessionsError ?? readingSummaryError}</span>
          <Button type="button" size="sm" variant="outline" onClick={retryReading}>
            <RefreshCw className="h-3.5 w-3.5" />
            Tentar novamente
          </Button>
        </Alert>
      )}

      {/* Collapsible Manual Session Form */}
      {showSessionForm ? (
        <Card className="border-primary/35 shadow-sm">
          <CardHeader>
            <CardTitle className="font-serif">Registrar evento de leitura</CardTitle>
            <CardDescription>
              Sessões manuais e avanços sincronizam a página atual do livro na mesma transação.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {books.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title="Cadastre um livro primeiro"
                description="Para registrar sessões de leitura, adicione ao menos um livro à sua estante."
                action={
                  <Button asChild size="sm">
                    <Link href="/books?new=1">Adicionar livro</Link>
                  </Button>
                }
              />
            ) : (
              <form onSubmit={handleSaveSession} className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="session-book">Livro</Label>
                  <Select value={selectedBookId} onValueChange={setSelectedBookId}>
                    <SelectTrigger id="session-book">
                      <SelectValue placeholder="Selecione um livro" />
                    </SelectTrigger>
                    <SelectContent>
                      {books.map((book) => (
                        <SelectItem key={book.id} value={book.id}>
                          {book.title} ({book.details.currentPage}/{book.details.totalPages} pág.)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <Label htmlFor="session-kind">Tipo de registro</Label>
                  <Select
                    value={sessionKind}
                    onValueChange={(value) => setSessionKind(value as ReadingSessionKind)}
                  >
                    <SelectTrigger id="session-kind">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['reading', 'reread', 'correction', 'edition_change'] as const).map((k) => (
                        <SelectItem key={k} value={k}>
                          {READING_SESSION_KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                {sessionKind === 'edition_change' ? (
                  <>
                    <Field>
                      <Label htmlFor="session-to-total">Novo total de páginas da edição</Label>
                      <Input
                        id="session-to-total"
                        type="number"
                        min={1}
                        max={50000}
                        value={toTotalPagesInput}
                        onChange={(e) => setToTotalPagesInput(e.target.value)}
                      />
                    </Field>
                    <Field>
                      <Label htmlFor="session-edition-page">Página equivalente atual</Label>
                      <Input
                        id="session-edition-page"
                        type="number"
                        min={0}
                        max={50000}
                        value={toPageInput}
                        onChange={(e) => setToPageInput(e.target.value)}
                      />
                    </Field>
                  </>
                ) : sessionKind === 'correction' ? (
                  <Field className="sm:col-span-2">
                    <Label htmlFor="session-correction-page">
                      Página corrigida (atual: {selectedBook ? selectedBook.details.currentPage : 0}
                      )
                    </Label>
                    <Input
                      id="session-correction-page"
                      type="number"
                      min={0}
                      max={selectedBook?.details.totalPages ?? 50000}
                      value={toPageInput}
                      onChange={(e) => setToPageInput(e.target.value)}
                    />
                  </Field>
                ) : (
                  <>
                    <Field>
                      <Label htmlFor="session-input-mode">Informar por</Label>
                      <Select
                        value={inputMode}
                        onValueChange={(value) => setInputMode(value as 'delta' | 'toPage')}
                      >
                        <SelectTrigger id="session-input-mode">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="delta">Quantidade de páginas lidas</SelectItem>
                          <SelectItem value="toPage">Página em que parei</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    {inputMode === 'delta' ? (
                      <Field>
                        <Label htmlFor="session-pages-delta">Páginas lidas</Label>
                        <Input
                          id="session-pages-delta"
                          type="number"
                          min={1}
                          max={50000}
                          value={pagesDeltaInput}
                          onChange={(e) => setPagesDeltaInput(e.target.value)}
                        />
                      </Field>
                    ) : (
                      <Field>
                        <Label htmlFor="session-to-page">Página final</Label>
                        <Input
                          id="session-to-page"
                          type="number"
                          min={0}
                          max={selectedBook?.details.totalPages ?? 50000}
                          value={toPageInput}
                          onChange={(e) => setToPageInput(e.target.value)}
                        />
                      </Field>
                    )}
                  </>
                )}

                <Field>
                  <Label htmlFor="session-date">Data da leitura</Label>
                  <DatePicker
                    id="session-date"
                    value={loggedDateInput}
                    onChange={setLoggedDateInput}
                  />
                </Field>

                <Field>
                  <Label htmlFor="session-duration">Duração (minutos, opcional)</Label>
                  <Input
                    id="session-duration"
                    type="number"
                    min={1}
                    max={1440}
                    placeholder="Ex: 30"
                    value={durationInput}
                    onChange={(e) => setDurationInput(e.target.value)}
                  />
                </Field>

                <Field className="sm:col-span-2">
                  <Label htmlFor="session-note">Observação (opcional)</Label>
                  <Textarea
                    id="session-note"
                    placeholder="Capítulo lido, reflexões ou motivo da correção..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                </Field>

                {previewTransition ? (
                  <div className="rounded-xl border border-border bg-surface-subtle/60 px-3 py-2 text-xs text-muted-foreground sm:col-span-2">
                    <span className="font-medium text-foreground">Prévia: </span>
                    {previewTransition.subtitle}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Checkbox
                      id="session-sync-book"
                      checked={syncBookProgress}
                      disabled={sessionKind === 'edition_change'}
                      onCheckedChange={(checked) => setSyncBookProgress(checked === true)}
                    />
                    <Label
                      htmlFor="session-sync-book"
                      className="cursor-pointer text-inherit peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
                    >
                      Atualizar página atual do livro na estante
                    </Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowSessionForm(false)}
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" disabled={sessionPending}>
                      {sessionPending ? 'Salvando...' : 'Salvar registro'}
                    </Button>
                  </div>
                </div>

                {sessionFormError ? (
                  <Alert tone="error" className="sm:col-span-2">
                    {sessionFormError}
                  </Alert>
                ) : null}
              </form>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* 2. Top Feature Row: Live Focus Timer + Active Goals */}
      <section aria-label="Sessão ao vivo e metas ativas" className="grid gap-5 lg:grid-cols-2">
        <FocusTimerCard
          books={books}
          activePlan={activePlan}
          todayStr={todayStr}
          todayBibleReadCount={todayBibleReadCount}
          initialBookId={initialBookId}
          initialMode={initialTimerMode}
          autoStart={autoStartFocus}
          onLogSession={logReadingSession}
          onToggleBibleBatch={toggleChaptersBatch}
          onFeedback={setFeedback}
        />

        <Card className="flex flex-col justify-between shadow-sm">
          <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                <CardTitle className="font-serif text-xl">Suas Metas Ativas</CardTitle>
              </div>
              <CardDescription>
                Progresso automático a partir das suas leituras registradas.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setShowGoalEditor((prev) => !prev)}
              className="text-primary hover:text-primary"
            >
              <Pencil className="h-3.5 w-3.5" />
              {showGoalEditor ? 'Fechar' : readingGoal ? 'Editar meta' : 'Definir meta'}
            </Button>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-4">
              {activeGoals.map((goal) => (
                <div key={goal.id} className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{goal.title}</span>
                      {goal.achieved ? <Badge variant="success">Meta atingida!</Badge> : null}
                      {goal.isCustom && readingGoal && !readingGoal.active ? (
                        <Badge variant="muted">Pausada</Badge>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-2 font-metric text-xs">
                      <span className="text-muted-foreground">
                        {goal.current} / {goal.target} {goal.unitLabel}
                      </span>
                      <span
                        className={cn(
                          'font-semibold',
                          goal.achieved ? 'text-success-foreground' : 'text-primary',
                        )}
                      >
                        {goal.percentage}%
                      </span>
                    </div>
                  </div>
                  <Progress
                    value={goal.percentage}
                    label={goal.title}
                    valueText={`${goal.current} de ${goal.target} ${goal.unitLabel}`}
                    tone={goal.tone}
                  />
                  <p className="text-[11px] text-muted-foreground">{goal.subtitle}</p>
                </div>
              ))}
            </div>

            {showGoalEditor ? (
              <form
                onSubmit={handleSaveGoal}
                className="grid gap-3 rounded-xl border border-border bg-surface-subtle/70 p-4 sm:grid-cols-3"
              >
                <Field>
                  <Label htmlFor="goal-metric">Métrica</Label>
                  <Select
                    value={goalMetric}
                    onValueChange={(value) => setGoalMetric(value as ReadingGoalMetric)}
                  >
                    <SelectTrigger id="goal-metric">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['pages', 'sessions', 'books_completed'] as const).map((m) => (
                        <SelectItem key={m} value={m}>
                          {READING_GOAL_METRIC_LABELS[m]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <Label htmlFor="goal-period">Periodicidade</Label>
                  <Select
                    value={goalPeriod}
                    onValueChange={(value) => setGoalPeriod(value as ReadingGoalPeriod)}
                  >
                    <SelectTrigger id="goal-period">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                        <SelectItem key={p} value={p}>
                          {READING_GOAL_PERIOD_LABELS[p]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <Label htmlFor="goal-target">Alvo</Label>
                  <Input
                    id="goal-target"
                    type="number"
                    min={1}
                    max={50000}
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(e.target.value)}
                  />
                </Field>

                <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                    <Checkbox
                      id="goal-active"
                      checked={goalActive}
                      onCheckedChange={(checked) => setGoalActive(checked === true)}
                    />
                    <Label htmlFor="goal-active" className="cursor-pointer text-inherit">
                      Meta ativa
                    </Label>
                  </div>
                  <Button type="submit" size="sm" disabled={goalPending}>
                    {goalPending ? 'Salvando...' : 'Salvar meta'}
                  </Button>
                </div>
                {goalError ? (
                  <Alert tone="error" className="sm:col-span-3">
                    {goalError}
                  </Alert>
                ) : null}
              </form>
            ) : null}
          </CardContent>
        </Card>
      </section>

      {/* 3. Analytics & Consistency Row: Annual Heatmap + Weekly Pace */}
      <section aria-label="Análise e constância de leitura" className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <ConsistencyHeatmap
            daily={heatmapDaily}
            todayStr={todayStr}
            loading={readingHeatmapLoading}
          />
        </div>

        <Card className="flex flex-col justify-between shadow-sm lg:col-span-5">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-primary" />
              <CardTitle className="font-serif text-xl">
                Ritmo de Leitura — Páginas por Semana
              </CardTitle>
            </div>
            <CardDescription>
              {readingFilter.from} a {readingFilter.to}
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between gap-4">
            {weeklyStats.weeks.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Sem dados no intervalo selecionado.
              </p>
            ) : (
              <div className="flex h-44 items-end justify-between gap-2.5 px-1 pt-4">
                {weeklyStats.weeks.map((week, idx) => {
                  const isLatest = idx === weeklyStats.weeks.length - 1;
                  const pct = Math.max(
                    week.pagesRead !== 0 ? 8 : 2,
                    Math.round((Math.abs(week.pagesRead) / weeklyStats.maxPages) * 100),
                  );
                  return (
                    <div
                      key={week.weekStart}
                      className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                      title={`${week.label}: ${week.pagesRead} pág. · ${week.sessionsCount} sessões`}
                    >
                      <span
                        className={cn(
                          'font-metric text-[11px]',
                          isLatest ? 'font-semibold text-primary' : 'text-muted-foreground',
                        )}
                      >
                        {week.pagesRead}
                      </span>
                      <div className="flex h-28 w-full items-end justify-center">
                        <div
                          className={cn(
                            'w-full max-w-[32px] rounded-t-lg transition-colors',
                            week.pagesRead < 0
                              ? 'bg-warning/80'
                              : isLatest
                                ? 'bg-primary'
                                : 'bg-primary/70 hover:bg-primary',
                          )}
                          style={{ height: `${pct}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          'truncate font-metric text-[10px]',
                          isLatest ? 'font-semibold text-primary' : 'text-muted-foreground',
                        )}
                      >
                        {isLatest ? 'Atual' : `S${idx + 1}`}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-subtle px-3.5 py-2.5 font-metric text-xs text-foreground">
              <span>
                Média: <strong>{weeklyStats.avgPagesPerDay} págs/dia</strong>
              </span>
              {previous ? (
                <Badge
                  variant={previous.delta.pagesRead >= 0 ? 'success' : 'warning'}
                  className="gap-1 font-metric"
                >
                  {previous.delta.pagesRead >= 0 ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {previous.delta.pagesRead >= 0
                    ? `+${previous.delta.pagesRead}`
                    : previous.delta.pagesRead}{' '}
                  pág. vs anterior
                </Badge>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 4. Bottom Row: Session History (8 cols) + Reading Milestones (4 cols) */}
      <section aria-label="Histórico e marcos de leitura" className="grid gap-5 lg:grid-cols-12">
        <Card className="shadow-sm lg:col-span-8">
          <CardHeader className="space-y-3 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1">
                <CardTitle className="font-serif text-xl">
                  Histórico de Sessões de Leitura
                </CardTitle>
                <p className="font-metric text-xs text-muted-foreground">
                  {periodMetrics?.pagesRead ?? 0} págs · {periodMetrics?.sessionsCount ?? 0} sessões
                  · {periodMetrics?.booksCompleted ?? 0} concluídos ·{' '}
                  {periodMetrics?.durationMinutes ?? 0} min
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  id="revert-on-delete"
                  checked={revertOnDelete}
                  onCheckedChange={(checked) => setRevertOnDelete(checked === true)}
                />
                <Label htmlFor="revert-on-delete" className="cursor-pointer text-inherit">
                  Reverter página ao excluir
                </Label>
              </div>
            </div>

            <ToggleGroup
              type="single"
              aria-label="Tipo de sessão"
              value={readingFilter.kind}
              onValueChange={(value) => {
                if (value) {
                  setReadingFilter({ kind: value as typeof readingFilter.kind });
                }
              }}
              className="gap-1.5"
            >
              {(['all', 'reading', 'reread', 'correction', 'edition_change'] as const).map(
                (kind) => {
                  const label =
                    kind === 'all' ? 'Todos os tipos' : READING_SESSION_KIND_LABELS[kind];
                  return (
                    <ToggleGroupItem
                      key={kind}
                      value={kind}
                      className="min-h-9 rounded-full border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-secondary data-[state=on]:text-secondary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
                    >
                      {label}
                    </ToggleGroupItem>
                  );
                },
              )}
            </ToggleGroup>
          </CardHeader>

          <CardContent className="space-y-3">
            {readingSessionsLoading && readingSessions.length === 0 ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div key={idx} className="rounded-xl border border-border p-4">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="mt-2 h-4 w-72" />
                  </div>
                ))}
              </div>
            ) : readingSessions.length === 0 ? (
              <EmptyState
                icon={Award}
                title="Nenhuma sessão registrada neste filtro"
                description="Use o Cronômetro de Foco acima ou registre uma sessão manual para construir sua linha do tempo."
                action={
                  <Button type="button" size="sm" onClick={() => setShowSessionForm(true)}>
                    <Plus className="h-4 w-4" />
                    Registrar sessão
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border/70">
                {readingSessions.map((item) => {
                  const deltaDisplay =
                    item.kind === 'edition_change'
                      ? `Edição ${item.fromTotalPages ?? '?'} → ${item.toTotalPages ?? '?'} pág.`
                      : `${item.amount > 0 ? `+${item.amount}` : item.amount} pág.`;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-start justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div
                          className={cn(
                            'mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl',
                            item.source === 'timer'
                              ? 'bg-secondary text-primary'
                              : 'bg-surface-subtle text-muted-foreground',
                          )}
                          aria-hidden="true"
                        >
                          {item.source === 'timer' ? (
                            <Timer className="h-4 w-4" />
                          ) : (
                            <BookOpen className="h-4 w-4" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-serif text-base font-semibold text-foreground">
                              {item.bookTitle}
                            </span>
                            <Badge variant={KIND_BADGE_VARIANT[item.kind]}>
                              {READING_SESSION_KIND_LABELS[item.kind]}
                            </Badge>
                            <Badge
                              variant={item.source === 'timer' ? 'secondary' : 'outline'}
                              className="text-[11px]"
                            >
                              {READING_SESSION_SOURCE_LABELS[item.source]}
                            </Badge>
                            {item.completedBook ? (
                              <Badge variant="success" className="gap-1">
                                <CheckCircle2 className="h-3 w-3" />
                                Concluído
                              </Badge>
                            ) : null}
                            <ItemSyncBadge state={getItemSyncState('reading_session', item.id)} />
                          </div>

                          <p className="text-xs text-muted-foreground">
                            {item.bookAuthor} ·{' '}
                            <span className="font-metric">{item.loggedDate}</span> ·{' '}
                            <span className="font-metric font-medium text-foreground">
                              Pág. {item.fromPage} → {item.toPage}
                            </span>{' '}
                            ({deltaDisplay})
                            {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
                          </p>

                          {item.note ? (
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              {item.note}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-9 w-9 shrink-0 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                        aria-label={`Remover registro de ${item.bookTitle}`}
                        disabled={deleteDialog.pending && deleteDialog.target?.id === item.id}
                        onClick={(event) => deleteDialog.open(item, event.currentTarget)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}

            {readingSessionsHasMore ? (
              <div className="flex justify-center pt-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={readingSessionsLoadingMore}
                  onClick={() => void loadMoreReadingSessions()}
                >
                  {readingSessionsLoadingMore ? 'Carregando...' : 'Carregar mais sessões'}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Reading Milestones */}
        <Card className="h-fit shadow-sm lg:col-span-4">
          <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
            <CardTitle className="font-serif text-xl">Marcos de Leitura</CardTitle>
            <span className="font-metric text-xs text-muted-foreground">
              {unlockedMilestonesCount}/{milestones.length} conquistas
            </span>
          </CardHeader>

          <CardContent className="space-y-3">
            {milestones.map((milestone) => (
              <div
                key={milestone.id}
                className={cn(
                  'flex items-center gap-3 rounded-xl border p-3.5 transition-colors',
                  milestone.unlocked
                    ? 'border-border bg-surface-subtle/70'
                    : 'border-border/60 bg-card opacity-75',
                )}
              >
                <div
                  className={cn(
                    'flex h-10 w-10 shrink-0 items-center justify-center rounded-full',
                    !milestone.unlocked
                      ? 'bg-muted text-muted-foreground'
                      : milestone.tone === 'success'
                        ? 'bg-success text-white'
                        : milestone.tone === 'feature'
                          ? 'bg-feature text-feature-foreground'
                          : milestone.tone === 'secondary'
                            ? 'bg-secondary text-secondary-foreground'
                            : 'bg-primary text-primary-foreground',
                  )}
                  aria-hidden="true"
                >
                  {renderMilestoneIcon(milestone.icon)}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {milestone.title}
                    </p>
                    <Badge
                      variant={milestone.unlocked ? 'success' : 'muted'}
                      className="shrink-0 font-metric text-[10px]"
                    >
                      {milestone.progressLabel}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">{milestone.description}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </section>

      <ConfirmDialog
        open={deleteDialog.isOpen}
        copy={deleteCopy}
        pending={deleteDialog.pending}
        error={deleteDialog.error}
        returnFocusTo={deleteDialog.returnFocusTo}
        fallbackFocusRef={fallbackFocusRef}
        onCancel={() => deleteDialog.cancel('button')}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
