import {
  buildBibleReadingGuidance,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  combineDashboardStreaks,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  findNextUnreadChapterForPlan,
  formatBibleReadingBatchLabel,
  SyncMutationError,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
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
    dashboardSummary,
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
    () => combineDashboardStreaks(dashboardSummary?.reading, bibleSummary, bibleSummary?.today),
    [bibleSummary, dashboardSummary?.reading],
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
    () => formatTodayDateLabel(bibleSummary?.today ?? dashboardSummary?.reading?.today),
    [bibleSummary?.today, dashboardSummary?.reading?.today],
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
    >
      <PageHeader
        title="Sua biblioteca"
        description={headerDateLabel || undefined}
        action={
          <Button
            label="Novo livro"
            icon="add"
            onPress={() => router.navigate('/books?new=1' as unknown as Href)}
          />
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

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        {summaryLoading ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {(showHomeStreak ? [0, 1, 2, 3] : [0, 1, 2]).map((slot) => (
              <View
                key={slot}
                style={{
                  width: '50%',
                  padding: 16,
                  gap: 6,
                  borderLeftWidth: slot % 2 === 1 ? 1 : 0,
                  borderTopWidth: slot >= 2 ? 1 : 0,
                  borderColor: colors.border,
                }}
              >
                <SkeletonBox width={52} height={12} borderRadius={4} />
                <SkeletonBox width={64} height={22} borderRadius={6} />
                <SkeletonBox width={72} height={12} borderRadius={4} />
              </View>
            ))}
          </View>
        ) : (
          <View>
            <View style={{ flexDirection: 'row' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Livros: ${booksStats.completed} de ${booksStats.total}`}
                onPress={() => router.navigate('/books')}
                style={{ flex: 1, padding: 16, gap: 4 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="library-outline" size={14} color={colors.mutedForeground} />
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Livros</Text>
                </View>
                <Text
                  style={{
                    fontSize: scaleFont(20),
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {booksStats.completed}/{booksStats.total}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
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
                style={{
                  flex: 1,
                  padding: 16,
                  gap: 4,
                  borderLeftWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons
                    name="book-outline"
                    size={14}
                    color={bibleProgress.percentage > 0 ? colors.success : colors.mutedForeground}
                  />
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Bíblia</Text>
                </View>
                <Text
                  style={{
                    fontSize: scaleFont(20),
                    fontWeight: '600',
                    color: bibleProgress.percentage > 0 ? colors.success : colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.percentage}%
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
                </Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: colors.border }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Mídias: ${mediaStats.total}`}
                onPress={() => router.navigate('/media')}
                style={{ flex: 1, padding: 16, gap: 4 }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="film-outline" size={14} color={colors.mutedForeground} />
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Mídias</Text>
                </View>
                <Text
                  style={{
                    fontSize: scaleFont(20),
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {mediaStats.total}
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  {mediaStats.total === 1 ? 'item salvo' : 'itens salvos'}
                </Text>
              </Pressable>

              {showHomeStreak ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Sequência: ${combinedStreak.currentStreakDays} dias`}
                  onPress={() => router.push('/reading')}
                  style={{
                    flex: 1,
                    padding: 16,
                    gap: 4,
                    borderLeftWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons
                      name="flame-outline"
                      size={14}
                      color={
                        combinedStreak.currentStreakDays > 0
                          ? colors.warning
                          : colors.mutedForeground
                      }
                    />
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Sequência</Text>
                  </View>
                  <Text
                    style={{
                      fontSize: scaleFont(20),
                      fontWeight: '600',
                      color: colors.foreground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {combinedStreak.currentStreakDays}{' '}
                    {combinedStreak.currentStreakDays === 1 ? 'dia' : 'dias'}
                  </Text>
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    recorde {combinedStreak.longestStreakDays}d
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Coleções: ${collections.length}`}
                  onPress={() => router.push('/collections')}
                  style={{
                    flex: 1,
                    padding: 16,
                    gap: 4,
                    borderLeftWidth: 1,
                    borderColor: colors.border,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="albums-outline" size={14} color={colors.mutedForeground} />
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Coleções</Text>
                  </View>
                  <Text
                    style={{
                      fontSize: scaleFont(20),
                      fontWeight: '600',
                      color: colors.foreground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {collections.length}
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {collections.length === 1 ? 'coleção criada' : 'coleções criadas'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
      </Card>

      <Card style={{ gap: 14 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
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
            Leitura bíblica de hoje
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/bible')}
            style={{
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: 4,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
              Abrir plano
            </Text>
          </Pressable>
        </View>

        {biblePlanLoading ? (
          <View style={{ gap: 10 }}>
            <SkeletonBox width="55%" height={14} borderRadius={4} />
            <SkeletonBox width="100%" height={6} borderRadius={9999} />
            <SkeletonBox width="100%" height={44} borderRadius={8} />
          </View>
        ) : activePlan ? (
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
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
                    color: colors.foreground,
                  }}
                >
                  {activePlan.name}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
                </Text>
              </View>
              <ProgressBar
                value={bibleProgress.percentage}
                label={`Progresso de ${activePlan.name}`}
                valueText={`${bibleProgress.percentage}%`}
                tone="success"
                height={6}
              />
            </View>

            {bibleGuidance?.status === 'paused' ? (
              <AlertBanner
                tone="warning"
                message="Plano pausado. Retome o cronograma na aba Bíblia para continuar as leituras diárias."
              />
            ) : bibleGuidance?.status === 'scheduled' ? (
              <AlertBanner
                tone="info"
                message={
                  bibleGuidance.schedule.startDate
                    ? `Plano agendado para começar em ${bibleGuidance.schedule.startDate}.`
                    : 'Plano agendado para iniciar em breve.'
                }
              />
            ) : isBibleDoneToday ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: DESIGN_TOKENS.radius.md,
                  backgroundColor: colors.successSubtle,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Ionicons name="checkmark" size={16} color={colors.successForeground} />
                <Text
                  style={{
                    fontSize: scaleFont(14),
                    fontWeight: '500',
                    color: colors.successForeground,
                  }}
                >
                  {bibleGuidance?.status === 'completed'
                    ? 'Plano bíblico concluído!'
                    : 'Leitura de hoje concluída'}
                </Text>
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {bibleGuidance && bibleGuidance.todayGroups.length > 0 ? (
                  <View style={{ gap: 6 }}>
                    {bibleGuidance.todayGroups.map((group) => (
                      <View
                        key={`${group.bookCode}-${group.chapters.join(',')}`}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          borderRadius: DESIGN_TOKENS.radius.md,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.surfaceSubtle,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                        }}
                      >
                        <Text
                          style={{
                            flex: 1,
                            fontSize: scaleFont(14),
                            fontWeight: '500',
                            color: colors.foreground,
                          }}
                        >
                          {formatBibleReadingBatchLabel([group])}
                        </Text>
                        <Text
                          style={{
                            fontSize: 12,
                            color: colors.mutedForeground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {group.chapters.length}{' '}
                          {group.chapters.length === 1 ? 'capítulo' : 'capítulos'}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : bibleTodayLabel ? (
                  <Text
                    style={{
                      fontSize: scaleFont(15),
                      lineHeight: scaleLineHeight(21),
                      fontWeight: '500',
                      color: colors.foreground,
                    }}
                  >
                    {bibleTodayLabel}
                  </Text>
                ) : null}
                <Button
                  label={pendingBibleDone ? 'Salvando...' : 'Marcar como lido'}
                  variant="outline"
                  icon="checkmark-outline"
                  fullWidth
                  disabled={pendingBibleDone || bibleTodayGroups.length === 0}
                  onPress={() => void handleCompleteBibleToday()}
                />
              </View>
            )}
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text
              style={{
                fontSize: scaleFont(14),
                lineHeight: scaleLineHeight(20),
                color: colors.mutedForeground,
              }}
            >
              Comece um plano para acompanhar sua leitura diária da Bíblia.
            </Text>
            <Button
              label="Começar plano"
              variant="outline"
              onPress={() => router.navigate('/bible')}
              style={{ alignSelf: 'flex-start' }}
            />
          </View>
        )}
      </Card>

      <Card style={{ gap: 14 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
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
            onPress={() => router.navigate('/books')}
            style={{
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              justifyContent: 'center',
              paddingHorizontal: 4,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
              Ver todos
            </Text>
          </Pressable>
        </View>

        {summaryLoading || recentBooksLoading ? (
          <View style={{ gap: 12 }}>
            {[0, 1].map((slot) => (
              <View
                key={slot}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingTop: slot > 0 ? 12 : 0,
                  borderTopWidth: slot > 0 ? 1 : 0,
                  borderColor: colors.border,
                }}
              >
                <SkeletonBox width={44} height={64} borderRadius={6} />
                <View style={{ flex: 1, gap: 6 }}>
                  <SkeletonBox width="70%" height={14} borderRadius={4} />
                  <SkeletonBox width="45%" height={12} borderRadius={4} />
                  <SkeletonBox width="100%" height={6} borderRadius={9999} />
                </View>
              </View>
            ))}
          </View>
        ) : recentBooksError && recentBooks.length === 0 ? (
          <AlertBanner
            tone="error"
            title="Erro ao carregar livros"
            message={recentBooksError}
            actionLabel="Tentar novamente"
            onAction={() => void retryRecentBooks()}
          />
        ) : readingNowBooks.length === 0 ? (
          <View style={{ gap: 10 }}>
            <Text
              style={{
                fontSize: scaleFont(14),
                lineHeight: scaleLineHeight(20),
                color: colors.mutedForeground,
              }}
            >
              Nenhum livro em andamento no momento.
            </Text>
            <Button
              label="Ir para estante"
              variant="outline"
              onPress={() => router.navigate('/books')}
              style={{ alignSelf: 'flex-start' }}
            />
          </View>
        ) : (
          <View>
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
                    paddingTop: index > 0 ? 12 : 0,
                    paddingBottom: index < readingNowBooks.length - 1 ? 12 : 0,
                    borderTopWidth: index > 0 ? 1 : 0,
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
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                  >
                    <MobileCover
                      type="book"
                      title={book.title}
                      coverUrl={book.coverUrl}
                      width={44}
                      height={64}
                    />
                    <View style={{ flex: 1, gap: 4 }}>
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
                    label={isUpdating ? 'Salvando...' : isComplete ? 'Concluído' : '+10 págs'}
                    accessibilityLabel={`Avançar 10 páginas em ${book.title}`}
                    variant="outline"
                    size="sm"
                    disabled={isUpdating || isComplete}
                    onPress={() => void handleAdvanceBook(book.id, book.title)}
                  />
                </View>
              );
            })}
          </View>
        )}
      </Card>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/collections')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 52,
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="layers-outline" size={18} color={colors.mutedForeground} />
            <View>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.foreground }}>
                Coleções
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                {collections.length > 0
                  ? `${collections.length} ${collections.length === 1 ? 'coleção' : 'coleções'}`
                  : 'Organize suas coleções'}
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/reading')}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 52,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="calendar-outline" size={18} color={colors.mutedForeground} />
            <View>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.foreground }}>
                Leitura
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Ritmo e cronômetro
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/family' as unknown as Href)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            minHeight: 52,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="people-outline" size={18} color={colors.mutedForeground} />
            <View>
              <Text style={{ fontSize: 14, fontWeight: '500', color: colors.foreground }}>
                Família
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Compartilhar por convite
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
        </Pressable>
      </Card>
    </ScreenScrollView>
  );
}
