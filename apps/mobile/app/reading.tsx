import {
  buildDeleteReadingSessionCopy,
  createReadingSessionSchema,
  extractApiErrorMessage,
  formatReadingGoalSummary,
  getReadingPeriodPreset,
  READING_GOAL_METRIC_LABELS,
  READING_GOAL_PERIOD_LABELS,
  READING_PERIOD_PRESET_LABELS,
  READING_SESSION_KIND_LABELS,
  READING_SESSION_SOURCE_LABELS,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  type ReadingPeriodPresetKey,
  type ReadingSessionKind,
  upsertReadingGoalSchema,
} from '@bookself/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MobileItemSyncBadge } from '../src/components/sync-status-card';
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
} from '../src/components/ui';
import { type ReadingSession, useBookselfMobile } from '../src/lib/bookself-context';
import { useMobileTheme } from '../src/lib/theme-provider';

const KIND_TONE: Record<ReadingSessionKind, 'primary' | 'info' | 'warning' | 'muted'> = {
  reading: 'primary',
  reread: 'info',
  correction: 'warning',
  edition_change: 'muted',
};

function formatDeltaText(delta: number, unit: string): string {
  const sign = delta > 0 ? '+' : '';
  return `${sign}${delta} ${unit} vs período anterior`;
}

export default function ReadingScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ bookId?: string }>();
  const initialBookId = typeof params.bookId === 'string' ? params.bookId : '';

  const { top, bottom } = useSafeAreaInsets();
  const { colors } = useMobileTheme();

  const {
    books,
    readingSessions,
    readingFilter,
    readingSessionsHasMore,
    readingSessionsLoading,
    readingSessionsLoadingMore,
    readingSessionsError,
    readingSummary,
    readingGoal,
    ensureBooksLoaded,
    ensureReadingLoaded,
    setReadingFilter,
    loadMoreReadingSessions,
    retryReading,
    logReadingSession,
    deleteReadingSession,
    saveReadingGoal,
    getItemSyncState,
  } = useBookselfMobile();

  useEffect(() => {
    void ensureBooksLoaded();
    void ensureReadingLoaded();
  }, [ensureBooksLoaded, ensureReadingLoaded]);

  const todayStr = readingSummary?.today ?? new Date().toISOString().slice(0, 10);

  const [showForm, setShowForm] = useState(Boolean(initialBookId));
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
    for (const preset of ['7d', '28d', 'month', '90d'] as const) {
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
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        style: 'destructive',
        onPress: () => {
          void deleteReadingSession(item.id, revertOnDelete)
            .then(() => setBanner({ tone: 'success', message: 'Registro removido.' }))
            .catch((err) =>
              setBanner({
                tone: 'destructive',
                message: extractApiErrorMessage(err, 'Falha ao remover registro.'),
              }),
            );
        },
      },
    ]);
  }

  const period = readingSummary?.period;
  const previous = readingSummary?.previousPeriod;
  const goalProgress = readingSummary?.goal;

  function renderSession({ item }: { item: ReadingSession }) {
    const deltaText =
      item.kind === 'edition_change'
        ? `Edição ${item.fromTotalPages ?? '?'}→${item.toTotalPages ?? '?'}`
        : `${item.amount > 0 ? `+${item.amount}` : item.amount} pág.`;
    return (
      <Card style={{ marginBottom: 10, gap: 8 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              {item.bookTitle}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Badge label={READING_SESSION_KIND_LABELS[item.kind]} tone={KIND_TONE[item.kind]} />
              <Badge label={READING_SESSION_SOURCE_LABELS[item.source]} tone="muted" />
              {item.completedBook ? <Badge label="Concluído" tone="success" /> : null}
              <MobileItemSyncBadge state={getItemSyncState('reading_session', item.id)} />
            </View>
          </View>
          <Button
            label="Remover"
            variant="ghost"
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

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: top,
        paddingHorizontal: 20,
      }}
    >
      <FlatList
        data={readingSessions}
        keyExtractor={(item) => item.id}
        renderItem={renderSession}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 + bottom }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={
          <View style={{ paddingTop: 12, gap: 12, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Button
                label="Voltar"
                variant="outline"
                icon="arrow-back"
                onPress={() => router.back()}
              />
            </View>

            <PageHeader
              title="Sessões e metas"
              description="Histórico paginado, evolução semanal e metas de leitura."
              action={
                <Button
                  label={showForm ? 'Fechar registro' : 'Registrar sessão'}
                  icon={showForm ? 'close' : 'add'}
                  variant={showForm ? 'outline' : 'primary'}
                  onPress={() => setShowForm((prev) => !prev)}
                />
              }
            />

            {banner ? (
              <Card style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color:
                        banner.tone === 'destructive'
                          ? colors.destructive
                          : banner.tone === 'warning'
                            ? colors.warningForeground
                            : colors.successForeground,
                    }}
                  >
                    {banner.message}
                  </Text>
                  <Button label="Fechar" variant="ghost" onPress={() => setBanner(null)} />
                </View>
              </Card>
            ) : null}

            {/* Goal Card */}
            <Card style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                    Meta de leitura
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {goalProgress
                      ? formatReadingGoalSummary(goalProgress.goal)
                      : 'Configure sua meta diária, semanal ou mensal.'}
                  </Text>
                </View>
                <Button
                  label={showGoalEditor ? 'Cancelar' : readingGoal ? 'Editar' : 'Definir'}
                  variant="outline"
                  onPress={() => setShowGoalEditor((prev) => !prev)}
                />
              </View>

              {goalProgress ? (
                <View style={{ gap: 6 }}>
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.foreground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {goalProgress.current} de {goalProgress.target} ({goalProgress.percentage}%) ·{' '}
                    {goalProgress.achieved ? 'Atingida' : `Faltam ${goalProgress.remaining}`}
                  </Text>
                  <ProgressBar
                    value={goalProgress.percentage}
                    label="Progresso da meta de leitura"
                    valueText={`${goalProgress.current} de ${goalProgress.target}`}
                    tone={goalProgress.achieved ? 'success' : 'primary'}
                  />
                </View>
              ) : null}

              {showGoalEditor ? (
                <View style={{ gap: 10, paddingTop: 6 }}>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {(['pages', 'sessions', 'books_completed'] as const).map((m) => (
                      <FilterChip
                        key={m}
                        label={READING_GOAL_METRIC_LABELS[m]}
                        active={goalMetric === m}
                        onPress={() => setGoalMetric(m)}
                      />
                    ))}
                  </ScrollView>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8 }}
                  >
                    {(['daily', 'weekly', 'monthly'] as const).map((p) => (
                      <FilterChip
                        key={p}
                        label={READING_GOAL_PERIOD_LABELS[p]}
                        active={goalPeriod === p}
                        onPress={() => setGoalPeriod(p)}
                      />
                    ))}
                  </ScrollView>
                  <InputField
                    label="Alvo"
                    keyboardType="numeric"
                    value={goalTarget}
                    onChangeText={setGoalTarget}
                  />
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text style={{ fontSize: 13, color: colors.foreground }}>Meta ativa</Text>
                    <Switch value={goalActive} onValueChange={setGoalActive} />
                  </View>
                  {goalError ? (
                    <Text style={{ fontSize: 12, color: colors.destructive }}>{goalError}</Text>
                  ) : null}
                  <Button
                    label={savingGoal ? 'Salvando...' : 'Salvar meta'}
                    disabled={savingGoal}
                    onPress={() => void handleSaveGoal()}
                  />
                </View>
              ) : null}
            </Card>

            {/* Register Session Form */}
            {showForm ? (
              <Card style={{ gap: 10 }}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                  Registrar evento de leitura
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {books.map((b) => (
                    <FilterChip
                      key={b.id}
                      label={b.title}
                      active={selectedBookId === b.id}
                      onPress={() => setSelectedBookId(b.id)}
                    />
                  ))}
                </ScrollView>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8 }}
                >
                  {(['reading', 'reread', 'correction', 'edition_change'] as const).map((k) => (
                    <FilterChip
                      key={k}
                      label={READING_SESSION_KIND_LABELS[k]}
                      active={kind === k}
                      onPress={() => setKind(k)}
                    />
                  ))}
                </ScrollView>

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
                <InputField
                  label="Observação (opcional)"
                  value={noteInput}
                  onChangeText={setNoteInput}
                />
                {kind !== 'edition_change' ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <Text style={{ fontSize: 12, color: colors.foreground }}>
                      Atualizar página do livro
                    </Text>
                    <Switch value={syncBookProgress} onValueChange={setSyncBookProgress} />
                  </View>
                ) : null}
                {formError ? (
                  <Text style={{ fontSize: 12, color: colors.destructive }}>{formError}</Text>
                ) : null}
                <Button
                  label={savingSession ? 'Salvando...' : 'Salvar registro'}
                  disabled={savingSession}
                  onPress={() => void handleCreateSession()}
                />
              </Card>
            ) : null}

            {/* Filters */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {(['7d', '28d', 'month', '90d'] as const).map((preset) => (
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
            </ScrollView>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              <FilterChip
                label="Todos os livros"
                active={readingFilter.bookId === ''}
                onPress={() => setReadingFilter({ bookId: '' })}
              />
              {books.map((b) => (
                <FilterChip
                  key={b.id}
                  label={b.title}
                  active={readingFilter.bookId === b.id}
                  onPress={() => setReadingFilter({ bookId: b.id })}
                />
              ))}
            </ScrollView>

            {/* Period KPIs + Weekly Evolution */}
            <Card style={{ gap: 8 }}>
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.foreground }}>
                Resumo do período ({readingFilter.from} a {readingFilter.to})
              </Text>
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
                    tone={week.pagesRead < 0 ? 'warning' : 'primary'}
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

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Reverter página ao excluir
              </Text>
              <Switch value={revertOnDelete} onValueChange={setRevertOnDelete} />
            </View>

            {readingSessionsError ? (
              <Card style={{ gap: 8 }}>
                <Text style={{ fontSize: 12, color: colors.destructive }}>
                  {readingSessionsError}
                </Text>
                <Button label="Tentar novamente" variant="outline" onPress={retryReading} />
              </Card>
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
              description="Registre uma sessão manual ou avance as páginas de um livro."
              actionLabel="Registrar sessão"
              onAction={() => setShowForm(true)}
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
          ) : null
        }
      />
    </View>
  );
}
