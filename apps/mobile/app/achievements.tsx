import {
  ACHIEVEMENT_CATEGORY_LABELS,
  ACHIEVEMENT_TIER_LABELS,
  type AchievementCategory,
  type AchievementIcon,
  type AchievementItem,
  type AchievementTier,
  deriveAchievements,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, Stack, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  ProgressBar,
  ScreenScrollView,
  SegmentedControl,
} from '../src/components/ui';
import { useBookselfMobile } from '../src/lib/bookself-context';
import { useMobileTheme } from '../src/lib/theme-provider';

type CategoryFilter = 'all' | AchievementCategory;
type StatusFilter = 'all' | 'unlocked' | 'locked';

const CATEGORY_ORDER: readonly CategoryFilter[] = ['all', 'bible', 'pages', 'books', 'journey'];

function resolveAchievementIcon(icon: AchievementIcon): keyof typeof Ionicons.glyphMap {
  switch (icon) {
    case 'book-open':
      return 'book-outline';
    case 'scroll':
      return 'document-text-outline';
    case 'compass':
      return 'compass-outline';
    case 'shield':
      return 'shield-checkmark-outline';
    case 'music':
      return 'musical-notes-outline';
    case 'sun':
      return 'sunny-outline';
    case 'feather':
      return 'create-outline';
    case 'mail':
      return 'mail-outline';
    case 'crown':
      return 'ribbon-outline';
    case 'sparkles':
      return 'sparkles-outline';
    case 'bookmark':
      return 'bookmark-outline';
    case 'file-text':
      return 'reader-outline';
    case 'layers':
      return 'layers-outline';
    case 'award':
      return 'medal-outline';
    case 'library':
      return 'library-outline';
    case 'book-marked':
      return 'bookmarks-outline';
    case 'trophy':
      return 'trophy-outline';
    case 'flame':
      return 'flame-outline';
    case 'zap':
      return 'flash-outline';
    case 'folder-heart':
      return 'albums-outline';
    case 'clapperboard':
      return 'videocam-outline';
    case 'film':
      return 'film-outline';
  }
}

function resolveTierTone(
  tier: AchievementTier,
  unlocked: boolean,
): 'primary' | 'success' | 'warning' | 'secondary' | 'muted' {
  if (!unlocked) return 'muted';
  switch (tier) {
    case 'platinum':
      return 'primary';
    case 'gold':
      return 'warning';
    case 'silver':
      return 'secondary';
    case 'bronze':
      return 'success';
  }
}

function AchievementCard({ item }: { item: AchievementItem }) {
  const { colors } = useMobileTheme();
  const tierTone = resolveTierTone(item.tier, item.unlocked);
  const medallionBg = !item.unlocked
    ? colors.muted
    : item.tier === 'platinum'
      ? colors.primary
      : item.tier === 'gold'
        ? colors.warningSubtle
        : item.tier === 'silver'
          ? colors.secondary
          : colors.successSubtle;
  const medallionFg = !item.unlocked
    ? colors.mutedForeground
    : item.tier === 'platinum'
      ? colors.primaryForeground
      : item.tier === 'gold'
        ? colors.warningForeground
        : item.tier === 'silver'
          ? colors.foreground
          : colors.successForeground;

  return (
    <Card
      subtle={!item.unlocked}
      style={{
        gap: 12,
        opacity: item.unlocked ? 1 : 0.88,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 12,
            backgroundColor: medallionBg,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: item.unlocked ? colors.border : colors.border,
          }}
        >
          <Ionicons
            name={resolveAchievementIcon(item.icon)}
            size={22}
            color={medallionFg}
            accessible={false}
          />
        </View>

        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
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
                fontSize: 15,
                fontWeight: '600',
                color: colors.foreground,
              }}
            >
              {item.title}
            </Text>
            {item.unlocked ? (
              <Ionicons
                name="checkmark-circle"
                size={18}
                color={colors.success}
                accessibilityLabel="Desbloqueado"
              />
            ) : (
              <Ionicons
                name="lock-closed-outline"
                size={15}
                color={colors.mutedForeground}
                accessibilityLabel="Bloqueado"
              />
            )}
          </View>

          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.mutedForeground }}>
            {item.description}
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
            <Badge label={ACHIEVEMENT_TIER_LABELS[item.tier]} tone={tierTone} />
            <Badge label={ACHIEVEMENT_CATEGORY_LABELS[item.category]} tone="muted" />
            <Badge label={`+${item.points} pts`} tone="muted" />
          </View>
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text
            style={{
              fontSize: 12,
              fontWeight: '500',
              color: item.unlocked ? colors.successForeground : colors.mutedForeground,
              fontVariant: ['tabular-nums'],
            }}
          >
            {item.progressLabel}
          </Text>
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: item.unlocked ? colors.success : colors.foreground,
              fontVariant: ['tabular-nums'],
            }}
          >
            {item.percentage}%
          </Text>
        </View>
        <ProgressBar
          value={item.percentage}
          label={`Progresso de ${item.title}`}
          valueText={`${item.percentage}%`}
          tone={item.unlocked ? 'success' : 'primary'}
          height={6}
        />
        <Text
          style={{
            fontSize: 12,
            lineHeight: 17,
            color: colors.mutedForeground,
            fontStyle: 'italic',
          }}
        >
          {item.flavorText}
        </Text>
      </View>
    </Card>
  );
}

