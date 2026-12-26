'use client';

import {
  buildActiveGoalCards,
  buildDeleteReadingSessionCopy,
  buildReadingHeatmapWeeks,
  deriveReadingMilestones,
  getReadingPeriodPreset,
  READING_PERIOD_PRESET_LABELS,
  READING_SESSION_KIND_LABELS,
  type ReadingPeriodPresetKey,
  toCivilDateIso,
} from '@bookself/shared';
import { Layers, Pencil, Plus, RefreshCw, Target } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { ConsistencyHeatmap } from '@/components/reading/consistency-heatmap';
import type { ReadingGoalSnapshot } from '@/components/reading/reading-goal-dialog';
import { ReadingHistoryCard } from '@/components/reading/reading-history-card';
import { ReadingPaceMilestones } from '@/components/reading/reading-pace-milestones';
import { Skeleton } from '@/components/ui/skeleton';

const FocusTimerCard = dynamic(
  () => import('@/components/reading/focus-timer-card').then((mod) => mod.FocusTimerCard),
  { ssr: false, loading: () => <Skeleton className="h-[340px] w-full rounded-xl" /> },
);

const ReadingGoalDialog = dynamic(
  () => import('@/components/reading/reading-goal-dialog').then((mod) => mod.ReadingGoalDialog),
  { ssr: false },
);

