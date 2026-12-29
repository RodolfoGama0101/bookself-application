import {
  buildActiveGoalCards,
  buildDeleteReadingSessionCopy,
  buildReadingHeatmapWeeks,
  createReadingSessionSchema,
  deriveReadingMilestones,
  extractApiErrorMessage,
  formatShortCivilDatePt,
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
  toCivilDateIso,
  upsertReadingGoalSchema,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileConsistencyHeatmap } from '../src/components/reading/mobile-consistency-heatmap';
import { MobileFocusTimer } from '../src/components/reading/mobile-focus-timer';
import { MobileItemSyncBadge } from '../src/components/sync-status-card';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  ProgressBar,
  Screen,
  ScreenList,
  Sheet,
  showAlertDialog,
  SkeletonBox,
  SwitchField,
} from '../src/components/ui';
import { type ReadingSession, useBookselfMobile } from '../src/lib/bookself-context';
import { useMobileTheme } from '../src/lib/theme-provider';

const KIND_TONE: Record<ReadingSessionKind, 'secondary' | 'warning' | 'muted'> = {
  reading: 'secondary',
  reread: 'secondary',
  correction: 'warning',
  edition_change: 'muted',
};

const PERIOD_PRESETS: readonly ReadingPeriodPresetKey[] = ['7d', '28d', 'month', '90d', 'year'];

function milestoneIconName(icon: ReadingMilestone['icon']): keyof typeof Ionicons.glyphMap {
  switch (icon) {
    case 'flame':
      return 'flame';
    case 'bible':
      return 'book';
    case 'pages':
      return 'sparkles';
    case 'multimedia':
      return 'albums';
    case 'timer':
      return 'timer';
  }
}

