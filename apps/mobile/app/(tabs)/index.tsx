import {
  BIBLE_TRANSLATION,
  calculateBibleSummaryMetrics,
  calculateBookProgress,
  TOTAL_BIBLE_BOOKS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';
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
  SkeletonBox,
} from '../../src/components/ui';
import { useMobileAuth } from '../../src/lib/auth-context';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

export default function HomeTabScreen() {
  const router = useRouter();
  const { exitDemoMode } = useMobileAuth();
  const {
    syncMode,
    syncSummary,
    isDemoMode,
    activePlan,
    bibleSummary,
    booksSummary,
    mediaSummary,
    recentBooks,
    queries,
    ensureDashboardLoaded,
    retryDashboard,
    retryRecentBooks,
  } = useBookselfMobile();
  const { colors } = useMobileTheme();

  useEffect(() => {
    void ensureDashboardLoaded();
  }, [ensureDashboardLoaded]);

  const summaryLoading =
    syncMode === 'remote' &&
    queries.summary.status === 'loading' &&
    !bibleSummary &&
    !booksSummary &&
    !mediaSummary;
  const summaryError =
    syncMode === 'remote' && queries.summary.status === 'error' ? queries.summary.error : null;

  const recentBooksLoading =
    syncMode === 'remote' && queries.recentBooks.status === 'loading' && recentBooks.length === 0;
  const recentBooksError =
    syncMode === 'remote' && queries.recentBooks.status === 'error'
      ? queries.recentBooks.error
      : null;

  const bibleProgress = useMemo(
    () => calculateBibleSummaryMetrics(bibleSummary, activePlan),
    [activePlan, bibleSummary],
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
      movies: mediaSummary?.movies ?? 0,
      series: mediaSummary?.series ?? 0,
      music: mediaSummary?.music ?? 0,
    }),
    [mediaSummary],
  );

  const activePlanLabel = bibleSummary?.activePlanName ?? activePlan?.name ?? null;
  const currentStreak = bibleSummary?.currentStreakDays ?? 0;
  const longestStreak = bibleSummary?.longestStreakDays ?? 0;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <PageHeader
        title="Sua biblioteca"
        action={<Badge label={syncSummary.label} tone={syncSummary.tone} />}
      />
      <Card style={{ backgroundColor: colors.feature, borderColor: colors.feature, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: colors.featureAccent,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons
              name={activePlanLabel ? 'book-outline' : 'library-outline'}
              size={22}
              color={colors.feature}
            />
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text
              accessibilityRole="header"
              style={{ fontSize: 20, fontWeight: '700', color: colors.featureForeground }}
            >
              {activePlanLabel ?? 'Sua próxima leitura'}
            </Text>
            <Text style={{ fontSize: 13, color: colors.featureMuted }}>
              {activePlanLabel
                ? bibleProgress.completedChapters +
                  ' de ' +
                  TOTAL_BIBLE_CHAPTERS +
                  ' capítulos lidos'
                : 'Abra a estante para encontrar ou adicionar um livro.'}
            </Text>
          </View>
        </View>
        <Button
          label={activePlanLabel ? 'Abrir Bíblia' : 'Abrir estante'}
          variant="outline"
          icon="arrow-forward"
          onPress={() => router.navigate(activePlanLabel ? '/bible' : '/books')}
        />
      </Card>

      {isDemoMode ? (
        <AlertBanner
          tone="info"
          title="Você está no modo demonstração"
          message="Os livros e planos exibidos agora ficam salvos apenas neste aparelho. Entre com sua conta para sincronizar com a Web."
          actionLabel="Entrar na conta"
          onAction={exitDemoMode}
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
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {[0, 1, 2, 3].map((slot) => (
              <Card key={slot} style={{ flexBasis: '47%', flexGrow: 1, gap: 10 }}>
                <SkeletonBox width="60%" height={14} />
                <SkeletonBox width="45%" height={28} />
                <SkeletonBox width="80%" height={12} />
              </Card>
            ))}
          </View>
          <Card style={{ gap: 12 }}>
            <SkeletonBox width="55%" height={18} />
            <SkeletonBox width="85%" height={12} />
            <SkeletonBox height={10} />
            <SkeletonBox height={10} />
          </Card>
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Card style={{ flexBasis: '47%', flexGrow: 1, gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
                  Livros
                </Text>
                <View
                  style={{
                    height: 28,
                    width: 28,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.secondary,
                  }}
                >
                  <Ionicons name="library-outline" size={15} color={colors.primary} />
                </View>
              </View>
              <Text
                style={{
                  fontSize: 24,
                  fontWeight: '700',
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {booksStats.total}
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                {booksStats.reading} lendo · {booksStats.completed} concluídos
              </Text>
            </Card>

            <Card style={{ flexBasis: '47%', flexGrow: 1, gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
                  Páginas Lidas
                </Text>
                <View
                  style={{
                    height: 28,
                    width: 28,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.infoSubtle,
                  }}
                >
                  <Ionicons name="layers-outline" size={15} color={colors.info} />
                </View>
              </View>
              <Text
                style={{
                  fontSize: 24,
                  fontWeight: '700',
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {booksStats.pagesRead}
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                Progresso acumulado
              </Text>
            </Card>

            <Card style={{ flexBasis: '47%', flexGrow: 1, gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
                  Bíblia
                </Text>
                <View
                  style={{
                    height: 28,
                    width: 28,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.secondary,
                  }}
                >
                  <Ionicons name="book-outline" size={15} color={colors.primary} />
                </View>
              </View>
              <Text
                style={{
                  fontSize: 24,
                  fontWeight: '700',
                  color: colors.primary,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {bibleProgress.percentage}%
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                {bibleProgress.completedChapters}/{TOTAL_BIBLE_CHAPTERS} cap.
              </Text>
            </Card>

            <Card style={{ flexBasis: '47%', flexGrow: 1, gap: 6 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '500', color: colors.mutedForeground }}>
                  Constância
                </Text>
                <View
                  style={{
                    height: 28,
                    width: 28,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.warningSubtle,
                  }}
                >
                  <Ionicons name="flame-outline" size={15} color={colors.warning} />
                </View>
              </View>
              <Text
                style={{
                  fontSize: 24,
                  fontWeight: '700',
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {currentStreak} {currentStreak === 1 ? 'dia' : 'dias'}
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                Recorde: {longestStreak} {longestStreak === 1 ? 'dia' : 'dias'}
              </Text>
            </Card>
          </View>

          <Card style={{ gap: 14 }}>
            <View>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
                  Leitura Bíblica ({BIBLE_TRANSLATION.code})
                </Text>
                <Badge label={BIBLE_TRANSLATION.code} tone="muted" />
              </View>
              <Text style={{ marginTop: 2, fontSize: 12, color: colors.mutedForeground }}>
                {activePlanLabel ?? 'Sem plano bíblico ativo'} — {bibleProgress.completedBooks} de{' '}
                {TOTAL_BIBLE_BOOKS} livros concluídos
              </Text>
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                  Progresso Geral
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '700',
                    color: colors.primary,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.percentage}%
                </Text>
              </View>
              <ProgressBar
                value={bibleProgress.percentage}
                label="Progresso geral da Bíblia"
                valueText={`${bibleProgress.percentage}%`}
                tone="primary"
              />
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Antigo Testamento
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.oldTestament.completed}/{bibleProgress.oldTestament.total} (
                  {bibleProgress.oldTestament.percentage}%)
                </Text>
              </View>
              <ProgressBar
                value={bibleProgress.oldTestament.percentage}
                label="Progresso do Antigo Testamento"
                valueText={`${bibleProgress.oldTestament.completed} de ${bibleProgress.oldTestament.total} capítulos (${bibleProgress.oldTestament.percentage}%)`}
                tone="primary"
                height={5}
              />
            </View>

            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>Novo Testamento</Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {bibleProgress.newTestament.completed}/{bibleProgress.newTestament.total} (
                  {bibleProgress.newTestament.percentage}%)
                </Text>
              </View>
              <ProgressBar
                value={bibleProgress.newTestament.percentage}
                label="Progresso do Novo Testamento"
                valueText={`${bibleProgress.newTestament.completed} de ${bibleProgress.newTestament.total} capítulos (${bibleProgress.newTestament.percentage}%)`}
                tone="info"
                height={5}
              />
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
                Catálogo de Mídias
              </Text>
              <Badge
                label={`${mediaStats.total} ${mediaStats.total === 1 ? 'item' : 'itens'}`}
                tone="muted"
              />
            </View>
            <Text
              style={{ fontSize: 12, color: colors.mutedForeground, fontVariant: ['tabular-nums'] }}
            >
              {mediaStats.movies} filmes · {mediaStats.series} séries · {mediaStats.music} músicas
            </Text>
          </Card>
        </>
      )}

      <Card style={{ gap: 12 }}>
        <View>
          <Text style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}>
            Lendo Agora
          </Text>
          <Text style={{ marginTop: 2, fontSize: 12, color: colors.mutedForeground }}>
            Livros em andamento na sua estante
          </Text>
        </View>

        {summaryLoading || recentBooksLoading ? (
          <View style={{ gap: 10 }}>
            <SkeletonBox height={72} borderRadius={12} />
            <SkeletonBox height={72} borderRadius={12} />
          </View>
        ) : recentBooksError && recentBooks.length === 0 ? (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 13, color: colors.destructive }}>{recentBooksError}</Text>
            <Button
              label="Tentar novamente"
              variant="outline"
              onPress={() => void retryRecentBooks()}
            />
          </View>
        ) : recentBooks.length === 0 ? (
          <EmptyState
            icon="library-outline"
            title="Nenhum livro em andamento"
            description="Adicione um livro na aba Livros para acompanhar seu progresso por páginas."
          />
        ) : (
          recentBooks.map((book) => {
            const progress = calculateBookProgress(
              book.details.currentPage,
              book.details.totalPages,
            );
            return (
              <View
                key={book.id}
                style={{
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSubtle,
                  padding: 12,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <MobileCover
                    type="book"
                    title={book.title}
                    coverUrl={book.coverUrl}
                    width={40}
                    height={58}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 14, fontWeight: '700', color: colors.foreground }}
                    >
                      {book.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}
                    >
                      {book.details.author}
                    </Text>
                  </View>
                  <Badge label={`${progress.percentage}%`} tone="secondary" />
                </View>

                <ProgressBar
                  value={progress.percentage}
                  label={`Progresso de leitura de ${book.title}`}
                  valueText={`Página ${progress.currentPage} de ${progress.totalPages} (${progress.percentage}%)`}
                  tone="primary"
                  height={5}
                />

                <Text
                  style={{
                    fontSize: 11,
                    color: colors.mutedForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  Página {progress.currentPage} de {progress.totalPages}
                </Text>
              </View>
            );
          })
        )}
      </Card>
    </ScrollView>
  );
}