const ReadingSessionDialog = dynamic(
  () =>
    import('@/components/reading/reading-session-dialog').then((mod) => mod.ReadingSessionDialog),
  { ssr: false },
);
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { DatePicker } from '@/components/ui/date-picker';
import { PageHeader } from '@/components/ui/page-header';
import { PageSkeleton } from '@/components/ui/page-skeleton';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/lib/auth-provider';
import { type ReadingSession, useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const PERIOD_PRESETS: readonly ReadingPeriodPresetKey[] = ['7d', '28d', 'month', '90d', 'year'];

export function ReadingPageClient() {
  return (
    <Suspense
      fallback={<PageSkeleton variant="reading" label="Carregando histórico de leitura…" />}
    >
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
  const { user, devUid } = useAuth();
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
    void ensureReadingLoaded();
    void ensureDashboardLoaded();
  }, [ensureDashboardLoaded, ensureReadingLoaded]);

  useEffect(() => {
    if (dashboardSummary?.bible.activePlanId) {
      void ensurePlansLoaded();
    }
  }, [dashboardSummary?.bible.activePlanId, ensurePlansLoaded]);

  useEffect(() => {
    if (activePlan?.id) {
      void ensureActivityLoaded(activePlan.id);
    }
  }, [activePlan?.id, ensureActivityLoaded]);

  const todayStr = readingSummary?.today ?? toCivilDateIso();

  const [showSessionForm, setShowSessionForm] = useState(initialOpenForm);
  useEffect(() => {
    if (initialOpenForm) setShowSessionForm(true);
  }, [initialOpenForm]);
  useEffect(() => {
    if (showSessionForm || initialBookId) {
      void ensureBooksLoaded();
    }
  }, [showSessionForm, initialBookId, ensureBooksLoaded]);

  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [revertOnDelete, setRevertOnDelete] = useState(true);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);

  const fallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const deleteDialog = useConfirmDialog<ReadingSession>();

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
    const periodDays = Math.max(1, readingSummary?.period.days ?? 1);
    const avgPagesPerDay = Math.round(totalPages / periodDays);
    return { weeks: visibleWeeks, maxPages, avgPagesPerDay };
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

  async function handleSaveGoal(input: ReadingGoalSnapshot) {
    await saveReadingGoal(input);
    setFeedback({
      tone: 'success',
      message: 'Meta de leitura atualizada.',
    });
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
  const previousDeltaPages = readingSummary?.previousPeriod?.delta.pagesRead ?? null;
  const todayBibleReadCount = activity?.days[todayStr] ?? 0;

  return (
    <div ref={fallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        className="border-0 pb-0"
        title="Leitura e metas"
        description="Cronômetro de foco, constância diária, metas ativas e histórico sincronizado com a estante."
        badge={
          <Badge variant="secondary" className="font-metric tabular-nums">
            {periodMetrics?.pagesRead ?? 0} pág. no período
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/books">
                <Layers className="h-4 w-4" aria-hidden="true" />
                Estante
              </Link>
            </Button>
            <Button type="button" size="sm" onClick={() => setShowSessionForm(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              Registrar sessão
            </Button>
          </div>
        }
      />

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
              className="min-h-9 rounded-lg border border-border bg-card px-3 font-metric text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
            >
              {READING_PERIOD_PRESET_LABELS[preset]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>

        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <Select
            value={readingFilter.bookId || '__all__'}
            onOpenChange={(open) => {
              if (open) void ensureBooksLoaded();
            }}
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
        <Alert tone="error">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>{readingSessionsError ?? readingSummaryError}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full shrink-0 sm:w-auto"
              onClick={retryReading}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Tentar novamente
            </Button>
          </div>
        </Alert>
      )}

      {showSessionForm ? (
        <ReadingSessionDialog
          open={showSessionForm}
          onOpenChange={setShowSessionForm}
          books={books}
          initialBookId={initialBookId}
          todayStr={todayStr}
          onLogSession={logReadingSession}
          onFeedback={setFeedback}
        />
      ) : null}

      <section aria-label="Sessão ao vivo e metas ativas" className="grid gap-5 lg:grid-cols-2">
        <FocusTimerCard
          books={books}
          activePlan={activePlan}
          todayStr={todayStr}
          todayBibleReadCount={todayBibleReadCount}
          storageScope={user?.uid || devUid || null}
          initialBookId={initialBookId}
          initialMode={initialTimerMode}
          autoStart={autoStartFocus}
          onLogSession={logReadingSession}
          onToggleBibleBatch={toggleChaptersBatch}
          onFeedback={setFeedback}
        />

        <Card className="flex flex-col justify-between">
          <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Target className="h-4 w-4 text-success" aria-hidden="true" />
                <CardTitle className="text-base font-semibold">Suas metas ativas</CardTitle>
              </div>
              <CardDescription>
                Progresso automático a partir das suas leituras registradas.
              </CardDescription>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowGoalEditor(true)}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              {readingGoal ? 'Editar meta' : 'Definir meta'}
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
                          goal.achieved ? 'text-success-foreground' : 'text-foreground',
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
                    tone="success"
                  />
                  <p className="text-[11px] text-muted-foreground">{goal.subtitle}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </section>

      {showGoalEditor ? (
        <ReadingGoalDialog
          open={showGoalEditor}
          onOpenChange={setShowGoalEditor}
          existingGoal={
            readingGoal
              ? {
                  metric: readingGoal.metric,
                  period: readingGoal.period,
                  target: readingGoal.target,
                  active: readingGoal.active,
                }
              : null
          }
          currentPagesInPeriod={readingSummary?.period.pagesRead}
          onSave={handleSaveGoal}
        />
      ) : null}

      <section aria-label="Constância anual de leitura">
        <ConsistencyHeatmap
          daily={heatmapDaily}
          todayStr={todayStr}
          loading={readingHeatmapLoading}
        />
      </section>

      <ReadingPaceMilestones
        from={readingFilter.from}
        to={readingFilter.to}
        weeklyStats={weeklyStats}
        previousDeltaPages={previousDeltaPages}
        milestones={milestones}
        unlockedMilestonesCount={unlockedMilestonesCount}
      />

      <ReadingHistoryCard
        periodMetrics={periodMetrics}
        filterKind={readingFilter.kind}
        onChangeKind={(kind) => setReadingFilter({ kind })}
        revertOnDelete={revertOnDelete}
        onChangeRevertOnDelete={setRevertOnDelete}
        readingSessions={readingSessions}
        loading={readingSessionsLoading}
        loadingMore={readingSessionsLoadingMore}
        hasMore={readingSessionsHasMore}
        onLoadMore={() => void loadMoreReadingSessions()}
        onOpenNewSession={() => setShowSessionForm(true)}
        getItemSyncState={getItemSyncState}
        deletePendingId={deleteDialog.pending ? (deleteDialog.target?.id ?? null) : null}
        onRequestDelete={(session, trigger) => deleteDialog.open(session, trigger)}
      />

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
