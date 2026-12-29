import {
  buildBibleReadingGuidance,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  combineDashboardStreaks,
  deriveAchievements,
  extractApiErrorMessage,
  findNextUnreadChapterForPlan,
  formatBibleReadingBatchLabel,
  SyncMutationError,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MobileCover } from '../../src/components/mobile-cover';
import { SyncStatusCard } from '../../src/components/sync-status-card';
import {
  AlertBanner,
  Button,
  Card,
  PageHeader,
  ProgressBar,
  ScreenScrollView,
  SkeletonBox,
} from '../../src/components/ui';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

function formatTodayDateLabel(todayIso?: string): string {
  const baseDate = todayIso ? new Date(`${todayIso}T12:00:00Z`) : new Date();
  if (Number.isNaN(baseDate.getTime())) {
    return '';
  }
  const formatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: todayIso ? 'UTC' : undefined,
  }).format(baseDate);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export default function HomeTabScreen() {
  const router = useRouter();
  const {
    activePlan,
    bibleSummary,
    booksSummary,
    mediaSummary,
    recentBooks,
    collections,
    queries,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    advancePages,
    toggleChaptersBatch,
    retryDashboard,
    retryRecentBooks,
  } = useBookselfMobile();
  const { colors, showHomeStreak, scaleFont, scaleLineHeight } = useMobileTheme();

  const [pendingBookId, setPendingBookId] = useState<string | null>(null);
  const [pendingBibleDone, setPendingBibleDone] = useState(false);
  const [markedGroupKeys, setMarkedGroupKeys] = useState<Set<string>>(() => new Set());
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    void ensureDashboardLoaded();
  }, [ensureDashboardLoaded]);

  useEffect(() => {
    if (bibleSummary?.activePlanId) {
      void ensurePlansLoaded();
    }
  }, [bibleSummary?.activePlanId, ensurePlansLoaded]);

  const summaryLoading =
    queries.summary.status === 'loading' && !bibleSummary && !booksSummary && !mediaSummary;
  const summaryRefreshing =
    queries.summary.status === 'loading' && Boolean(bibleSummary || booksSummary || mediaSummary);
  const summaryError = queries.summary.status === 'error' ? queries.summary.error : null;

  const biblePlanLoading =
    Boolean(bibleSummary?.activePlanId) && !activePlan && queries.plans.status === 'loading';

  const recentBooksLoading = queries.recentBooks.status === 'loading' && recentBooks.length === 0;
  const recentBooksError =
    queries.recentBooks.status === 'error' ? queries.recentBooks.error : null;

  const bibleProgress = useMemo(
    () => calculateBibleSummaryMetrics(bibleSummary, activePlan),
    [activePlan, bibleSummary],
  );

  const combinedStreak = useMemo(
    () => combineDashboardStreaks(bibleSummary, bibleSummary?.today),
    [bibleSummary],
  );

  const achievementsOverview = useMemo(
    () =>
      deriveAchievements({
        books: booksSummary,
        media: mediaSummary,
        bible: bibleSummary,
        activePlanCompletedChapters: activePlan?.completedChapters,
        collectionsCount: collections.length,
      }),
    [activePlan?.completedChapters, bibleSummary, booksSummary, collections.length, mediaSummary],
  );

  const booksStats = useMemo(
    () => ({
      total: booksSummary?.total ?? 0,
      reading: booksSummary?.inProgress ?? 0,
      completed: booksSummary?.completed ?? 0,
    }),
    [booksSummary],
  );

  const mediaStats = useMemo(
    () => ({
      total: mediaSummary?.total ?? 0,
    }),
    [mediaSummary],
  );

  const headerDateLabel = useMemo(
    () => formatTodayDateLabel(bibleSummary?.today),
    [bibleSummary?.today],
  );

  const readingNowBooks = useMemo(
    () => recentBooks.filter((book) => book.status === 'in_progress').slice(0, 3),
    [recentBooks],
  );

  const bibleGuidance = useMemo(() => {
    if (!activePlan) return null;
    return buildBibleReadingGuidance(activePlan, bibleSummary?.today ?? combinedStreak.today);
  }, [activePlan, bibleSummary?.today, combinedStreak.today]);

  const bibleNextChapter = useMemo(() => {
    if (!activePlan) return null;
    return findNextUnreadChapterForPlan(
      activePlan.completedChapters,
      activePlan.planType,
      activePlan.lastRead,
    );
  }, [activePlan]);

  const bibleTodayGroups = useMemo(() => {
    if (!bibleGuidance) return [];
    if (bibleGuidance.todayGroups.length > 0) {
      return bibleGuidance.todayGroups.map((group) => ({
        bookCode: group.bookCode,
        chapters: group.chapters,
      }));
    }
    if (bibleNextChapter) {
      return [{ bookCode: bibleNextChapter.bookCode, chapters: [bibleNextChapter.chapter] }];
    }
    return [];
  }, [bibleGuidance, bibleNextChapter]);

  const bibleTodayLabel = useMemo(() => {
    if (!bibleGuidance) return null;
    if (bibleGuidance.todaySummaryLabel) return bibleGuidance.todaySummaryLabel;
    if (bibleGuidance.todayGroups.length > 0) {
      return formatBibleReadingBatchLabel(bibleGuidance.todayGroups);
    }
    if (bibleNextChapter) {
      return `${bibleNextChapter.book.namePt} ${bibleNextChapter.chapter}`;
    }
    return null;
  }, [bibleGuidance, bibleNextChapter]);

  const bibleTodayGroupKey = useMemo(() => {
    if (!activePlan) return '';
    const today = bibleSummary?.today ?? combinedStreak.today ?? '';
    return `${activePlan.id}:${today}:${bibleTodayGroups
      .map((g) => `${g.bookCode}:${g.chapters.join(',')}`)
      .join('|')}`;
  }, [activePlan, bibleSummary?.today, bibleTodayGroups, combinedStreak.today]);

  useEffect(() => {
    setMarkedGroupKeys(new Set());
  }, [activePlan?.id, bibleSummary?.today]);

  const isBibleDoneToday =
    (bibleTodayGroupKey.length > 0 && markedGroupKeys.has(bibleTodayGroupKey)) ||
    bibleGuidance?.status === 'done_today' ||
    bibleGuidance?.status === 'completed';

  async function handleAdvanceBook(bookId: string, title: string) {
    if (pendingBookId) return;
    setPendingBookId(bookId);
    setFeedback(null);
    try {
      const outcome = await advancePages(bookId, 10);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `+10 págs em "${title}" salvas offline.`
            : `+10 págs registradas em "${title}".`,
      });
    } catch (error) {
      const message =
        error instanceof SyncMutationError
          ? error.message
          : extractApiErrorMessage(error, 'Não foi possível avançar a leitura.');
      setFeedback({ tone: 'error', message });
    } finally {
      setPendingBookId(null);
    }
  }

  async function handleCompleteBibleToday() {
    if (!activePlan || bibleTodayGroups.length === 0 || pendingBibleDone || isBibleDoneToday) {
      return;
    }
    setPendingBibleDone(true);
    setFeedback(null);
    try {
      const outcome = await toggleChaptersBatch(bibleTodayGroups, true, activePlan.id);
      if (bibleTodayGroupKey) {
        setMarkedGroupKeys((prev) => {
          const next = new Set(prev);
          next.add(bibleTodayGroupKey);
          return next;
        });
      }
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Leitura bíblica de hoje salva offline.'
            : 'Leitura bíblica de hoje concluída.',
      });
    } catch (error) {
      const message =
        error instanceof SyncMutationError
          ? error.message
          : extractApiErrorMessage(error, 'Não foi possível marcar a leitura bíblica.');
      setFeedback({ tone: 'error', message });
    } finally {
      setPendingBibleDone(false);
    }
  }

  return (
    <ScreenScrollView
      refreshing={summaryRefreshing}
      onRefresh={() => {
        void retryDashboard();
      }}
      contentContainerStyle={{ gap: 20 }}
    >
      <PageHeader
        eyebrow={headerDateLabel || undefined}
        title="Sua biblioteca"
        action={
          <>
            {showHomeStreak ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Sequência: ${combinedStreak.currentStreakDays} dias. Abrir conquistas`}
                onPress={() => router.push('/achievements' as unknown as Href)}
                hitSlop={4}
                style={({ pressed }) => ({
                  height: 36,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  borderRadius: 9999,
                  backgroundColor:
                    combinedStreak.currentStreakDays > 0
                      ? colors.warningSubtle
                      : colors.surfaceSubtle,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <Ionicons
                  name="flame"
                  size={15}
                  color={
                    combinedStreak.currentStreakDays > 0 ? colors.warning : colors.mutedForeground
                  }
                />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: '600',
                    color:
                      combinedStreak.currentStreakDays > 0
                        ? colors.warningForeground
                        : colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {combinedStreak.currentStreakDays}d
                </Text>
              </Pressable>
            ) : null}
            <Button
              accessibilityLabel="Novo livro"
              icon="add"
              size="icon"
              variant="primary"
              onPress={() => router.navigate('/books?new=1' as unknown as Href)}
              style={{ borderRadius: 9999 }}
            />
          </>
        }
      />

      <SyncStatusCard compact />

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          title={feedback.tone === 'error' ? 'Erro na ação' : 'Atualizado'}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {summaryError ? (
        <AlertBanner
          tone="error"
          title="Erro ao carregar o resumo"
          message={summaryError}
          actionLabel="Tentar novamente"
          onAction={() => void retryDashboard()}
        />
      ) : null}

      {/* Focal Hero Card: Today's Bible Reading */}
      <View
        style={{
          borderRadius: 20,
          backgroundColor: colors.feature,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          padding: 18,
          gap: 14,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <View
              style={{
                width: 30,
                height: 30,
                borderRadius: 9,
                backgroundColor: 'rgba(255,255,255,0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="book-outline" size={16} color={colors.featureAccent} />
            </View>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={{
                flex: 1,
                fontSize: scaleFont(16),
                fontWeight: '600',
                color: colors.featureForeground,
              }}
            >
              Leitura bíblica de hoje
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir plano bíblico"
            onPress={() => router.navigate('/bible')}
            hitSlop={8}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Text style={{ fontSize: 13, fontWeight: '500', color: colors.featureMuted }}>
              Abrir
            </Text>
          </Pressable>
        </View>

        {biblePlanLoading ? (
          <View style={{ gap: 10 }}>
            <SkeletonBox width="55%" height={14} borderRadius={4} />
            <SkeletonBox width="100%" height={6} borderRadius={9999} />
            <SkeletonBox width="100%" height={44} borderRadius={12} />
          </View>
        ) : activePlan ? (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontSize: scaleFont(14),
                    fontWeight: '500',
                    color: colors.featureMuted,
                  }}
                >
                  {activePlan.name}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: colors.featureAccent,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.percentage}% · {bibleProgress.completedChapters}/
                  {TOTAL_BIBLE_CHAPTERS}
                </Text>
              </View>
              <ProgressBar
                value={bibleProgress.percentage}
                label={`Progresso de ${activePlan.name}`}
                valueText={`${bibleProgress.percentage}%`}
                tone="feature"
                height={6}
              />
            </View>

            {bibleGuidance?.status === 'paused' ? (
              <Text style={{ fontSize: 13, lineHeight: 19, color: colors.featureMuted }}>
                Plano pausado. Retome o cronograma na aba Bíblia para continuar.
              </Text>
            ) : bibleGuidance?.status === 'scheduled' ? (
              <Text style={{ fontSize: 13, lineHeight: 19, color: colors.featureMuted }}>
                {bibleGuidance.schedule.startDate
                  ? `Agendado para começar em ${bibleGuidance.schedule.startDate}.`
                  : 'Agendado para iniciar em breve.'}
              </Text>
            ) : isBibleDoneToday ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: 12,
                  backgroundColor: 'rgba(255,255,255,0.1)',
                  paddingHorizontal: 12,
                  paddingVertical: 11,
                }}
              >
                <Ionicons name="checkmark-circle" size={18} color={colors.featureAccent} />
                <Text
                  style={{
                    fontSize: scaleFont(14),
                    fontWeight: '600',
                    color: colors.featureForeground,
                  }}
                >
                  {bibleGuidance?.status === 'completed'
                    ? 'Plano bíblico concluído'
                    : 'Leitura de hoje concluída'}
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {bibleGuidance && bibleGuidance.todayGroups.length > 0 ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {bibleGuidance.todayGroups.map((group) => (
                      <View
                        key={`${group.bookCode}-${group.chapters.join(',')}`}
                        style={{
                          borderRadius: 9999,
                          backgroundColor: 'rgba(255,255,255,0.12)',
                          paddingHorizontal: 12,
                          paddingVertical: 6,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: '600',
                            color: colors.featureForeground,
                          }}
                        >
                          {formatBibleReadingBatchLabel([group])}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : bibleTodayLabel ? (
                  <Text
                    style={{
                      fontSize: scaleFont(18),
                      lineHeight: scaleLineHeight(24),
                      fontWeight: '600',
                      color: colors.featureForeground,
                    }}
                  >
                    {bibleTodayLabel}
                  </Text>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    pendingBibleDone ? 'Salvando leitura bíblica' : 'Marcar como lido'
                  }
                  disabled={pendingBibleDone || bibleTodayGroups.length === 0}
                  onPress={() => void handleCompleteBibleToday()}
                  style={({ pressed }) => ({
                    minHeight: 44,
                    borderRadius: 12,
                    backgroundColor: colors.featureForeground,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    opacity:
                      pendingBibleDone || bibleTodayGroups.length === 0 ? 0.5 : pressed ? 0.85 : 1,
                  })}
                >
                  <Ionicons name="checkmark" size={18} color={colors.feature} />
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.feature }}>
                    {pendingBibleDone ? 'Salvando...' : 'Marcar como lido'}
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            <Text
              style={{
                fontSize: scaleFont(14),
                lineHeight: scaleLineHeight(20),
                color: colors.featureMuted,
              }}
            >
              Crie um plano diário para acompanhar sua leitura capítulo por capítulo.
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Começar plano bíblico"
              onPress={() => router.navigate('/bible')}
              style={({ pressed }) => ({
                minHeight: 44,
                borderRadius: 12,
                backgroundColor: colors.featureForeground,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                opacity: pressed ? 0.85 : 1,
              })}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.feature }}>
                Começar plano
              </Text>
              <Ionicons name="arrow-forward" size={16} color={colors.feature} />
            </Pressable>
          </View>
        )}
      </View>

      {/* Compact 3-Stat Strip */}
      {summaryLoading ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[0, 1, 2].map((slot) => (
            <View
              key={slot}
              style={{
                flex: 1,
                borderRadius: 14,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                backgroundColor: colors.card,
                padding: 12,
                gap: 6,
              }}
            >
              <SkeletonBox width={36} height={10} borderRadius={4} />
              <SkeletonBox width={48} height={22} borderRadius={6} />
              <SkeletonBox width={56} height={10} borderRadius={4} />
            </View>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Livros: ${booksStats.completed} de ${booksStats.total}`}
            onPress={() => router.navigate('/books')}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 14,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 4,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="library-outline" size={13} color={colors.mutedForeground} />
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Livros</Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: scaleFont(19),
                fontWeight: '700',
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {booksStats.completed}/{booksStats.total}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                color: colors.mutedForeground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {booksStats.reading} lendo
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Bíblia: ${bibleProgress.percentage} por cento`}
            onPress={() => router.navigate('/bible')}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 14,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 4,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons
                name="book-outline"
                size={13}
                color={bibleProgress.percentage > 0 ? colors.success : colors.mutedForeground}
              />
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Bíblia</Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: scaleFont(19),
                fontWeight: '700',
                color: bibleProgress.percentage > 0 ? colors.success : colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {bibleProgress.percentage}%
            </Text>
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                color: colors.mutedForeground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {bibleProgress.completedChapters}/{TOTAL_BIBLE_CHAPTERS}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Mídias: ${mediaStats.total}`}
            onPress={() => router.navigate('/media')}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 14,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 4,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Ionicons name="film-outline" size={13} color={colors.mutedForeground} />
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Mídias</Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                fontSize: scaleFont(19),
                fontWeight: '700',
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {mediaStats.total}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
              {mediaStats.total === 1 ? 'salvo' : 'salvos'}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Lendo agora */}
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
              fontSize: scaleFont(16),
              fontWeight: '600',
              color: colors.foreground,
            }}
          >
            Lendo agora
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ver todos os livros"
            onPress={() => router.navigate('/books')}
            hitSlop={8}
            style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
          >
            <Text style={{ fontSize: 13, fontWeight: '500', color: colors.mutedForeground }}>
              Ver todos
            </Text>
          </Pressable>
        </View>

        {summaryLoading || recentBooksLoading ? (
          <Card style={{ gap: 12 }}>
            {[0, 1].map((slot) => (
              <View
                key={slot}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingTop: slot > 0 ? 12 : 0,
                  borderTopWidth: slot > 0 ? StyleSheet.hairlineWidth : 0,
                  borderColor: colors.border,
                }}
              >
                <SkeletonBox width={44} height={64} borderRadius={8} />
                <View style={{ flex: 1, gap: 6 }}>
                  <SkeletonBox width="70%" height={14} borderRadius={4} />
                  <SkeletonBox width="45%" height={12} borderRadius={4} />
                  <SkeletonBox width="100%" height={5} borderRadius={9999} />
                </View>
              </View>
            ))}
          </Card>
        ) : recentBooksError && recentBooks.length === 0 ? (
          <AlertBanner
            tone="error"
            title="Erro ao carregar livros"
            message={recentBooksError}
            actionLabel="Tentar novamente"
            onAction={() => void retryRecentBooks()}
          />
        ) : readingNowBooks.length === 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Nenhum livro em andamento. Explorar estante"
            onPress={() => router.navigate('/books')}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              paddingHorizontal: 16,
              paddingVertical: 14,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  backgroundColor: colors.surfaceSubtle,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="library-outline" size={18} color={colors.mutedForeground} />
              </View>
              <View style={{ flex: 1, gap: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                  Nenhum livro em andamento
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Toque para explorar sua estante
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
          </Pressable>
        ) : (
          <Card style={{ paddingVertical: 4, paddingHorizontal: 14 }}>
            {readingNowBooks.map((book, index) => {
              const progress = calculateBookProgress(
                book.details.currentPage,
                book.details.totalPages,
              );
              const isUpdating = pendingBookId === book.id;
              const isComplete = progress.currentPage >= progress.totalPages;
              return (
                <View
                  key={book.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingVertical: 12,
                    borderTopWidth: index > 0 ? StyleSheet.hairlineWidth : 0,
                    borderColor: colors.border,
                  }}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Abrir ${book.title}`}
                    onPress={() =>
                      router.navigate(
                        `/books?book=${encodeURIComponent(book.id)}` as unknown as Href,
                      )
                    }
                    style={{
                      flex: 1,
                      minWidth: 0,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <MobileCover
                      type="book"
                      title={book.title}
                      coverUrl={book.coverUrl}
                      width={46}
                      height={68}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: scaleFont(14),
                          fontWeight: '600',
                          color: colors.foreground,
                        }}
                      >
                        {book.title}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 12, color: colors.mutedForeground }}
                      >
                        {book.details.author}
                      </Text>
                      <ProgressBar
                        value={progress.percentage}
                        label={`Progresso de ${book.title}`}
                        valueText={`${progress.percentage}%`}
                        tone="success"
                        height={5}
                      />
                      <Text
                        style={{
                          fontSize: 11,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {progress.currentPage}/{progress.totalPages} p. · {progress.percentage}%
                      </Text>
                    </View>
                  </Pressable>

                  <Button
                    label={isUpdating ? '...' : isComplete ? 'OK' : '+10'}
                    accessibilityLabel={`Avançar 10 páginas em ${book.title}`}
                    variant="secondary"
                    size="sm"
                    style={{ flexShrink: 0 }}
                    disabled={isUpdating || isComplete}
                    onPress={() => void handleAdvanceBook(book.id, book.title)}
                  />
                </View>
              );
            })}
          </Card>
        )}
      </View>

      {/* Atalhos rápidos (3 compact tiles) */}
      <View style={{ gap: 10 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontSize: scaleFont(16),
            fontWeight: '600',
            color: colors.foreground,
            paddingHorizontal: 2,
          }}
        >
          Explorar
        </Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir Coleções"
            onPress={() => router.push('/collections')}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 10,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: colors.secondary,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="albums-outline" size={18} color={colors.primary} />
            </View>
            <View style={{ gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}
              >
                Coleções
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                {collections.length > 0
                  ? `${collections.length} ${collections.length === 1 ? 'lista' : 'listas'}`
                  : 'Organizar'}
              </Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir Conquistas e badges"
            onPress={() => router.push('/achievements' as unknown as Href)}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 10,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: colors.successSubtle,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="trophy-outline" size={18} color={colors.success} />
            </View>
            <View style={{ gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}
              >
                Conquistas
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                {achievementsOverview.unlockedCount}/{achievementsOverview.totalCount} badges
              </Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Abrir Família"
            onPress={() => router.push('/family' as unknown as Href)}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              borderRadius: 16,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: colors.border,
              backgroundColor: colors.card,
              padding: 12,
              paddingVertical: 14,
              gap: 10,
              opacity: pressed ? 0.78 : 1,
            })}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: colors.infoSubtle,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="people-outline" size={18} color={colors.info} />
            </View>
            <View style={{ gap: 1 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}
              >
                Família
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                Convites
              </Text>
            </View>
          </Pressable>
        </View>
      </View>
    </ScreenScrollView>
  );
}