export default function AchievementsScreen() {
  const router = useRouter();
  const { colors, scaleFont } = useMobileTheme();
  const {
    activePlan,
    bibleSummary,
    booksSummary,
    mediaSummary,
    collections,
    ensureDashboardLoaded,
    ensurePlansLoaded,
    ensureCollectionsLoaded,
  } = useBookselfMobile();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    void ensureDashboardLoaded();
    void ensurePlansLoaded();
    void ensureCollectionsLoaded();
  }, [ensureCollectionsLoaded, ensureDashboardLoaded, ensurePlansLoaded]);

  const overview = useMemo(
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

  const filteredItems = useMemo(() => {
    return overview.items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter === 'unlocked' && !item.unlocked) return false;
      if (statusFilter === 'locked' && item.unlocked) return false;
      return true;
    });
  }, [categoryFilter, overview.items, statusFilter]);

  async function handleRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([ensureDashboardLoaded(), ensurePlansLoaded(), ensureCollectionsLoaded()]);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Conquistas',
          headerRight: () => (
            <Button
              accessibilityLabel="Programar alertas de leitura"
              icon="notifications-outline"
              size="icon"
              variant="ghost"
              onPress={() => router.navigate('/(tabs)/account?sheet=reminders' as unknown as Href)}
            />
          ),
        }}
      />
      <ScreenScrollView
        refreshing={refreshing}
        onRefresh={() => void handleRefresh()}
        contentContainerStyle={{ gap: 18, paddingBottom: 32 }}
      >
        {/* Hero Rank Card */}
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
              gap: 12,
            }}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.featureAccent }}>
                Nível {overview.rank.level}
              </Text>
              <Text
                accessibilityRole="header"
                style={{
                  fontSize: scaleFont(22),
                  fontWeight: '700',
                  color: colors.featureForeground,
                }}
              >
                {overview.rank.title}
              </Text>
              <Text style={{ fontSize: 13, color: colors.featureMuted }}>
                {overview.unlockedCount} de {overview.totalCount} badges desbloqueados ·{' '}
                {overview.totalPoints} pts
              </Text>
            </View>
            <View
              style={{
                width: 48,
                height: 48,
                borderRadius: 14,
                backgroundColor: 'rgba(255,255,255,0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="trophy" size={24} color={colors.featureAccent} accessible={false} />
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <ProgressBar
              value={overview.rank.progressPercentage}
              label="Progresso de nível"
              valueText={`${overview.rank.progressPercentage}%`}
              tone="feature"
              height={7}
            />
            <Text style={{ fontSize: 12, color: colors.featureMuted }}>
              {overview.rank.nextLevelPoints !== null && overview.rank.nextTitle
                ? `Próximo nível: ${overview.rank.nextTitle} (${overview.rank.nextLevelPoints} pts)`
                : 'Nível máximo alcançado na biblioteca.'}
            </Text>
          </View>

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            {[
              {
                label: 'Capítulos',
                value: `${overview.stats.bibleChaptersRead}/${TOTAL_BIBLE_CHAPTERS}`,
              },
              {
                label: 'Páginas lidas',
                value: overview.stats.pagesReadTotal.toLocaleString('pt-BR'),
              },
              {
                label: 'Livros concluídos',
                value: String(overview.stats.booksCompleted),
              },
              {
                label: 'Sequência',
                value: `${overview.stats.bibleCurrentStreakDays}d`,
              },
            ].map((stat) => (
              <View
                key={stat.label}
                style={{
                  width: '48%',
                  borderRadius: 12,
                  backgroundColor: 'rgba(255,255,255,0.08)',
                  padding: 10,
                  gap: 2,
                }}
              >
                <Text style={{ fontSize: 11, color: colors.featureMuted }}>{stat.label}</Text>
                <Text
                  style={{
                    fontSize: 17,
                    fontWeight: '700',
                    color: colors.featureForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {stat.value}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* Almost there carousel */}
        {overview.nextUp.length > 0 ? (
          <View style={{ gap: 10 }}>
            <Text
              accessibilityRole="header"
              style={{
                fontSize: scaleFont(16),
                fontWeight: '600',
                color: colors.foreground,
              }}
            >
              Quase lá
            </Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {overview.nextUp.map((item) => (
                <Card key={item.id} style={{ width: 230, gap: 8 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 10,
                        backgroundColor: colors.surfaceSubtle,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name={resolveAchievementIcon(item.icon)}
                        size={17}
                        color={colors.foreground}
                        accessible={false}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.foreground }}
                    >
                      {item.title}
                    </Text>
                  </View>
                  <ProgressBar
                    value={item.percentage}
                    label={`Progresso de ${item.title}`}
                    valueText={`${item.percentage}%`}
                    tone="success"
                    height={5}
                  />
                  <Text
                    style={{
                      fontSize: 12,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.progressLabel} ({item.percentage}%)
                  </Text>
                </Card>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Filters */}
        <View style={{ gap: 10 }}>
          <FilterList>
            {CATEGORY_ORDER.map((cat) => {
              const count =
                cat === 'all'
                  ? `${overview.unlockedCount}/${overview.totalCount}`
                  : `${overview.byCategory[cat].unlocked}/${overview.byCategory[cat].total}`;
              const label = cat === 'all' ? 'Todos' : ACHIEVEMENT_CATEGORY_LABELS[cat];
              return (
                <FilterChip
                  key={cat}
                  label={`${label} (${count})`}
                  active={categoryFilter === cat}
                  onPress={() => setCategoryFilter(cat)}
                />
              );
            })}
          </FilterList>

          <SegmentedControl
            role="tab"
            label="Filtrar por status da conquista"
            value={statusFilter}
            onValueChange={setStatusFilter}
            options={[
              { value: 'all', label: 'Todos' },
              { value: 'unlocked', label: 'Desbloqueados' },
              { value: 'locked', label: 'Em progresso' },
            ]}
          />
        </View>

        {/* Badges list */}
        <View style={{ gap: 10 }}>
          {filteredItems.length === 0 ? (
            <EmptyState
              icon="trophy-outline"
              title="Nenhuma conquista neste filtro"
              description="Altere a categoria ou o status para explorar todos os badges."
              actionLabel="Mostrar todos"
              onAction={() => {
                setCategoryFilter('all');
                setStatusFilter('all');
              }}
            />
          ) : (
            filteredItems.map((item) => <AchievementCard key={item.id} item={item} />)
          )}
        </View>

        {/* Alert shortcut */}
        <Card subtle style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 10,
                backgroundColor: colors.card,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="notifications-outline" size={18} color={colors.foreground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                Quer manter o ritmo?
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Programe alertas diários ou semanais para livros e Bíblia.
              </Text>
            </View>
          </View>
          <Button
            label="Programar alertas"
            icon="notifications-outline"
            variant="outline"
            onPress={() => router.navigate('/(tabs)/account?sheet=reminders' as unknown as Href)}
          />
        </Card>
      </ScreenScrollView>
    </>
  );
}
