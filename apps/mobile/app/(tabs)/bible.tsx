import {
  BIBLE_CATCH_UP_LABELS,
  BIBLE_FREQUENCY_LABELS,
  BIBLE_PLAN_TYPE_LABELS,
  BIBLE_TRANSLATION,
  BIBLE_WEEKDAY_OPTIONS,
  type BibleBook,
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
  realignScheduleToToday,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
  shiftScheduleForResume,
  shouldConfirmClearBibleBook,
  type Testament,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { MobileItemSyncBadge, SyncStatusCard } from '../../src/components/sync-status-card';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  InputField,
  PageHeader,
  ProgressBar,
  SkeletonBox,
} from '../../src/components/ui';
import { type BiblePlan, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type Filter = 'ALL' | Testament;
type PlanStyle = 'sequential' | 'chronological' | 'free';

export default function BibleTabScreen() {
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
  } = useBookselfMobile();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);
  const [showCalendarPanel, setShowCalendarPanel] = useState(false);
  const { colors } = useMobileTheme();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(null);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<PlanStyle>('sequential');
  const [newChaptersPerDay, setNewChaptersPerDay] = useState('3');
  const [newFrequency, setNewFrequency] = useState<BibleReadingFrequency>('daily');
  const [scheduleDraft, setScheduleDraft] = useState<{
    planId: string;
    schedule: BiblePlanSchedule;
  } | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
  const [highlightedChapter, setHighlightedChapter] = useState<number | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [undoBar, setUndoBar] = useState<
    | {
        kind: 'single';
        planId: string;
        bookCode: string;
        chapters: number[];
        completed: boolean;
        message: string;
      }
    | {
        kind: 'batch';
        planId: string;
        items: Array<{ bookCode: string; chapters: number[] }>;
        completed: boolean;
        message: string;
      }
    | null
  >(null);
  const batchLockRef = useRef(false);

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
    return new Date().toISOString().slice(0, 10);
  }, [activePlanId, activity, bibleSummary?.today, viewingPlan?.id]);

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

  const activeScheduleDraft = useMemo(() => {
    if (!viewingPlan || !guidance) return null;
    if (scheduleDraft?.planId === viewingPlan.id) return scheduleDraft.schedule;
    return guidance.schedule;
  }, [guidance, scheduleDraft, viewingPlan]);

  const completedMap = useMemo(() => viewingPlan?.completedChapters ?? {}, [viewingPlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const books = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

  async function handleCreatePlan() {
    if (planBusy) return;
    const paceNum = Math.max(1, Math.min(30, Number(newChaptersPerDay) || 3));
    const parsed = createBiblePlanSchema.safeParse({
      name: newPlanName,
      planType: newPlanType,
      ...(newPlanType !== 'free'
        ? {
            schedule: {
              startDate: todayIso,
              chaptersPerDay: paceNum,
              frequency: newFrequency,
              ...(newFrequency === 'custom' ? { daysOfWeek: [1, 2, 3, 4, 5] } : {}),
              catchUpPolicy: 'recalculate' as const,
              pausedAt: null,
            },
          }
        : {}),
    });
    if (!parsed.success) {
      Alert.alert('Dados inválidos', parsed.error.issues[0]?.message ?? 'Informe o nome do plano.');
      return;
    }

    setPlanBusy(true);
    try {
      const created = await createPlan(parsed.data);
      if (created) {
        setViewingPlanId(created.id);
      }
      setNewPlanName('');
      setShowPlanForm(false);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível criar o plano.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleSaveSchedule(nextSchedule: BiblePlanSchedule) {
    if (planBusy || !viewingPlan) return;
    setPlanBusy(true);
    try {
      const updated = await updatePlanSchedule(viewingPlan.id, nextSchedule);
      if (updated?.schedule) {
        setScheduleDraft({ planId: viewingPlan.id, schedule: updated.schedule });
      }
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível salvar o calendário.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleCompleteTodayBatch() {
    if (batchLockRef.current || !viewingPlan || !guidance || guidance.todayGroups.length === 0) {
      return;
    }
    const items = guidance.todayGroups.map((group) => ({
      bookCode: group.bookCode,
      chapters: [...group.chapters],
    }));
    const label = guidance.todaySummaryLabel ?? `${guidance.todayTargetCount} capítulos`;
    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleChaptersBatch(items, true, viewingPlan.id);
      setUndoBar({
        kind: 'batch',
        planId: viewingPlan.id,
        items,
        completed: false,
        message: `Leitura concluída: ${label}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert(
        'Erro',
        extractApiErrorMessage(err, 'Não foi possível registrar a leitura de hoje.'),
      );
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function handleActivatePlan(plan: BiblePlan) {
    if (planBusy || plan.status === 'archived') return;
    setPlanBusy(true);
    try {
      await setActivePlan(plan.id);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível definir o plano ativo.'));
    } finally {
      setPlanBusy(false);
    }
  }

  async function handleRestorePlan(plan: BiblePlan) {
    if (planBusy) return;
    setPlanBusy(true);
    try {
      await unarchivePlan(plan.id);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível restaurar o plano.'));
    } finally {
      setPlanBusy(false);
    }
  }

  function handleArchivePlan(plan: BiblePlan) {
    if (planBusy) return;
    const isActive = plan.id === activePlanId;
    const fallback = isActive ? selectFallbackActiveBiblePlan(plans, plan.id) : null;
    const copy = buildArchiveBiblePlanCopy({
      name: plan.name,
      completedCount: plan.completedCount,
      isActive,
      remainingActiveFallbackName: fallback?.name ?? null,
    });
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        onPress: () => {
          void (async () => {
            setPlanBusy(true);
            try {
              await archivePlan(plan.id);
            } catch (err) {
              Alert.alert(
                'Erro',
                extractApiErrorMessage(err, 'Não foi possível arquivar o plano.'),
              );
            } finally {
              setPlanBusy(false);
            }
          })();
        },
      },
    ]);
  }

  function handleDeletePlan(plan: BiblePlan) {
    if (planBusy) return;
    const isActive = plan.id === activePlanId;
    const fallback = isActive ? selectFallbackActiveBiblePlan(plans, plan.id) : null;
    const planSummary = calculateBibleProgress(plan.completedChapters);
    const copy = buildDeleteBiblePlanCopy({
      name: plan.name,
      completedCount: plan.completedCount,
      completedBooks: planSummary.completedBooks,
      isActive,
      remainingActiveFallbackName: fallback?.name ?? null,
    });
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPlanBusy(true);
            try {
              await deletePlan(plan.id);
            } catch (err) {
              Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível excluir o plano.'));
            } finally {
              setPlanBusy(false);
            }
          })();
        },
      },
    ]);
  }

  async function runMarkWholeBook(book: BibleBook) {
    if (batchLockRef.current || !viewingPlan) return;
    const currentRead = completedMap[book.code] ?? [];
    const unread = computeUnreadChapters(book.chapters, currentRead);
    if (unread.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleWholeBook(book.code, true, viewingPlan.id);
      setUndoBar({
        kind: 'single',
        planId: viewingPlan.id,
        bookCode: book.code,
        chapters: unread,
        completed: false,
        message: `${unread.length} ${unread.length === 1 ? 'capítulo marcado' : 'capítulos marcados'} em ${book.namePt}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, `Não foi possível marcar ${book.namePt}.`));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function executeClearBook(planId: string, book: BibleBook, chaptersToClear: number[]) {
    if (batchLockRef.current || chaptersToClear.length === 0) return;

    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      const outcome = await toggleChapters(book.code, chaptersToClear, false, planId);
      setUndoBar({
        kind: 'single',
        planId,
        bookCode: book.code,
        chapters: chaptersToClear,
        completed: true,
        message: `${chaptersToClear.length} ${chaptersToClear.length === 1 ? 'capítulo desmarcado' : 'capítulos desmarcados'} em ${book.namePt}${outcome.status === 'queued' ? ' (pendente de envio)' : ''}.`,
      });
    } catch (err) {
      Alert.alert(
        'Erro',
        extractApiErrorMessage(err, `Não foi possível limpar os capítulos de ${book.namePt}.`),
      );
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  function handleClearBook(book: BibleBook) {
    if (batchLockRef.current || !viewingPlan) return;
    const chaptersToClear = [...(completedMap[book.code] ?? [])];
    if (chaptersToClear.length === 0) return;

    if (shouldConfirmClearBibleBook(chaptersToClear.length)) {
      const copy = buildClearBibleBookCopy({
        bookName: book.namePt,
        readCount: chaptersToClear.length,
        totalChapters: book.chapters,
        planName: viewingPlan.name,
      });
      Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
        { text: copy.cancelLabel, style: 'cancel' },
        {
          text: copy.confirmLabel,
          style: 'destructive',
          onPress: () => void executeClearBook(viewingPlan.id, book, chaptersToClear),
        },
      ]);
      return;
    }

    void executeClearBook(viewingPlan.id, book, chaptersToClear);
  }

  async function handleUndoBatch() {
    if (!undoBar || !viewingPlan || undoBar.planId !== viewingPlan.id || batchLockRef.current) {
      return;
    }
    batchLockRef.current = true;
    setBatchBusy(true);
    try {
      if (undoBar.kind === 'batch') {
        await toggleChaptersBatch(undoBar.items, undoBar.completed, undoBar.planId);
      } else {
        await toggleChapters(undoBar.bookCode, undoBar.chapters, undoBar.completed, undoBar.planId);
      }
      setUndoBar(null);
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível desfazer a alteração.'));
    } finally {
      batchLockRef.current = false;
      setBatchBusy(false);
    }
  }

  async function handleSingleChapterToggle(bookCode: string, chapter: number, completed: boolean) {
    if (batchLockRef.current || !viewingPlan) return;
    try {
      const outcome = await toggleChapters(bookCode, [chapter], completed, viewingPlan.id);
      if (outcome.status === 'queued') {
        setUndoBar({
          kind: 'single',
          planId: viewingPlan.id,
          bookCode,
          chapters: [chapter],
          completed: !completed,
          message: `Capítulo ${chapter} salvo na fila pendente (aguardando rede).`,
        });
      }
    } catch (err) {
      const message = extractApiErrorMessage(err, 'Não foi possível atualizar o capítulo.');
      Alert.alert('Erro ao salvar', message, [
        { text: 'Fechar', style: 'cancel' },
        {
          text: 'Tentar novamente',
          onPress: () => void handleSingleChapterToggle(bookCode, chapter, completed),
        },
      ]);
    }
  }

  function renderBook({ item }: { item: BibleBook }) {
    const readCount = (completedMap[item.code] ?? []).length;
    const isDone = readCount === item.chapters;
    const pct = Math.round((readCount / item.chapters) * 100);
    const tone = isDone ? 'success' : readCount > 0 ? 'secondary' : 'muted';

    return (
      <Pressable
        testID={'bible-book-' + item.code}
        onPress={() => {
          setHighlightedChapter(null);
          setSelectedBook(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${item.namePt}: ${readCount} de ${item.chapters} capítulos lidos`}
        accessibilityHint="Abre os capítulos"
        style={({ pressed }) => ({
          marginBottom: 10,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
          padding: 14,
          gap: 10,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View
                style={{
                  borderRadius: 6,
                  backgroundColor: colors.muted,
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: colors.mutedForeground,
                  }}
                >
                  {item.abbrPt}
                </Text>
              </View>
              <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                {item.namePt}
              </Text>
            </View>
            <Text style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 3 }}>
              {item.testament === 'OT' ? 'Antigo Testamento' : 'Novo Testamento'} ({item.division})
            </Text>
          </View>
          <Badge label={`${readCount}/${item.chapters} cap.`} tone={tone} />
        </View>

        <ProgressBar
          value={pct}
          label={`Progresso em ${item.namePt}`}
          valueText={`${readCount} de ${item.chapters} capítulos (${pct}%)`}
          tone={isDone ? 'success' : 'primary'}
          height={5}
        />
      </Pressable>
    );
  }

  const selectedReadCount = selectedBook ? (completedMap[selectedBook.code] ?? []).length : 0;
  const selectedPct = selectedBook
    ? Math.round((selectedReadCount / selectedBook.chapters) * 100)
    : 0;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 }}>
      <FlatList
        data={viewingPlan ? books : []}
        keyExtractor={(item) => item.code}
        renderItem={renderBook}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        ListHeaderComponent={
          <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
            <PageHeader title="Leitura bíblica" description="Almeida Revista e Corrigida" />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingRight: 8 }}
              >
                {plans.map((plan) => {
                  const isViewing = viewingPlan?.id === plan.id;
                  const isActive = plan.id === activePlanId;
                  const suffix = isActive
                    ? ' · Ativo'
                    : plan.status === 'archived'
                      ? ' · Arquivado'
                      : plan.status === 'completed'
                        ? ' · Concluído'
                        : '';
                  return (
                    <FilterChip
                      key={plan.id}
                      label={`${plan.name}${suffix}`}
                      active={isViewing}
                      onPress={() => setViewingPlanId(plan.id)}
                    />
                  );
                })}
              </ScrollView>

              <Button
                label={showPlanForm ? 'Fechar' : 'Novo plano'}
                testID="bible-new-plan"
                icon={showPlanForm ? 'close' : 'add'}
                variant={showPlanForm ? 'outline' : 'primary'}
                onPress={() => setShowPlanForm((prev) => !prev)}
              />
            </View>

            {queries.plans.status === 'error' ? (
              <Card style={{ gap: 8 }}>
                <Text style={{ fontSize: 12, color: colors.destructive }}>
                  {queries.plans.error ?? 'Não foi possível carregar os planos bíblicos da API.'}
                </Text>
                <Button
                  label="Tentar novamente"
                  variant="outline"
                  onPress={() => void retryPlans()}
                />
              </Card>
            ) : null}

            <SyncStatusCard compact />

            {showPlanForm ? (
              <Card style={{ gap: 10 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
                  Criar plano de leitura ({BIBLE_TRANSLATION.code})
                </Text>
                <InputField
                  placeholder="Nome do plano (ex: Leitura 2026)"
                  testID="bible-plan-title"
                  value={newPlanName}
                  onChangeText={setNewPlanName}
                />
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {(
                    [
                      { key: 'sequential', label: 'Sequencial' },
                      { key: 'chronological', label: 'Cronológico' },
                      { key: 'free', label: 'Livre' },
                    ] as const
                  ).map((item) => (
                    <FilterChip
                      key={item.key}
                      label={item.label}
                      active={newPlanType === item.key}
                      onPress={() => setNewPlanType(item.key)}
                    />
                  ))}
                </ScrollView>
                {newPlanType !== 'free' ? (
                  <View style={{ gap: 8 }}>
                    <InputField
                      label="Capítulos por dia (1–30)"
                      keyboardType="number-pad"
                      value={newChaptersPerDay}
                      onChangeText={setNewChaptersPerDay}
                    />
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 8 }}
                    >
                      {(
                        [
                          { key: 'daily', label: 'Todos os dias' },
                          { key: 'weekdays', label: 'Seg–Sex' },
                          { key: 'weekends', label: 'Fins de semana' },
                        ] as const
                      ).map((freq) => (
                        <FilterChip
                          key={freq.key}
                          label={freq.label}
                          active={newFrequency === freq.key}
                          onPress={() => setNewFrequency(freq.key)}
                        />
                      ))}
                    </ScrollView>
                  </View>
                ) : null}
                <Button
                  label={planBusy ? 'Criando...' : 'Criar plano'}
                  testID="bible-save-plan"
                  disabled={planBusy}
                  onPress={() => void handleCreatePlan()}
                />
              </Card>
            ) : null}

            {viewingPlan ? (
              <>
                <Card subtle style={{ gap: 12, borderColor: colors.input }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View
                      style={{
                        flex: 1,
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}
                      >
                        {viewingPlan.name}
                      </Text>
                      <Badge
                        label={
                          viewingPlan.id === activePlanId
                            ? 'Ativo'
                            : viewingPlan.status === 'archived'
                              ? 'Arquivado'
                              : viewingPlan.status === 'completed'
                                ? 'Concluído'
                                : 'Secundário'
                        }
                        tone={
                          viewingPlan.id === activePlanId
                            ? 'success'
                            : viewingPlan.status === 'archived'
                              ? 'muted'
                              : 'info'
                        }
                      />
                      <MobileItemSyncBadge state={getItemSyncState('bible_plan', viewingPlan.id)} />
                    </View>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: colors.primary,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {summary.percentage}% ({summary.completedChapters}/{summary.totalChapters}{' '}
                      cap.)
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                    {viewingPlan.id === activePlanId
                      ? `${BIBLE_TRANSLATION.name} — plano ativo no painel`
                      : viewingPlan.status === 'archived'
                        ? 'Plano arquivado — alterações aqui ficam apenas neste histórico.'
                        : 'Em consulta — marcar capítulos não altera o plano ativo atual.'}
                  </Text>
                  <ProgressBar
                    value={summary.percentage}
                    label={`Progresso do plano ${viewingPlan.name}`}
                    valueText={`${summary.completedChapters} de ${summary.totalChapters} capítulos (${summary.percentage}%)`}
                    tone="primary"
                  />

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
                    {viewingPlan.id !== activePlanId && viewingPlan.status !== 'archived' ? (
                      <Button
                        label="Definir como ativo"
                        icon="star-outline"
                        disabled={planBusy}
                        onPress={() => void handleActivatePlan(viewingPlan)}
                      />
                    ) : null}
                    {viewingPlan.status === 'archived' ? (
                      <Button
                        label="Restaurar"
                        icon="arrow-undo-outline"
                        variant="secondary"
                        disabled={planBusy}
                        onPress={() => void handleRestorePlan(viewingPlan)}
                      />
                    ) : (
                      <Button
                        label="Arquivar"
                        icon="archive-outline"
                        variant="outline"
                        disabled={planBusy}
                        onPress={() => handleArchivePlan(viewingPlan)}
                      />
                    )}
                    <Button
                      label="Excluir"
                      icon="trash-outline"
                      variant="destructive"
                      disabled={planBusy}
                      onPress={() => handleDeletePlan(viewingPlan)}
                    />
                  </View>
                </Card>

                {guidance ? (
                  <Card style={{ gap: 10 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Badge label={BIBLE_PLAN_TYPE_LABELS[viewingPlan.planType]} tone="muted" />
                      <Badge
                        label={
                          guidance.status === 'completed'
                            ? 'Concluído'
                            : guidance.status === 'paused'
                              ? 'Pausado'
                              : guidance.status === 'behind'
                                ? 'Em atraso'
                                : guidance.status === 'done_today' || guidance.status === 'ahead'
                                  ? 'Hoje concluído'
                                  : guidance.status === 'scheduled'
                                    ? 'Agendado'
                                    : guidance.status === 'free'
                                      ? 'Ritmo livre'
                                      : 'Em dia'
                        }
                        tone={
                          guidance.status === 'completed' ||
                          guidance.status === 'done_today' ||
                          guidance.status === 'ahead'
                            ? 'success'
                            : guidance.status === 'behind'
                              ? 'warning'
                              : guidance.status === 'paused'
                                ? 'muted'
                                : 'info'
                        }
                      />
                      {viewingPlan.planType !== 'free' || viewingPlan.schedule ? (
                        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                          {guidance.schedule.chaptersPerDay} cap./dia ·{' '}
                          {BIBLE_FREQUENCY_LABELS[guidance.schedule.frequency]}
                        </Text>
                      ) : null}
                    </View>

                    <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                      {guidance.status === 'completed'
                        ? 'Plano bíblico concluído'
                        : guidance.status === 'paused'
                          ? 'Leitura pausada'
                          : guidance.todaySummaryLabel
                            ? viewingPlan.planType === 'free' && !viewingPlan.schedule
                              ? `Sugestão: ${guidance.todaySummaryLabel}`
                              : `Leitura de hoje: ${guidance.todaySummaryLabel}`
                            : guidance.nextChapter
                              ? `Próxima leitura: ${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}`
                              : 'Leitura em dia'}
                    </Text>

                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      {guidance.status === 'completed'
                        ? 'Todos os 1.189 capítulos foram concluídos.'
                        : guidance.status === 'paused'
                          ? `Pausado em ${formatShortCivilDatePt(guidance.schedule.pausedAt ?? todayIso)}. Retome para ajustar o início.`
                          : guidance.status === 'behind'
                            ? `${guidance.behindChapters} cap. em atraso${guidance.estimatedEndDate ? ` · Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                            : guidance.nextChapter
                              ? `Próximo: ${guidance.nextChapter.book.namePt} ${guidance.nextChapter.chapter}${guidance.estimatedEndDate ? ` · Previsão: ${formatShortCivilDatePt(guidance.estimatedEndDate)}` : ''}.`
                              : ''}
                    </Text>

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {guidance.nextChapter ? (
                        <Button
                          label={`Abrir ${guidance.nextChapter.book.abbrPt} ${guidance.nextChapter.chapter}`}
                          icon="arrow-forward-outline"
                          variant="outline"
                          onPress={() => {
                            setHighlightedChapter(guidance.nextChapter!.chapter);
                            setSelectedBook(guidance.nextChapter!.book);
                          }}
                        />
                      ) : null}

                      {guidance.status === 'paused' ? (
                        <Button
                          label="Retomar"
                          icon="play-outline"
                          disabled={planBusy}
                          onPress={() =>
                            void handleSaveSchedule(
                              shiftScheduleForResume(guidance.schedule, todayIso),
                            )
                          }
                        />
                      ) : guidance.todayGroups.length > 0 && guidance.status !== 'completed' ? (
                        <Button
                          label={
                            batchBusy
                              ? 'Salvando...'
                              : `Concluir (${guidance.todayTargetCount} cap.)`
                          }
                          icon="checkmark-done-outline"
                          disabled={batchBusy}
                          onPress={() => void handleCompleteTodayBatch()}
                        />
                      ) : null}

                      <Button
                        label={showCalendarPanel ? 'Ocultar ritmo' : 'Calendário'}
                        icon="calendar-outline"
                        variant="secondary"
                        onPress={() => setShowCalendarPanel((prev) => !prev)}
                      />
                    </View>

                    {undoBar && undoBar.kind === 'batch' && undoBar.planId === viewingPlan.id ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSubtle,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                          {undoBar.message}
                        </Text>
                        <Button
                          label="Desfazer"
                          variant="secondary"
                          icon="arrow-undo-outline"
                          disabled={batchBusy}
                          onPress={() => void handleUndoBatch()}
                        />
                      </View>
                    ) : null}

                    {showCalendarPanel && activeScheduleDraft ? (
                      <View
                        style={{
                          gap: 10,
                          borderTopWidth: 1,
                          borderTopColor: colors.border,
                          paddingTop: 10,
                        }}
                      >
                        {guidance.upcomingDays.length > 0 ? (
                          <View style={{ gap: 6 }}>
                            <Text
                              style={{ fontSize: 12, fontWeight: '700', color: colors.foreground }}
                            >
                              Próximos dias
                            </Text>
                            <ScrollView
                              horizontal
                              showsHorizontalScrollIndicator={false}
                              contentContainerStyle={{ gap: 8 }}
                            >
                              {guidance.upcomingDays.map((day) => {
                                const firstGroup = day.groups[0];
                                const firstChapter = firstGroup?.chapters[0];
                                return (
                                  <Pressable
                                    key={day.date}
                                    accessibilityRole="button"
                                    accessibilityLabel={`Leitura de ${formatShortCivilDatePt(day.date)}: ${day.summaryLabel}`}
                                    onPress={() => {
                                      if (firstGroup && firstChapter) {
                                        setHighlightedChapter(firstChapter);
                                        setSelectedBook(firstGroup.book);
                                      }
                                    }}
                                    style={{
                                      borderRadius: 10,
                                      borderWidth: 1,
                                      borderColor: colors.border,
                                      backgroundColor: colors.surfaceSubtle,
                                      paddingHorizontal: 10,
                                      paddingVertical: 8,
                                      minWidth: 130,
                                      gap: 2,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 11,
                                        fontWeight: '700',
                                        color: colors.mutedForeground,
                                      }}
                                    >
                                      {day.date === todayIso
                                        ? `Hoje (${formatShortCivilDatePt(day.date)})`
                                        : formatShortCivilDatePt(day.date)}
                                    </Text>
                                    <Text
                                      numberOfLines={1}
                                      style={{
                                        fontSize: 12,
                                        fontWeight: '600',
                                        color: colors.foreground,
                                      }}
                                    >
                                      {day.summaryLabel}
                                    </Text>
                                  </Pressable>
                                );
                              })}
                            </ScrollView>
                          </View>
                        ) : null}

                        <InputField
                          label="Data de início (AAAA-MM-DD)"
                          value={activeScheduleDraft.startDate}
                          onChangeText={(text) =>
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: { ...activeScheduleDraft, startDate: text },
                            })
                          }
                        />
                        <InputField
                          label="Capítulos por dia (1–30)"
                          keyboardType="number-pad"
                          value={String(activeScheduleDraft.chaptersPerDay)}
                          onChangeText={(text) => {
                            const parsed = Math.max(1, Math.min(30, Number(text) || 1));
                            setScheduleDraft({
                              planId: viewingPlan.id,
                              schedule: { ...activeScheduleDraft, chaptersPerDay: parsed },
                            });
                          }}
                        />

                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 8 }}
                        >
                          {(
                            Object.entries(BIBLE_FREQUENCY_LABELS) as Array<
                              [BibleReadingFrequency, string]
                            >
                          ).map(([key, label]) => (
                            <FilterChip
                              key={key}
                              label={label}
                              active={activeScheduleDraft.frequency === key}
                              onPress={() =>
                                setScheduleDraft({
                                  planId: viewingPlan.id,
                                  schedule: {
                                    ...activeScheduleDraft,
                                    frequency: key,
                                    ...(key === 'custom'
                                      ? {
                                          daysOfWeek: activeScheduleDraft.daysOfWeek?.length
                                            ? activeScheduleDraft.daysOfWeek
                                            : [1, 2, 3, 4, 5],
                                        }
                                      : {}),
                                  },
                                })
                              }
                            />
                          ))}
                        </ScrollView>

                        {activeScheduleDraft.frequency === 'custom' ? (
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={{ gap: 6 }}
                          >
                            {BIBLE_WEEKDAY_OPTIONS.map((option) => {
                              const days = activeScheduleDraft.daysOfWeek ?? [1, 2, 3, 4, 5];
                              const active = days.includes(option.day);
                              return (
                                <FilterChip
                                  key={option.day}
                                  label={option.short}
                                  active={active}
                                  onPress={() => {
                                    const nextDays = active
                                      ? days.filter((d) => d !== option.day)
                                      : [...days, option.day].sort((a, b) => a - b);
                                    if (nextDays.length === 0) return;
                                    setScheduleDraft({
                                      planId: viewingPlan.id,
                                      schedule: { ...activeScheduleDraft, daysOfWeek: nextDays },
                                    });
                                  }}
                                />
                              );
                            })}
                          </ScrollView>
                        ) : null}

                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 8 }}
                        >
                          {(
                            Object.entries(BIBLE_CATCH_UP_LABELS) as Array<
                              [BibleCatchUpPolicy, string]
                            >
                          ).map(([key, label]) => (
                            <FilterChip
                              key={key}
                              label={label}
                              active={activeScheduleDraft.catchUpPolicy === key}
                              onPress={() =>
                                setScheduleDraft({
                                  planId: viewingPlan.id,
                                  schedule: { ...activeScheduleDraft, catchUpPolicy: key },
                                })
                              }
                            />
                          ))}
                        </ScrollView>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          <Button
                            label={planBusy ? 'Salvando...' : 'Salvar ritmo'}
                            disabled={planBusy}
                            onPress={() => void handleSaveSchedule(activeScheduleDraft)}
                          />
                          {activeScheduleDraft.pausedAt ? (
                            <Button
                              label="Retomar"
                              variant="outline"
                              disabled={planBusy}
                              onPress={() =>
                                void handleSaveSchedule(
                                  shiftScheduleForResume(activeScheduleDraft, todayIso),
                                )
                              }
                            />
                          ) : (
                            <Button
                              label="Pausar"
                              variant="outline"
                              disabled={planBusy}
                              onPress={() =>
                                void handleSaveSchedule({
                                  ...activeScheduleDraft,
                                  pausedAt: todayIso,
                                })
                              }
                            />
                          )}
                          {guidance.behindChapters > 0 ? (
                            <Button
                              label="Zerar atraso"
                              variant="outline"
                              disabled={planBusy}
                              onPress={() =>
                                void handleSaveSchedule(
                                  realignScheduleToToday(
                                    activeScheduleDraft,
                                    viewingPlan.completedCount,
                                    todayIso,
                                  ),
                                )
                              }
                            />
                          ) : null}
                        </View>
                      </View>
                    ) : null}
                  </Card>
                ) : null}

                <InputField
                  icon="search-outline"
                  placeholder="Buscar livro (ex: Salmos, João...)"
                  value={search}
                  onChangeText={setSearch}
                />

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {(
                    [
                      { key: 'ALL', label: 'Todos (66)' },
                      { key: 'OT', label: `AT (${summary.oldTestament.percentage}%)` },
                      { key: 'NT', label: `NT (${summary.newTestament.percentage}%)` },
                    ] as const
                  ).map((tab) => (
                    <FilterChip
                      key={tab.key}
                      label={tab.label}
                      active={filter === tab.key}
                      onPress={() => setFilter(tab.key)}
                    />
                  ))}
                </ScrollView>
              </>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          viewingPlan === null ? (
            queries.plans.status === 'loading' ? (
              <View style={{ gap: 12 }}>
                <SkeletonBox height={130} borderRadius={16} />
                <SkeletonBox height={90} borderRadius={16} />
              </View>
            ) : queries.plans.status === 'error' ? (
              <EmptyState
                icon="book-outline"
                title="Não foi possível carregar os planos"
                description={queries.plans.error ?? 'Tente novamente para sincronizar os planos.'}
                actionLabel="Tentar novamente"
                onAction={() => void retryPlans()}
              />
            ) : (
              <EmptyState
                icon="book-outline"
                title="Nenhum plano de leitura"
                description="Crie um plano para acompanhar seus capítulos lidos na Bíblia ARC."
                actionLabel="Criar primeiro plano"
                onAction={() => setShowPlanForm(true)}
              />
            )
          ) : (
            <EmptyState
              icon="book-outline"
              title="Nenhum livro encontrado"
              description="Ajuste sua busca ou o filtro de testamento."
              actionLabel="Limpar filtros"
              onAction={() => {
                setSearch('');
                setFilter('ALL');
              }}
            />
          )
        }
        ListFooterComponent={
          viewingPlan ? (
            <Card style={{ marginTop: 12, gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
                    Histórico mensal
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                    Consultado sob demanda para economizar dados.
                  </Text>
                </View>
                <Button
                  label={showMonthlyHistory ? 'Ocultar' : 'Ver mês'}
                  variant="outline"
                  onPress={() => {
                    const next = !showMonthlyHistory;
                    setShowMonthlyHistory(next);
                    if (next) {
                      void ensureActivityLoaded(viewingPlan.id);
                    }
                  }}
                />
              </View>
              {showMonthlyHistory ? (
                queries.activity.status === 'loading' ? (
                  <SkeletonBox height={44} borderRadius={10} />
                ) : queries.activity.status === 'error' ? (
                  <View style={{ gap: 8 }}>
                    <Text style={{ fontSize: 12, color: colors.destructive }}>
                      {queries.activity.error ?? 'Não foi possível carregar o histórico mensal.'}
                    </Text>
                    <Button
                      label="Tentar novamente"
                      variant="outline"
                      onPress={() => void ensureActivityLoaded(viewingPlan.id)}
                    />
                  </View>
                ) : activity && Object.keys(activity.days).length > 0 ? (
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {activity.totalChaptersInMonth} capítulos lidos em {activity.month} · Sequência
                    atual: {activity.currentStreakDays} dias (recorde: {activity.longestStreakDays}{' '}
                    dias)
                  </Text>
                ) : (
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    Nenhuma leitura registrada neste mês para o plano selecionado.
                  </Text>
                )
              ) : null}
            </Card>
          ) : null
        }
      />

      <Modal
        visible={selectedBook !== null}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedBook(null)}
      >
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: colors.overlay }}>
          {selectedBook ? (
            <View
              accessibilityViewIsModal
              style={{
                maxHeight: '82%',
                borderTopLeftRadius: 24,
                borderTopRightRadius: 24,
                backgroundColor: colors.card,
                borderTopWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: 20,
                paddingBottom: 28,
                paddingTop: 12,
              }}
            >
              <View
                style={{
                  alignSelf: 'center',
                  height: 4,
                  width: 40,
                  borderRadius: 9999,
                  backgroundColor: colors.border,
                  marginBottom: 14,
                }}
              />

              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: 12,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <View
                    style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}
                  >
                    <Text
                      accessibilityRole="header"
                      style={{ fontSize: 20, fontWeight: '700', color: colors.foreground }}
                    >
                      {selectedBook.namePt}
                    </Text>
                    <Badge label={selectedBook.abbrPt} tone="muted" />
                    <Badge
                      label={selectedBook.testament === 'OT' ? 'AT' : 'NT'}
                      tone={selectedBook.testament === 'OT' ? 'secondary' : 'info'}
                    />
                  </View>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {selectedBook.division} — {selectedReadCount} de {selectedBook.chapters}{' '}
                    capítulos ({selectedPct}%)
                  </Text>
                </View>

                <Pressable
                  testID="bible-close-chapters"
                  onPress={() => setSelectedBook(null)}
                  accessibilityRole="button"
                  accessibilityLabel="Fechar capítulos"
                  style={{
                    height: 44,
                    width: 44,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.muted,
                  }}
                >
                  <Ionicons name="close" size={18} color={colors.foreground} />
                </Pressable>
              </View>

              <ProgressBar
                value={selectedPct}
                label={`Progresso em ${selectedBook.namePt}`}
                valueText={`${selectedReadCount} de ${selectedBook.chapters} capítulos (${selectedPct}%)`}
                tone={selectedReadCount === selectedBook.chapters ? 'success' : 'primary'}
                height={6}
              />

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 16 }}>
                <Button
                  label="Marcar livro inteiro"
                  icon="checkmark-done-outline"
                  disabled={batchBusy || selectedReadCount === selectedBook.chapters}
                  onPress={() => void runMarkWholeBook(selectedBook)}
                />
                <Button
                  label="Limpar"
                  variant="outline"
                  icon="refresh-outline"
                  disabled={batchBusy || selectedReadCount === 0}
                  onPress={() => handleClearBook(selectedBook)}
                />
              </View>

              {undoBar &&
              undoBar.kind === 'single' &&
              viewingPlan &&
              undoBar.planId === viewingPlan.id &&
              undoBar.bookCode === selectedBook.code ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    marginBottom: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 12, color: colors.foreground }}>
                    {undoBar.message}
                  </Text>
                  <Button
                    label="Desfazer"
                    variant="secondary"
                    icon="arrow-undo-outline"
                    disabled={batchBusy}
                    onPress={() => void handleUndoBatch()}
                  />
                </View>
              ) : null}

              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 12 }}>
                  {Array.from({ length: selectedBook.chapters }, (_, idx) => idx + 1).map(
                    (chapter) => {
                      const isRead = (completedMap[selectedBook.code] ?? []).includes(chapter);
                      const isHighlighted = highlightedChapter === chapter;
                      return (
                        <Pressable
                          key={chapter}
                          testID={'bible-chapter-' + chapter}
                          disabled={batchBusy}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: isRead, disabled: batchBusy }}
                          accessibilityLabel={getChapterButtonLabel(selectedBook.namePt, chapter)}
                          onPress={() =>
                            void handleSingleChapterToggle(selectedBook.code, chapter, !isRead)
                          }
                          style={({ pressed }) => ({
                            height: 44,
                            width: '14.6%',
                            minWidth: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 10,
                            borderWidth: isHighlighted ? 2 : 1,
                            borderColor: isHighlighted
                              ? colors.ring
                              : isRead
                                ? colors.primary
                                : colors.border,
                            backgroundColor: isRead ? colors.primary : colors.surfaceSubtle,
                            opacity: pressed ? 0.8 : 1,
                          })}
                        >
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: '700',
                              fontVariant: ['tabular-nums'],
                              color: isRead ? colors.primaryForeground : colors.foreground,
                            }}
                          >
                            {chapter}
                          </Text>
                        </Pressable>
                      );
                    },
                  )}
                </View>
              </ScrollView>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}
