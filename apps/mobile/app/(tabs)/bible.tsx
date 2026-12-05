import {
  BIBLE_TRANSLATION,
  type BibleBook,
  buildArchiveBiblePlanCopy,
  buildClearBibleBookCopy,
  buildDeleteBiblePlanCopy,
  calculateBibleProgress,
  computeUnreadChapters,
  createBiblePlanSchema,
  extractApiErrorMessage,
  getChapterButtonLabel,
  resolveViewingBiblePlanId,
  searchBibleBooks,
  selectFallbackActiveBiblePlan,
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
    activity,
    queries,
    ensurePlansLoaded,
    ensureActivityLoaded,
    retryPlans,
    getItemSyncState,
    setActivePlan,
    createPlan,
    archivePlan,
    unarchivePlan,
    deletePlan,
    toggleChapters,
    toggleWholeBook,
  } = useBookselfMobile();

  useEffect(() => {
    void ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const [showMonthlyHistory, setShowMonthlyHistory] = useState(false);
  const { colors } = useMobileTheme();
  const [filter, setFilter] = useState<Filter>('ALL');
  const [search, setSearch] = useState('');
  const [viewingPlanId, setViewingPlanId] = useState<string | null>(null);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [newPlanName, setNewPlanName] = useState('');
  const [newPlanType, setNewPlanType] = useState<PlanStyle>('sequential');
  const [planBusy, setPlanBusy] = useState(false);
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
  const [batchBusy, setBatchBusy] = useState(false);
  const [undoBar, setUndoBar] = useState<{
    planId: string;
    bookCode: string;
    chapters: number[];
    completed: boolean;
    message: string;
  } | null>(null);
  const batchLockRef = useRef(false);

  const effectiveViewingPlanId = useMemo(
    () => resolveViewingBiblePlanId(plans, viewingPlanId, activePlanId),
    [activePlanId, plans, viewingPlanId],
  );
  const viewingPlan = useMemo(
    () => plans.find((plan) => plan.id === effectiveViewingPlanId) ?? null,
    [effectiveViewingPlanId, plans],
  );

  const completedMap = useMemo(() => viewingPlan?.completedChapters ?? {}, [viewingPlan]);
  const summary = useMemo(() => calculateBibleProgress(completedMap), [completedMap]);

  const books = useMemo(() => searchBibleBooks(search, filter), [filter, search]);

  async function handleCreatePlan() {
    if (planBusy) return;
    const parsed = createBiblePlanSchema.safeParse({
      name: newPlanName,
      planType: newPlanType,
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
      await toggleChapters(undoBar.bookCode, undoBar.chapters, undoBar.completed, undoBar.planId);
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
        onPress={() => setSelectedBook(item)}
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
      <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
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
            label={showPlanForm ? 'Fechar' : 'Novo'}
            icon={showPlanForm ? 'close' : 'add'}
            variant="outline"
            onPress={() => setShowPlanForm((prev) => !prev)}
          />
        </View>

        {queries.plans.status === 'error' ? (
          <Card style={{ gap: 8 }}>
            <Text style={{ fontSize: 12, color: colors.destructive }}>
              {queries.plans.error ?? 'Não foi possível carregar os planos bíblicos da API.'}
            </Text>
            <Button label="Tentar novamente" variant="outline" onPress={() => void retryPlans()} />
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
            <Button
              label={planBusy ? 'Criando...' : 'Criar plano'}
              disabled={planBusy}
              onPress={() => void handleCreatePlan()}
            />
          </Card>
        ) : null}

        {viewingPlan ? (
          <>
            <Card style={{ gap: 10 }}>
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
                  {summary.percentage}% ({summary.completedChapters}/{summary.totalChapters} cap.)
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

      {viewingPlan === null ? (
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
        <FlatList
          data={books}
          keyExtractor={(item) => item.code}
          renderItem={renderBook}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 24 }}
          ListFooterComponent={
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
          }
          ListEmptyComponent={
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
          }
        />
      )}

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
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 20, fontWeight: '700', color: colors.foreground }}>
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
                      return (
                        <Pressable
                          key={chapter}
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
                            borderWidth: 1,
                            borderColor: isRead ? colors.primary : colors.border,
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
