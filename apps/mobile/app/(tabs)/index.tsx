import {
  buildBibleReadingGuidance,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  combineDashboardStreaks,
  DESIGN_TOKENS,
  estimateBibleRemainingMinutes,
  estimateBookRemainingMinutes,
  extractApiErrorMessage,
  findNextUnreadChapterForPlan,
  formatBibleReadingBatchLabel,
  formatRemainingReadingTime,
  pickFeaturedQuote,
  SyncMutationError,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { MobileCover } from '../../src/components/mobile-cover';
import { SyncStatusCard } from '../../src/components/sync-status-card';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  ScreenScrollView,
  SkeletonBox,
} from '../../src/components/ui';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type HeroMode = 'auto' | 'book' | 'bible';

export default function HomeTabScreen() {
  const router = useRouter();
  const {
    syncSummary,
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

  const [heroMode, setHeroMode] = useState<HeroMode>('auto');
  const [pendingBookId, setPendingBookId] = useState<string | null>(null);
  const [pendingBibleDone, setPendingBibleDone] = useState(false);
  const [bibleDoneTodayLocal, setBibleDoneTodayLocal] = useState(false);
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
  const summaryError = queries.summary.status === 'error' ? queries.summary.error : null;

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
      pagesRead: booksSummary?.pagesReadTotal ?? 0,
    }),
    [booksSummary],
  );

  const mediaStats = useMemo(
    () => ({
      total: mediaSummary?.total ?? 0,
    }),
    [mediaSummary],
  );

  const weeklyPagesRead = dashboardSummary?.reading?.weeklyPagesRead ?? 0;

  const readingNowBooks = useMemo(
    () => recentBooks.filter((book) => book.status === 'in_progress'),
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

  const topBook = readingNowBooks[0] ?? null;
  const hasBookResume = Boolean(topBook);
  const hasBibleResume = Boolean(activePlan?.status === 'active' && bibleNextChapter);

  const showingBibleInHero =
    heroMode === 'bible'
      ? hasBibleResume
      : heroMode === 'book'
        ? !hasBookResume && hasBibleResume
        : !hasBookResume && hasBibleResume;

  const topBookProgress = topBook
    ? calculateBookProgress(topBook.details.currentPage, topBook.details.totalPages)
    : null;
  const topBookRemainingMinutes = topBookProgress
    ? estimateBookRemainingMinutes(topBookProgress.currentPage, topBookProgress.totalPages)
    : null;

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

  const bibleMinutes = estimateBibleRemainingMinutes(
    bibleGuidance?.todayTargetCount && bibleGuidance.todayTargetCount > 0
      ? bibleGuidance.todayTargetCount
      : 1,
  );

  const isBibleDoneToday =
    bibleDoneTodayLocal ||
    bibleGuidance?.status === 'done_today' ||
    bibleGuidance?.status === 'completed';

  const featuredQuote = useMemo(
    () => pickFeaturedQuote(recentBooks, dashboardSummary?.reading?.featuredQuote),
    [dashboardSummary?.reading?.featuredQuote, recentBooks],
  );

  const recentActivity = dashboardSummary?.reading?.recentActivity ?? [];
  const serifFont = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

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
      setBibleDoneTodayLocal(true);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Leitura bíblica de hoje salva offline.'
            : 'Leitura bíblica de hoje concluída!',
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
    <ScreenScrollView>
      <PageHeader
        title="Sua biblioteca"
        action={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {showHomeStreak ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 4,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 9999,
                  backgroundColor: colors.surfaceSubtle,
                  borderWidth: 1,
                  borderColor: colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: scaleFont(12),
                    fontWeight: '700',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  🔥 {combinedStreak.currentStreakDays}d
                </Text>
              </View>
            ) : null}
            <Badge label={syncSummary.label} tone={syncSummary.tone} />
          </View>
        }
      />

      <Card style={{ backgroundColor: colors.feature, borderColor: colors.feature, gap: 14 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <Text
            style={{
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.6,
              color: colors.featureAccent,
            }}
          >
            CONTINUAR LEITURA
          </Text>

          {hasBookResume && hasBibleResume ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Alternar entre livro e plano bíblico"
              onPress={() => setHeroMode((prev) => (prev === 'bible' ? 'book' : 'bible'))}
              style={{
                minHeight: 32,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 9999,
                backgroundColor: 'rgba(166, 198, 255, 0.18)',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                maxWidth: '62%',
              }}
            >
              <Text
                numberOfLines={1}
                style={{ fontSize: 11, fontWeight: '600', color: colors.featureAccent }}
              >
                {showingBibleInHero
                  ? (topBook?.title ?? 'Livro')
                  : (bibleTodayLabel ?? activePlan?.name ?? 'Bíblia')}{' '}
                ⇄
              </Text>
            </Pressable>
          ) : null}
        </View>

        {showingBibleInHero && activePlan ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View
              style={{
                width: 72,
                height: 104,
                borderRadius: 10,
                backgroundColor: colors.primary,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
                padding: 8,
              }}
            >
              <Ionicons name="book-outline" size={26} color={colors.featureAccent} />
              <Text style={{ fontSize: 11, fontWeight: '600', color: colors.primaryForeground }}>
                Bíblia
              </Text>
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Text
                numberOfLines={2}
                style={{
                  fontFamily: serifFont,
                  fontSize: scaleFont(19),
                  lineHeight: scaleLineHeight(25),
                  fontWeight: '700',
                  color: colors.featureForeground,
                }}
              >
                {bibleTodayLabel ?? activePlan.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: scaleFont(12),
                  lineHeight: scaleLineHeight(17),
                  color: colors.featureMuted,
                }}
              >
                {activePlan.name} · {bibleProgress.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
              </Text>
              <ProgressBar
                value={bibleProgress.percentage}
                label={`Progresso de ${activePlan.name}`}
                valueText={`${bibleProgress.percentage}%`}
                tone="feature"
                height={6}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text
                  style={{
                    fontSize: 11,
                    color: colors.featureAccent,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.percentage}% concluído
                </Text>
                <Text
                  style={{
                    fontSize: 11,
                    color: colors.featureMuted,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {formatRemainingReadingTime(bibleMinutes)}
                </Text>
              </View>
            </View>
          </View>
        ) : topBook && topBookProgress ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <MobileCover
              type="book"
              title={topBook.title}
              coverUrl={topBook.coverUrl}
              width={72}
              height={104}
            />
            <View style={{ flex: 1, gap: 6 }}>
              <Text
                numberOfLines={2}
                style={{
                  fontFamily: serifFont,
                  fontSize: scaleFont(19),
                  lineHeight: scaleLineHeight(25),
                  fontWeight: '700',
                  color: colors.featureForeground,
                }}
              >
                {topBook.title}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  fontSize: scaleFont(12),
                  lineHeight: scaleLineHeight(17),
                  color: colors.featureMuted,
                }}
              >
                {topBook.details.author}
              </Text>
              <ProgressBar
                value={topBookProgress.percentage}
                label={`Progresso de ${topBook.title}`}
                valueText={`${topBookProgress.percentage}%`}
                tone="feature"
                height={6}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text
                  style={{
                    fontSize: 11,
                    color: colors.featureAccent,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {topBookProgress.percentage}% · Pág. {topBookProgress.currentPage}/
                  {topBookProgress.totalPages}
                </Text>
                {topBookRemainingMinutes !== null ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.featureMuted,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatRemainingReadingTime(topBookRemainingMinutes)}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        ) : (
          <View style={{ gap: 4 }}>
            <Text
              style={{
                fontFamily: serifFont,
                fontSize: scaleFont(20),
                lineHeight: scaleLineHeight(26),
                fontWeight: '700',
                color: colors.featureForeground,
              }}
            >
              Sua próxima leitura
            </Text>
            <Text
              style={{
                fontSize: scaleFont(13),
                lineHeight: scaleLineHeight(19),
                color: colors.featureMuted,
              }}
            >
              Abra a estante para cadastrar um livro ou inicie um plano de leitura bíblica.
            </Text>
          </View>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (showingBibleInHero) {
                router.navigate('/bible');
              } else {
                router.navigate('/books');
              }
            }}
            style={{
              flex: 1,
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              borderRadius: DESIGN_TOKENS.radius.md,
              backgroundColor: colors.featureAccent,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              paddingHorizontal: 14,
            }}
          >
            <Ionicons name="play" size={16} color={colors.feature} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.feature }}>
              {showingBibleInHero || topBook ? 'Continuar leitura' : 'Abrir estante'}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                topBook && !showingBibleInHero ? `/reading?book=${topBook.id}` : '/reading',
              )
            }
            style={{
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              borderRadius: DESIGN_TOKENS.radius.md,
              borderWidth: 1,
              borderColor: colors.featureAccent,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              paddingHorizontal: 14,
            }}
          >
            <Ionicons name="timer-outline" size={16} color={colors.featureForeground} />
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.featureForeground }}>
              Foco 25m
            </Text>
          </Pressable>
        </View>
      </Card>

      {feedback ? (
        <AlertBanner
          tone={feedback.tone}
          title={feedback.tone === 'error' ? 'Erro na ação' : 'Atualizado'}
          message={feedback.message}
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

      <SyncStatusCard compact />

      {summaryLoading ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <SkeletonBox width={130} height={38} borderRadius={9999} />
          <SkeletonBox width={115} height={38} borderRadius={9999} />
          <SkeletonBox width={140} height={38} borderRadius={9999} />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 10, paddingVertical: 2 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 9999,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <View
              style={{ width: 8, height: 8, borderRadius: 9999, backgroundColor: colors.success }}
            />
            <Text
              style={{
                fontSize: 12,
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              Livros:{' '}
              <Text style={{ fontWeight: '700' }}>
                {booksStats.completed}/{booksStats.total}
              </Text>
            </Text>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 9999,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <View
              style={{ width: 8, height: 8, borderRadius: 9999, backgroundColor: colors.primary }}
            />
            <Text
              style={{
                fontSize: 12,
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              Bíblia: <Text style={{ fontWeight: '700' }}>{bibleProgress.percentage}%</Text>
            </Text>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 9999,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <View
              style={{ width: 8, height: 8, borderRadius: 9999, backgroundColor: colors.info }}
            />
            <Text
              style={{
                fontSize: 12,
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              Semana: <Text style={{ fontWeight: '700' }}>{weeklyPagesRead} págs</Text>
            </Text>
          </View>

          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 9999,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: 9999,
                backgroundColor: colors.secondaryForeground,
              }}
            />
            <Text
              style={{
                fontSize: 12,
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              Mídias: <Text style={{ fontWeight: '700' }}>{mediaStats.total}</Text>
            </Text>
          </View>
        </ScrollView>
      )}

      <Card style={{ gap: 12 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
            LEITURA BÍBLICA DE HOJE
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/bible')}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingVertical: 4 }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
              Ver plano
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.primary} />
          </Pressable>
        </View>

        {activePlan ? (
          <>
            <Text
              style={{
                fontFamily: serifFont,
                fontSize: scaleFont(18),
                lineHeight: scaleLineHeight(24),
                fontWeight: '700',
                color: colors.foreground,
              }}
            >
              {isBibleDoneToday
                ? 'Leitura de hoje concluída'
                : (bibleTodayLabel ?? activePlan.name)}
            </Text>
            <Button
              label={
                pendingBibleDone
                  ? 'Salvando...'
                  : isBibleDoneToday
                    ? 'Leitura concluída'
                    : 'Concluir hoje'
              }
              variant={isBibleDoneToday ? 'secondary' : 'primary'}
              icon={isBibleDoneToday ? 'checkmark-circle' : 'checkmark-circle-outline'}
              fullWidth
              disabled={pendingBibleDone || isBibleDoneToday || bibleTodayGroups.length === 0}
              style={isBibleDoneToday ? { backgroundColor: colors.successSubtle } : undefined}
              onPress={() => void handleCompleteBibleToday()}
            />
          </>
        ) : (
          <View style={{ gap: 10 }}>
            <Text
              style={{
                fontSize: scaleFont(13),
                lineHeight: scaleLineHeight(19),
                color: colors.mutedForeground,
              }}
            >
              Inicie um plano bíblico para acompanhar os capítulos sugeridos do dia aqui.
            </Text>
            <Button
              label="Começar um plano"
              variant="outline"
              icon="book-outline"
              onPress={() => router.navigate('/bible')}
            />
          </View>
        )}
      </Card>

      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text
            style={{
              fontFamily: serifFont,
              fontSize: scaleFont(18),
              lineHeight: scaleLineHeight(24),
              fontWeight: '700',
              color: colors.foreground,
            }}
          >
            Lendo agora
          </Text>
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/books')}>
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
              Ver todos
            </Text>
          </Pressable>
        </View>

        {summaryLoading || recentBooksLoading ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <SkeletonBox width={144} height={210} borderRadius={12} />
            <SkeletonBox width={144} height={210} borderRadius={12} />
          </View>
        ) : recentBooksError && recentBooks.length === 0 ? (
          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 13, color: colors.destructive }}>{recentBooksError}</Text>
            <Button
              label="Tentar novamente"
              variant="outline"
              onPress={() => void retryRecentBooks()}
            />
          </Card>
        ) : readingNowBooks.length === 0 ? (
          <Card>
            <EmptyState
              icon="library-outline"
              title="Nenhum livro em andamento"
              description="Adicione um livro na aba Livros para acompanhar seu progresso por páginas."
            />
          </Card>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 12, paddingVertical: 2 }}
          >
            {readingNowBooks.map((book) => {
              const progress = calculateBookProgress(
                book.details.currentPage,
                book.details.totalPages,
              );
              const isUpdating = pendingBookId === book.id;
              return (
                <Card
                  key={book.id}
                  style={{
                    width: 154,
                    padding: 10,
                    gap: 8,
                    justifyContent: 'space-between',
                  }}
                >
                  <View style={{ gap: 8 }}>
                    <View style={{ alignItems: 'center' }}>
                      <MobileCover
                        type="book"
                        title={book.title}
                        coverUrl={book.coverUrl}
                        width={132}
                        height={164}
                      />
                    </View>
                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: 13,
                        fontWeight: '700',
                        color: colors.foreground,
                        lineHeight: 18,
                      }}
                    >
                      {book.title}
                    </Text>
                  </View>

                  <View style={{ gap: 8 }}>
                    <ProgressBar
                      value={progress.percentage}
                      label={`Progresso de ${book.title}`}
                      valueText={`${progress.percentage}%`}
                      tone="primary"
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
                        style={{
                          fontSize: 11,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {progress.percentage}%
                      </Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Avançar 10 páginas em ${book.title}`}
                        disabled={isUpdating || progress.currentPage >= progress.totalPages}
                        onPress={() => void handleAdvanceBook(book.id, book.title)}
                        style={{
                          minHeight: 36,
                          paddingHorizontal: 10,
                          borderRadius: 8,
                          backgroundColor: colors.secondary,
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: isUpdating ? 0.6 : 1,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: colors.primary,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {isUpdating ? '...' : '+10p'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                </Card>
              );
            })}
          </ScrollView>
        )}
      </View>

      {featuredQuote ? (
        <Card
          style={{
            backgroundColor: colors.secondary,
            borderColor: colors.border,
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="chatbox-ellipses-outline" size={15} color={colors.primary} />
            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
              CITAÇÃO EM DESTAQUE
            </Text>
          </View>
          <Text
            style={{
              fontFamily: serifFont,
              fontSize: scaleFont(15),
              fontStyle: 'italic',
              lineHeight: scaleLineHeight(22),
              color: colors.foreground,
            }}
          >
            “{featuredQuote.text}”
          </Text>
          <Text
            style={{
              fontSize: scaleFont(12),
              lineHeight: scaleLineHeight(17),
              fontWeight: '600',
              color: colors.secondaryForeground,
            }}
          >
            — {featuredQuote.sourceAuthor ? `${featuredQuote.sourceAuthor}, ` : ''}
            {featuredQuote.sourceTitle}
          </Text>
        </Card>
      ) : null}

      {recentActivity.length > 0 ? (
        <Card style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              Atividade recente
            </Text>
            <Pressable accessibilityRole="button" onPress={() => router.push('/reading')}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
                Ver tudo
              </Text>
            </Pressable>
          </View>
          {recentActivity.slice(0, 3).map((item) => (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 9999,
                  marginTop: 6,
                  backgroundColor: item.detail.startsWith('Concluiu')
                    ? colors.success
                    : colors.primary,
                }}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, color: colors.foreground }}>
                  <Text style={{ fontWeight: '700' }}>{item.title}</Text> · {item.detail}
                </Text>
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 8 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/collections')}
          style={{
            flex: 1,
            minHeight: 104,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: DESIGN_TOKENS.radius.lg,
            padding: 14,
            justifyContent: 'space-between',
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: colors.secondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="grid-outline" size={20} color={colors.primary} />
          </View>
          <View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              Coleções
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              {collections.length > 0
                ? `${collections.length} ${collections.length === 1 ? 'estante' : 'estantes'}`
                : 'Organize suas estantes'}
            </Text>
          </View>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/reading')}
          style={{
            flex: 1,
            minHeight: 104,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: DESIGN_TOKENS.radius.lg,
            padding: 14,
            justifyContent: 'space-between',
          }}
        >
          <View
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              backgroundColor: colors.secondary,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="bar-chart-outline" size={20} color={colors.primary} />
          </View>
          <View>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              Leitura & Metas
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Ritmo semanal</Text>
          </View>
        </Pressable>
      </View>
    </ScreenScrollView>
  );
}