function formatDeltaText(delta: number, unit: string): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta} ${unit} vs período anterior`;
}

export default function ReadingScreen() {
  const params = useLocalSearchParams<{
    bookId?: string;
    focus?: string;
    mode?: string;
    log?: string;
  }>();
  const initialBookId = typeof params.bookId === 'string' ? params.bookId : '';
  const autoStartFocus = params.focus === '1' || params.focus === 'true';
  const initialTimerMode: 'pomodoro' | 'livre' | undefined =
    params.mode === 'pomodoro' || params.mode === 'livre' ? params.mode : undefined;
  const openManualForm = !autoStartFocus && (Boolean(initialBookId) || params.log === '1');

  const { colors, resolvedTheme } = useMobileTheme();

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
  } = useBookselfMobile();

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

  const todayStr = readingSummary?.today ?? toCivilDateIso();

  const [showForm, setShowForm] = useState(openManualForm);
  const [showBookFilterSheet, setShowBookFilterSheet] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState(initialBookId);
  const [kind, setKind] = useState<ReadingSessionKind>('reading');
  const [pagesInput, setPagesInput] = useState('20');
  const [toPageInput, setToPageInput] = useState('');
  const [toTotalPagesInput, setToTotalPagesInput] = useState('');
  const [durationInput, setDurationInput] = useState('');
  const [loggedDateInput, setLoggedDateInput] = useState(todayStr);
  const [noteInput, setNoteInput] = useState('');
  const [syncBookProgress, setSyncBookProgress] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingSession, setSavingSession] = useState(false);

  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [goalMetric, setGoalMetric] = useState<ReadingGoalMetric>(readingGoal?.metric ?? 'pages');
  const [goalPeriod, setGoalPeriod] = useState<ReadingGoalPeriod>(readingGoal?.period ?? 'weekly');
  const [goalTarget, setGoalTarget] = useState(String(readingGoal?.target ?? 100));
  const [goalActive, setGoalActive] = useState(readingGoal?.active ?? true);
  const [goalError, setGoalError] = useState<string | null>(null);
  const [savingGoal, setSavingGoal] = useState(false);

  const [revertOnDelete, setRevertOnDelete] = useState(true);
  const [banner, setBanner] = useState<{
    tone: 'success' | 'warning' | 'destructive';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!selectedBookId && books.length > 0) {
      const preferred = books.find((b) => b.status === 'in_progress') ?? books[0];
      if (preferred) setSelectedBookId(preferred.id);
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

  const activeFilterBook = useMemo(
    () =>
      readingFilter.bookId ? (books.find((b) => b.id === readingFilter.bookId) ?? null) : null,
    [books, readingFilter.bookId],
  );

  useEffect(() => {
    if (!selectedBook) return;
    if (kind === 'edition_change') {
      setToTotalPagesInput(String(selectedBook.details.totalPages));
      setToPageInput(String(selectedBook.details.currentPage));
      setSyncBookProgress(true);
    } else if (kind === 'correction') {
      setToPageInput(String(selectedBook.details.currentPage));
    } else {
      const startPage =
        kind === 'reread' && selectedBook.status === 'completed'
          ? 0
          : selectedBook.details.currentPage;
      setToPageInput(String(Math.min(selectedBook.details.totalPages, startPage + 20)));
    }
  }, [kind, selectedBook]);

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
    const weeks = readingSummary?.weekly ?? [];
    const maxPages = Math.max(...weeks.map((w) => Math.abs(w.pagesRead)), 1);
    const totalPages = weeks.reduce((sum, w) => sum + w.pagesRead, 0);
    const totalSessions = weeks.reduce((sum, w) => sum + w.sessionsCount, 0);
    return { weeks, maxPages, totalPages, totalSessions };
  }, [readingSummary?.weekly]);

  const heatmapDaily = useMemo(
    () => readingHeatmapSummary?.daily ?? readingSummary?.daily ?? [],
    [readingHeatmapSummary?.daily, readingSummary?.daily],
  );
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

  async function handleCreateSession() {
    setFormError(null);
    if (!selectedBookId) {
      setFormError('Selecione um livro para registrar a sessão.');
      return;
    }

    const parsed = createReadingSessionSchema.safeParse({
      bookId: selectedBookId,
      kind,
      source: 'manual',
      ...(kind === 'edition_change'
        ? {
            toTotalPages: toTotalPagesInput.trim() ? Number(toTotalPagesInput) : undefined,
            toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
            syncBookProgress: true,
          }
        : kind === 'correction'
          ? {
              toPage: toPageInput.trim() ? Number(toPageInput) : undefined,
              syncBookProgress,
            }
          : {
              pagesDelta: pagesInput.trim() ? Number(pagesInput) : undefined,
              syncBookProgress,
            }),
      durationMinutes: durationInput.trim() ? Number(durationInput) : null,
      loggedDate: loggedDateInput.trim() || null,
      note: noteInput,
    });

    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setSavingSession(true);
    try {
      const outcome = await logReadingSession(parsed.data);
      setNoteInput('');
      setDurationInput('');
      setShowForm(false);
      setBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Registro salvo na fila pendente para envio ao reconectar.'
            : 'Sessão de leitura salva e sincronizada.',
      });
    } catch (err) {
      setFormError(extractApiErrorMessage(err, 'Não foi possível registrar a sessão.'));
    } finally {
      setSavingSession(false);
    }
  }

  async function handleSaveGoal() {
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
    setSavingGoal(true);
    try {
      await saveReadingGoal(parsed.data);
      setShowGoalEditor(false);
      setBanner({ tone: 'success', message: 'Meta de leitura atualizada.' });
    } catch (err) {
      setGoalError(extractApiErrorMessage(err, 'Não foi possível salvar a meta.'));
    } finally {
      setSavingGoal(false);
    }
  }

  function confirmDelete(item: ReadingSession) {
    const copy = buildDeleteReadingSessionCopy({
      bookTitle: item.bookTitle,
      kindLabel: READING_SESSION_KIND_LABELS[item.kind],
      amount: item.amount,
      loggedDate: item.loggedDate,
      fromPage: item.fromPage,
      toPage: item.toPage,
      revertProgress: revertOnDelete,
    });
    showAlertDialog(copy, () => {
      void deleteReadingSession(item.id, revertOnDelete)
        .then(() => setBanner({ tone: 'success', message: 'Registro removido.' }))
        .catch((err) =>
          setBanner({
            tone: 'destructive',
            message: extractApiErrorMessage(err, 'Falha ao remover registro.'),
          }),
        );
    });
  }

  const period = readingSummary?.period;
  const previous = readingSummary?.previousPeriod;
  const todayBibleReadCount = activity?.days[todayStr] ?? 0;

  function renderSession({ item }: { item: ReadingSession }) {
    const deltaText =
      item.kind === 'edition_change'
        ? `Edição ${item.fromTotalPages ?? '?'}→${item.toTotalPages ?? '?'}`
        : `${item.amount > 0 ? `+${item.amount}` : item.amount} pág.`;
    return (
      <Card style={{ marginBottom: 10, gap: 6, padding: 14 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 15, fontWeight: '600', color: colors.foreground }}>
              {item.bookTitle}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Badge label={READING_SESSION_KIND_LABELS[item.kind]} tone={KIND_TONE[item.kind]} />
              <Badge
                label={READING_SESSION_SOURCE_LABELS[item.source]}
                tone={item.source === 'timer' ? 'secondary' : 'muted'}
              />
              {item.completedBook ? <Badge label="Concluído" tone="success" /> : null}
              <MobileItemSyncBadge state={getItemSyncState('reading_session', item.id)} />
            </View>
          </View>
          <Button
            accessibilityLabel={`Remover sessão de ${item.bookTitle}`}
            variant="ghost"
            size="icon"
            icon="trash-outline"
            onPress={() => confirmDelete(item)}
          />
        </View>
        <Text
          style={{
            fontSize: 12,
            color: colors.mutedForeground,
            fontVariant: ['tabular-nums'],
          }}
        >
          {item.loggedDate} · Pág. {item.fromPage} → {item.toPage} ({deltaText})
          {item.durationMinutes ? ` · ${item.durationMinutes} min` : ''}
        </Text>
        {item.note ? (
          <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{item.note}</Text>
        ) : null}
      </Card>
    );
  }

  const goalActionLabel = readingGoal ? 'Editar meta' : 'Definir meta';

  return (
    <Screen pushed>
      <Stack.Screen
        options={{
          title: 'Leitura',
          headerRight: () => (
            <Button
              accessibilityLabel="Registrar sessão manual"
              icon="add"
              size="icon"
              variant="ghost"
              onPress={() => setShowForm(true)}
            />
          ),
        }}
      />

      <ScreenList
        pushed
        refreshing={readingSessionsLoading && readingSessions.length > 0}
        onRefresh={() => {
          void retryReading();
        }}
        data={readingSessions}
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ gap: 16, marginBottom: 14 }}>
            {banner ? (
              <AlertBanner
                tone={banner.tone === 'destructive' ? 'error' : banner.tone}
                message={banner.message}
                onDismiss={() => setBanner(null)}
              />
            ) : null}

            {/* 1. Live Focus Timer */}
            <MobileFocusTimer
              books={books}
              activePlan={activePlan}
              todayStr={todayStr}
              todayBibleReadCount={todayBibleReadCount}
              initialBookId={initialBookId}
              initialMode={initialTimerMode}
              autoStart={autoStartFocus}
              onLogSession={logReadingSession}
              onToggleBibleBatch={toggleChaptersBatch}
              onFeedback={setBanner}
            />

            {/* 2. Active Goals Horizontal Cards */}
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 2,
                }}
              >
                <Text
                  accessibilityRole="header"
                  style={{
                    fontSize: 16,
                    fontWeight: '600',
                    color: colors.foreground,
                  }}
                >
                  Metas ativas
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={goalActionLabel}
                  onPress={() => setShowGoalEditor(true)}
                  hitSlop={8}
                >
                  <Text style={{ fontSize: 13, fontWeight: '500', color: colors.mutedForeground }}>
                    {goalActionLabel}
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -16 }}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
              >
                {activeGoals.map((goal) => (
                  <Card
                    key={goal.id}
                    style={{
                      width: 244,
                      gap: 10,
                      padding: 14,
                      justifyContent: 'space-between',
                    }}
                  >
                    <View style={{ gap: 4 }}>
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            flex: 1,
                            fontSize: 14,
                            fontWeight: '600',
                            color: colors.foreground,
                          }}
                        >
                          {goal.title}
                        </Text>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '700',
                            color: goal.achieved ? colors.success : colors.foreground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {goal.percentage}%
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 12,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {goal.current} / {goal.target} {goal.unitLabel}
                      </Text>
                    </View>

                    <View style={{ gap: 6 }}>
                      <ProgressBar
                        value={goal.percentage}
                        label={goal.title}
                        valueText={`${goal.current} de ${goal.target}`}
                        tone="success"
                        height={5}
                      />
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                        }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{ fontSize: 11, color: colors.mutedForeground, flex: 1 }}
                        >
                          {goal.subtitle === 'Configure sua meta em Editar meta'
                            ? `Toque em ${goalActionLabel}`
                            : goal.subtitle}
                        </Text>
                        {goal.achieved ? (
                          <Badge label="Atingida" tone="success" />
                        ) : goal.isCustom && readingGoal && !readingGoal.active ? (
                          <Badge label="Pausada" tone="warning" />
                        ) : null}
                      </View>
                    </View>
                  </Card>
                ))}
              </ScrollView>
            </View>

            {/* 3. Responsive 12-Week Consistency Heatmap */}
            <MobileConsistencyHeatmap daily={heatmapDaily} todayStr={todayStr} />

            {/* 4. Reading Milestones */}
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 2,
                }}
              >
                <Text
                  accessibilityRole="header"
                  style={{
                    fontSize: 16,
                    fontWeight: '600',
                    color: colors.foreground,
                  }}
                >
                  Marcos
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {milestones.filter((m) => m.unlocked).length}/{milestones.length}
                </Text>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginHorizontal: -16 }}
                contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
              >
                {milestones.map((milestone) => {
                  const iconBg = !milestone.unlocked
                    ? colors.muted
                    : milestone.tone === 'success'
                      ? colors.success
                      : colors.secondary;
                  const iconColor = !milestone.unlocked
                    ? colors.mutedForeground
                    : milestone.tone === 'success'
                      ? resolvedTheme === 'dark'
                        ? '#09090B'
                        : '#FFFFFF'
                      : colors.foreground;

                  return (
                    <Card
                      key={milestone.id}
                      style={{
                        width: 204,
                        padding: 12,
                        gap: 8,
                        opacity: milestone.unlocked ? 1 : 0.72,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 15,
                            backgroundColor: iconBg,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons
                            name={milestoneIconName(milestone.icon)}
                            size={15}
                            color={iconColor}
                          />
                        </View>
                        <Badge
                          label={milestone.progressLabel}
                          tone={milestone.unlocked ? 'success' : 'muted'}
                        />
                      </View>
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}
                      >
                        {milestone.title}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={{ fontSize: 11, lineHeight: 16, color: colors.mutedForeground }}
                      >
                        {milestone.description}
                      </Text>
                    </Card>
                  );
                })}
              </ScrollView>
            </View>

            {/* 5. Streamlined Period Filter Row */}
            <FilterList bleed>
              {PERIOD_PRESETS.map((preset) => (
                <FilterChip
                  key={preset}
                  label={READING_PERIOD_PRESET_LABELS[preset]}
                  active={activePreset === preset}
                  onPress={() => {
                    const range = getReadingPeriodPreset(preset, todayStr);
                    setReadingFilter({ from: range.from, to: range.to });
                  }}
                />
              ))}
            </FilterList>

            <Card style={{ gap: 8 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Resumo ({formatShortCivilDatePt(readingFilter.from)} –{' '}
                    {formatShortCivilDatePt(readingFilter.to)})
                  </Text>
                  {activeFilterBook ? (
                    <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                      Livro: {activeFilterBook.title}
                    </Text>
                  ) : null}
                </View>
                {books.length > 0 ? (
                  <Button
                    label={activeFilterBook ? 'Filtrado' : 'Livro'}
                    accessibilityLabel={
                      activeFilterBook
                        ? `Filtrando por ${activeFilterBook.title}`
                        : 'Filtrar por livro'
                    }
                    icon="book-outline"
                    size="sm"
                    variant={activeFilterBook ? 'primary' : 'outline'}
                    style={{ flexShrink: 0 }}
                    onPress={() => setShowBookFilterSheet(true)}
                  />
                ) : null}
              </View>
              <Text
                style={{
                  fontSize: 13,
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {period?.pagesRead ?? 0} pág. · {period?.sessionsCount ?? 0} sessões ·{' '}
                {period?.booksCompleted ?? 0} concluídos · {period?.durationMinutes ?? 0} min
              </Text>
              {previous ? (
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatDeltaText(previous.delta.pagesRead, 'pág.')} ·{' '}
                  {formatDeltaText(previous.delta.sessionsCount, 'sessões')}
                </Text>
              ) : null}
              {weeklyStats.weeks.map((week) => (
                <View key={week.weekStart} style={{ gap: 4, marginTop: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                      {week.label}
                    </Text>
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: '600',
                        color: colors.foreground,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {week.pagesRead} pág. · {week.sessionsCount} sess.
                    </Text>
                  </View>
                  <ProgressBar
                    value={Math.round((Math.abs(week.pagesRead) / weeklyStats.maxPages) * 100)}
                    label={`Leitura da semana ${week.label}`}
                    valueText={`${week.pagesRead} páginas`}
                    tone={week.pagesRead < 0 ? 'warning' : 'success'}
                    height={5}
                  />
                </View>
              ))}
              <Text
                style={{
                  fontSize: 11,
                  color: colors.mutedForeground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                Total semanal: {weeklyStats.totalPages} pág. · {weeklyStats.totalSessions} sessões
              </Text>
            </Card>

            <Card subtle style={{ paddingVertical: 6, paddingHorizontal: 14 }}>
              <SwitchField
                label="Reverter página ao excluir"
                checked={revertOnDelete}
                onCheckedChange={setRevertOnDelete}
              />
            </Card>

            {readingSummaryError || readingSessionsError ? (
              <AlertBanner
                tone="error"
                message={readingSessionsError ?? readingSummaryError ?? ''}
                actionLabel="Tentar novamente"
                onAction={retryReading}
              />
            ) : null}
          </View>
        }
        ListEmptyComponent={
          readingSessionsLoading ? (
            <View style={{ gap: 10 }}>
              <SkeletonBox height={86} borderRadius={16} />
              <SkeletonBox height={86} borderRadius={16} />
            </View>
          ) : (
            <EmptyState
              icon="calendar-outline"
              title="Nenhuma sessão neste período"
              description="Use o cronômetro acima ou toque no botão + para registrar uma leitura."
            />
          )
        }
        ListFooterComponent={
          readingSessionsHasMore ? (
            <View style={{ paddingTop: 8, alignItems: 'center' }}>
              <Button
                label={readingSessionsLoadingMore ? 'Carregando...' : 'Carregar mais sessões'}
                variant="outline"
                disabled={readingSessionsLoadingMore}
                onPress={() => void loadMoreReadingSessions()}
              />
            </View>
          ) : undefined
        }
      />

      {/* Goal Editor Sheet */}
      <Sheet open={showGoalEditor} onClose={() => setShowGoalEditor(false)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Meta personalizada
            </Text>
            <Button
              accessibilityLabel="Fechar meta"
              variant="ghost"
              size="icon"
              icon="close"
              onPress={() => setShowGoalEditor(false)}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
              Métrica
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['pages', 'sessions', 'books_completed'] as const).map((m) => (
                <FilterChip
                  key={m}
                  label={READING_GOAL_METRIC_LABELS[m]}
                  active={goalMetric === m}
                  onPress={() => setGoalMetric(m)}
                />
              ))}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
              Período
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                <FilterChip
                  key={p}
                  label={READING_GOAL_PERIOD_LABELS[p]}
                  active={goalPeriod === p}
                  onPress={() => setGoalPeriod(p)}
                />
              ))}
            </View>
          </View>

          <InputField
            label="Alvo"
            keyboardType="numeric"
            value={goalTarget}
            onChangeText={setGoalTarget}
          />
          <SwitchField label="Meta ativa" checked={goalActive} onCheckedChange={setGoalActive} />
          {goalError ? <AlertBanner tone="error" message={goalError} /> : null}
          <Button
            label={savingGoal ? 'Salvando...' : 'Salvar meta'}
            size="md"
            fullWidth
            disabled={savingGoal}
            onPress={() => void handleSaveGoal()}
          />
        </ScrollView>
      </Sheet>

      {/* Book Filter Sheet */}
      <Sheet open={showBookFilterSheet} onClose={() => setShowBookFilterSheet(false)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 10, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Filtrar por livro
            </Text>
            <Button
              accessibilityLabel="Fechar filtro de livro"
              variant="ghost"
              size="icon"
              icon="close"
              onPress={() => setShowBookFilterSheet(false)}
            />
          </View>
          <View
            style={{
              borderRadius: 14,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              overflow: 'hidden',
            }}
          >
            {[{ id: '', title: 'Todos os livros' }, ...books].map((b, idx) => {
              const active = readingFilter.bookId === b.id;
              return (
                <Pressable
                  key={b.id || '__all__'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setReadingFilter({ bookId: b.id });
                    setShowBookFilterSheet(false);
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    minHeight: 46,
                    paddingHorizontal: 14,
                    borderTopWidth: idx > 0 ? StyleSheet.hairlineWidth : 0,
                    borderTopColor: colors.border,
                    backgroundColor: active || pressed ? colors.surfaceSubtle : colors.card,
                  })}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      flex: 1,
                      fontSize: 14,
                      fontWeight: active ? '600' : '400',
                      color: colors.foreground,
                    }}
                  >
                    {b.title}
                  </Text>
                  {active ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </Sheet>

      {/* Manual Reading Session Sheet */}
      <Sheet
        open={showForm}
        onClose={() => {
          if (!savingSession) {
            setShowForm(false);
            setFormError(null);
          }
        }}
      >
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
              Registrar sessão
            </Text>
            <Button
              accessibilityLabel="Fechar registro"
              variant="ghost"
              size="icon"
              icon="close"
              disabled={savingSession}
              onPress={() => setShowForm(false)}
            />
          </View>
          <FilterList>
            {books.map((b) => (
              <FilterChip
                key={b.id}
                label={b.title}
                active={selectedBookId === b.id}
                onPress={() => setSelectedBookId(b.id)}
              />
            ))}
          </FilterList>
          <FilterList>
            {(['reading', 'reread', 'correction', 'edition_change'] as const).map((k) => (
              <FilterChip
                key={k}
                label={READING_SESSION_KIND_LABELS[k]}
                active={kind === k}
                onPress={() => setKind(k)}
              />
            ))}
          </FilterList>

          {kind === 'edition_change' ? (
            <>
              <InputField
                label="Novo total de páginas"
                keyboardType="numeric"
                value={toTotalPagesInput}
                onChangeText={setToTotalPagesInput}
              />
              <InputField
                label="Página equivalente atual"
                keyboardType="numeric"
                value={toPageInput}
                onChangeText={setToPageInput}
              />
            </>
          ) : kind === 'correction' ? (
            <InputField
              label={`Nova página atual (antes: ${selectedBook?.details.currentPage ?? 0})`}
              keyboardType="numeric"
              value={toPageInput}
              onChangeText={setToPageInput}
            />
          ) : (
            <InputField
              label="Páginas lidas"
              keyboardType="numeric"
              value={pagesInput}
              onChangeText={setPagesInput}
            />
          )}

          <InputField
            label="Data (YYYY-MM-DD)"
            value={loggedDateInput}
            onChangeText={setLoggedDateInput}
          />
          <InputField
            label="Duração em minutos (opcional)"
            keyboardType="numeric"
            value={durationInput}
            onChangeText={setDurationInput}
          />
          <InputField label="Observação (opcional)" value={noteInput} onChangeText={setNoteInput} />
          {kind !== 'edition_change' ? (
            <SwitchField
              label="Atualizar página do livro"
              checked={syncBookProgress}
              onCheckedChange={setSyncBookProgress}
            />
          ) : null}
          {formError ? <AlertBanner tone="error" message={formError} /> : null}
          <Button
            label={savingSession ? 'Salvando...' : 'Salvar registro'}
            size="md"
            fullWidth
            disabled={savingSession}
            onPress={() => void handleCreateSession()}
          />
        </ScrollView>
      </Sheet>
    </Screen>
  );
}
