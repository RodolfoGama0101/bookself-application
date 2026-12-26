import { MEDIA_CATALOG_UNAVAILABLE } from '@bookself/api-client';
import {
  buildCreateMediaInputFromSuggestion,
  buildDeleteMediaCopy,
  type CatalogMediaType,
  computeMediaTypeCounts,
  computeNextEpisodeUpdate,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  formatSeriesPosition,
  getExternalMediaKey,
  getStatusTone,
  MEDIA_SEARCH_SOURCE_LABELS,
  MEDIA_STATUS_LABELS as STATUS_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
  pickWatchingNowSeries,
  resolveDiscoverRecommendationContext,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { MobileAddMediaSheet } from '../../src/components/mobile-add-media-sheet';
import { MobileCover } from '../../src/components/mobile-cover';
import { MobileItemCollections } from '../../src/components/mobile-item-collections';
import { MobileJsonImportSheet } from '../../src/components/mobile-json-import-sheet';
import { MobileMediaDetailSheet } from '../../src/components/mobile-media-detail-sheet';
import { MobileMediaDiscoveries } from '../../src/components/mobile-media-discoveries';
import { MobileRankingView } from '../../src/components/mobile-ranking-view';
import { MobileWatchingNowCard } from '../../src/components/mobile-watching-now-card';
import { MobileItemSyncBadge, SyncStatusCard } from '../../src/components/sync-status-card';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  PageHeader,
  ProgressBar,
  Screen,
  ScreenList,
  SegmentedControl,
  showAlertDialog,
  SkeletonBox,
} from '../../src/components/ui';
import { type MediaItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type ViewMode = 'saved' | 'explore' | 'rankings';
type ExploreTypeFilter = 'all' | CatalogMediaType;

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const TYPE_PLURAL_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  series: 'Séries',
};

const EXPLORE_CHIPS: ReadonlyArray<{
  value: ExploreTypeFilter;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
}> = [
  { value: 'all', label: 'Todos', icon: 'grid-outline' },
  { value: 'movie', label: 'Filmes', icon: 'film-outline' },
  { value: 'series', label: 'Séries', icon: 'tv-outline' },
];

type ExploreCatalogResult = {
  key: string;
  items: MediaSearchSuggestion[];
  counts: Record<ExploreTypeFilter, number | null>;
  failed: boolean;
};

export default function MediaTabScreen() {
  const {
    mediaItems,
    mediaSummary,
    mediaFilter,
    mediaHasMore,
    mediaLoading,
    mediaLoadingMore,
    mediaError,
    collections,
    ensureMediaLoaded,
    ensureCollectionsLoaded,
    setMediaFilter,
    loadMoreMedia,
    retryMedia,
    addMediaItem,
    advanceEpisode,
    updateMediaPatch,
    markMediaCompleted,
    deleteMediaItem,
    getItemSyncState,
    discoverExternalMedia,
    searchExternalMedia,
  } = useBookselfMobile();

  useEffect(() => {
    void ensureMediaLoaded();
    void ensureCollectionsLoaded();
  }, [ensureCollectionsLoaded, ensureMediaLoaded]);

  const { colors } = useMobileTheme();
  const params = useLocalSearchParams<{ item?: string; mode?: string }>();

  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    params.mode === 'explore' ? 'explore' : params.mode === 'ranking' ? 'rankings' : 'saved',
  );
  const [detailState, setDetailState] = useState<
    { kind: 'saved'; itemId: string } | { kind: 'catalog'; item: MediaSearchSuggestion } | null
  >(() => (params.item ? { kind: 'saved', itemId: params.item } : null));

  useEffect(() => {
    if (params.mode === 'explore') setViewMode('explore');
    else if (params.mode === 'ranking') setViewMode('rankings');
  }, [params.mode]);

  useEffect(() => {
    if (params.item) {
      setDetailState({ kind: 'saved', itemId: params.item });
    }
  }, [params.item]);
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [showImportSheet, setShowImportSheet] = useState(false);

  const [exploreType, setExploreType] = useState<ExploreTypeFilter>('all');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveResult, setLiveResult] = useState<ExploreCatalogResult | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const lastConsumedReloadNonceRef = useRef(0);
  const query = exploreQuery.trim();
  const queryLength = [...query].length;
  const catalogKey = JSON.stringify([exploreType, query, reloadNonce]);
  const currentResult = liveResult?.key === catalogKey ? liveResult : null;

  const [savedSearchInput, setSavedSearchInput] = useState(mediaFilter.query);
  const [actionBanner, setActionBanner] = useState<{
    tone: 'success' | 'warning' | 'destructive';
    message: string;
  } | null>(null);
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);
  const deletingMediaRef = useRef<string | null>(null);
  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [savingLiveId, setSavingLiveId] = useState<string | null>(null);

  const [discoveryOverride, setDiscoveryOverride] = useState<CatalogMediaType | null>(null);
  const [discoveryCache, setDiscoveryCache] = useState<
    Partial<Record<CatalogMediaType, MediaSearchSuggestion[]>>
  >({});
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState(false);
  const [discoveryNonce, setDiscoveryNonce] = useState(0);
  const lastConsumedDiscoveryNonceRef = useRef(0);

  useEffect(() => {
    setSavedSearchInput(mediaFilter.query);
  }, [mediaFilter.query]);

  useEffect(() => {
    if (savedSearchInput === mediaFilter.query) return;
    const timer = setTimeout(() => {
      setMediaFilter({ query: savedSearchInput });
    }, 300);
    return () => clearTimeout(timer);
  }, [mediaFilter.query, savedSearchInput, setMediaFilter]);

  async function executeDeleteMedia(itemId: string) {
    if (deletingMediaRef.current === itemId) return;
    deletingMediaRef.current = itemId;
    setDeletingMediaId(itemId);
    try {
      const outcome = await deleteMediaItem(itemId);
      if (detailState?.kind === 'saved' && detailState.itemId === itemId) {
        setDetailState(null);
      }
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? 'Remoção salva na fila pendente para envio ao reconectar.'
            : 'Mídia removida da sua lista.',
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível remover a mídia.'));
    } finally {
      if (deletingMediaRef.current === itemId) {
        deletingMediaRef.current = null;
      }
      setDeletingMediaId((current) => (current === itemId ? null : current));
    }
  }

  function confirmDeleteMedia(item: MediaItem) {
    if (deletingMediaRef.current === item.id) return;
    const copy = buildDeleteMediaCopy({
      title: item.title,
      type: item.type,
      statusLabel: STATUS_LABELS[item.status],
      currentEpisode: item.details.currentEpisode,
      totalEpisodes: item.details.totalEpisodes,
      rating: item.rating ?? null,
      hasNotes: item.notes.trim().length > 0,
    });
    showAlertDialog(copy, () => void executeDeleteMedia(item.id));
  }

  useEffect(() => {
    if (viewMode !== 'explore' || queryLength === 1) return;
    const controller = new AbortController();
    const bypassCache = reloadNonce > lastConsumedReloadNonceRef.current;
    const timer = setTimeout(
      () => {
        const fetchCatalog = async (): Promise<ExploreCatalogResult> => {
          if (exploreType === 'all') {
            const isSearch = queryLength >= 2;
            const types: readonly CatalogMediaType[] = ['movie', 'series'];
            const settled = await Promise.allSettled(
              types.map((type) => {
                const options = {
                  limit: isSearch ? 4 : 12,
                  signal: controller.signal,
                  ...(bypassCache ? { bypassCache: true } : {}),
                };
                return isSearch
                  ? searchExternalMedia(type, query, options)
                  : discoverExternalMedia(type, options);
              }),
            );

            const lists: MediaSearchSuggestion[][] = [];
            const counts: Record<ExploreTypeFilter, number | null> = {
              all: 0,
              movie: null,
              series: null,
            };
            let succeeded = 0;

            settled.forEach((result, idx) => {
              const type = types[idx];
              if (!type) return;
              if (result.status === 'fulfilled') {
                succeeded += 1;
                const sliced = isSearch ? result.value : result.value.slice(0, 4);
                lists.push(sliced);
                counts[type] = sliced.length;
              }
            });

            if (succeeded === 0) {
              return {
                key: catalogKey,
                items: [],
                counts: { all: null, movie: null, series: null },
                failed: true,
              };
            }

            const merged = mergeMediaSuggestions(lists, 12);
            counts.all = merged.length;
            return { key: catalogKey, items: merged, counts, failed: false };
          }

          const options = {
            limit: 12,
            signal: controller.signal,
            ...(bypassCache ? { bypassCache: true } : {}),
          };
          const items =
            queryLength >= 2
              ? await searchExternalMedia(exploreType, query, options)
              : await discoverExternalMedia(exploreType, options);
          return {
            key: catalogKey,
            items,
            counts: {
              all: null,
              movie: exploreType === 'movie' ? items.length : null,
              series: exploreType === 'series' ? items.length : null,
            },
            failed: false,
          };
        };

        void fetchCatalog().then(
          (result) => {
            if (!controller.signal.aborted) {
              lastConsumedReloadNonceRef.current = reloadNonce;
              setLiveResult(result);
            }
          },
          () => {
            if (!controller.signal.aborted) {
              lastConsumedReloadNonceRef.current = reloadNonce;
              setLiveResult({
                key: catalogKey,
                items: [],
                counts: { all: null, movie: null, series: null },
                failed: true,
              });
            }
          },
        );
      },
      queryLength >= 2 ? 280 : 0,
    );

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    catalogKey,
    discoverExternalMedia,
    exploreType,
    query,
    queryLength,
    reloadNonce,
    searchExternalMedia,
    viewMode,
  ]);

  const savedLookup = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of mediaItems) {
      if (item.externalSource) {
        map.set(
          getExternalMediaKey(item.type, item.externalSource.provider, item.externalSource.id),
          item,
        );
      }
    }
    return map;
  }, [mediaItems]);

  const savedTypeCounts = useMemo(
    () => computeMediaTypeCounts(mediaItems, mediaSummary, mediaFilter, mediaHasMore),
    [mediaFilter, mediaHasMore, mediaItems, mediaSummary],
  );

  const watchingNowSeries = useMemo(() => pickWatchingNowSeries(mediaItems), [mediaItems]);

  const totalCount = mediaSummary?.total ?? mediaItems.length;
  const inProgressCount =
    mediaSummary?.inProgress ?? mediaItems.filter((item) => item.status === 'in_progress').length;
  const completedCount =
    mediaSummary?.completed ?? mediaItems.filter((item) => item.status === 'completed').length;

  const hasSavedFilter =
    mediaFilter.type !== 'all' ||
    mediaFilter.status !== 'all' ||
    mediaFilter.query.trim().length > 0 ||
    mediaFilter.collectionId.trim().length > 0;

  const discoverContext = useMemo(
    () =>
      resolveDiscoverRecommendationContext(
        mediaItems,
        discoveryOverride ?? mediaFilter.type,
        mediaSummary,
      ),
    [discoveryOverride, mediaFilter.type, mediaItems, mediaSummary],
  );

  const activeDiscoveryType = discoveryOverride ?? discoverContext.mediaType;
  const cachedDiscoveries = discoveryCache[activeDiscoveryType] ?? null;

  useEffect(() => {
    if (viewMode !== 'saved' || cachedDiscoveries !== null) return;
    const controller = new AbortController();
    const bypassCache = discoveryNonce > lastConsumedDiscoveryNonceRef.current;
    setDiscoveryLoading(true);
    setDiscoveryError(false);
    void discoverExternalMedia(activeDiscoveryType, {
      limit: 12,
      signal: controller.signal,
      ...(bypassCache ? { bypassCache: true } : {}),
    }).then(
      (items) => {
        if (controller.signal.aborted) return;
        lastConsumedDiscoveryNonceRef.current = discoveryNonce;
        setDiscoveryCache((prev) => ({ ...prev, [activeDiscoveryType]: items }));
        setDiscoveryLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        lastConsumedDiscoveryNonceRef.current = discoveryNonce;
        setDiscoveryError(true);
        setDiscoveryLoading(false);
      },
    );
    return () => controller.abort();
  }, [activeDiscoveryType, cachedDiscoveries, discoverExternalMedia, discoveryNonce, viewMode]);

  async function runMediaAction(
    label: string,
    action: () => Promise<{ status: 'saved' | 'queued' }>,
  ) {
    try {
      const outcome = await action();
      setActionBanner({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${label} salvo na fila pendente (aguardando rede).`
            : `${label} confirmado.`,
      });
    } catch (err) {
      const msg = extractApiErrorMessage(err, `Não foi possível concluir: ${label}.`);
      setActionBanner({ tone: 'destructive', message: msg });
      Alert.alert('Erro ao salvar', msg, [
        { text: 'Fechar', style: 'cancel' },
        { text: 'Tentar novamente', onPress: () => void runMediaAction(label, action) },
      ]);
    }
  }

  async function handleAdvanceEpisode(item: MediaItem) {
    if (advancingId) return;
    const next = computeNextEpisodeUpdate(item);
    if (!next) return;
    setAdvancingId(item.id);
    try {
      await runMediaAction(
        next.completed
          ? `Conclusão de "${item.title}" (${next.displayLabel})`
          : `"${item.title}" (${next.displayLabel})`,
        () => advanceEpisode(item.id),
      );
    } finally {
      setAdvancingId((current) => (current === item.id ? null : current));
    }
  }

  async function handleSaveFromLive(item: MediaSearchSuggestion, status: MediaStatus) {
    const parsed = buildCreateMediaInputFromSuggestion(item, status);
    if (!parsed.success) {
      Alert.alert('Dados inválidos', parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }
    setSavingLiveId(item.id);
    try {
      await runMediaAction(`"${item.title}"`, () => addMediaItem(parsed.data));
    } finally {
      setSavingLiveId((current) => (current === item.id ? null : current));
    }
  }

  function renderLiveItem({ item }: { item: MediaSearchSuggestion }) {
    const saved = savedLookup.get(getExternalMediaKey(item.type, item.source, item.id));
    const tone = saved ? getStatusTone(saved.status) : null;
    const isSaving = savingLiveId === item.id;

    return (
      <Card style={{ marginBottom: 12, gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ver detalhes de ${item.title}`}
          onPress={() => setDetailState({ kind: 'catalog', item })}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 }}>
            <MobileCover
              type={item.type}
              title={item.title}
              coverUrl={item.coverUrl}
              width={64}
              height={96}
            />

            <View style={{ flex: 1, gap: 3 }}>
              <View
                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}
              >
                <Badge label={TYPE_LABELS[item.type]} tone="muted" />
                {item.externalRating ? (
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: colors.warning,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    ★ {item.externalRating.toFixed(1)}
                  </Text>
                ) : null}
              </View>

              <Text
                numberOfLines={2}
                style={{
                  fontSize: 16,
                  fontWeight: '600',
                  color: colors.foreground,
                }}
              >
                {item.title}
              </Text>

              {item.originalTitle &&
              item.originalTitle.toLowerCase() !== item.title.toLowerCase() ? (
                <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                  {item.originalTitle}
                </Text>
              ) : null}

              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
                {item.creator ?? TYPE_LABELS[item.type]}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
                {item.releaseYear ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.releaseYear}
                  </Text>
                ) : null}
                {item.runtimeMinutes ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.runtimeMinutes} min
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          {saved && tone ? (
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Badge label={STATUS_LABELS[saved.status]} tone={tone} />
              <MobileItemSyncBadge state={getItemSyncState('media', saved.id)} />
            </View>
          ) : null}
        </Pressable>

        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
          Fonte: {MEDIA_SEARCH_SOURCE_LABELS[item.source]}
        </Text>

        {item.description ? (
          <Text numberOfLines={2} style={{ fontSize: 12, color: colors.mutedForeground }}>
            {item.description}
          </Text>
        ) : null}

        {saved ? (
          <MobileItemCollections
            itemId={saved.id}
            itemTitle={saved.title}
            itemType={saved.type}
            collectionIds={saved.collectionIds}
            closedLabel="+ Coleção"
            openLabel="Fechar"
            onBanner={setActionBanner}
          />
        ) : null}

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: 10,
          }}
        >
          {!saved ? (
            <>
              <Button
                label={isSaving ? 'Salvando...' : 'Salvar na lista'}
                testID="media-save-catalog-item"
                variant="primary"
                icon="add"
                disabled={isSaving}
                onPress={() => void handleSaveFromLive(item, 'planned')}
              />
              <Button
                label="Concluído"
                variant="secondary"
                icon="checkmark-circle-outline"
                disabled={isSaving}
                onPress={() => void handleSaveFromLive(item, 'completed')}
              />
            </>
          ) : (
            <>
              {saved.status !== 'completed' ? (
                <Button
                  label="Concluir"
                  variant="secondary"
                  icon="checkmark-circle-outline"
                  onPress={() =>
                    void runMediaAction(`Conclusão de "${saved.title}"`, () =>
                      markMediaCompleted(saved.id),
                    )
                  }
                />
              ) : null}
              <Button
                label={deletingMediaId === saved.id ? 'Removendo...' : 'Remover'}
                variant="destructive"
                icon="trash-outline"
                disabled={deletingMediaId === saved.id}
                onPress={() => confirmDeleteMedia(saved)}
              />
            </>
          )}
        </View>
      </Card>
    );
  }

  function renderSavedMedia({ item }: { item: MediaItem }) {
    const position = formatSeriesPosition(item.details);
    const nextEpisode = computeNextEpisodeUpdate(item);
    const tone = getStatusTone(item.status);
    const isAdvancing = advancingId === item.id;

    return (
      <Card style={{ marginBottom: 12, gap: 12 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Ver detalhes de ${item.title}`}
          onPress={() => setDetailState({ kind: 'saved', itemId: item.id })}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 }}>
            <MobileCover
              type={item.type}
              title={item.title}
              coverUrl={item.coverUrl}
              width={64}
              height={96}
            />

            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge label={TYPE_LABELS[item.type]} tone="muted" />
                <Badge label={STATUS_LABELS[item.status]} tone={tone} />
                {item.type === 'series' && position.badge ? (
                  <Badge label={position.badge} tone="secondary" />
                ) : null}
                {item.rating ? (
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: '700',
                      color: colors.warning,
                      fontVariant: ['tabular-nums'],
                      alignSelf: 'center',
                    }}
                  >
                    ★ {item.rating.toFixed(1)}
                  </Text>
                ) : null}
              </View>

              <Text
                numberOfLines={2}
                style={{
                  fontSize: 16,
                  fontWeight: '600',
                  color: colors.foreground,
                }}
              >
                {item.title}
              </Text>

              {item.details.originalTitle &&
              item.details.originalTitle.toLowerCase() !== item.title.toLowerCase() ? (
                <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                  {item.details.originalTitle}
                </Text>
              ) : null}

              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
                {item.details.creator || TYPE_LABELS[item.type]}
                {item.details.releaseYear ? ` · ${item.details.releaseYear}` : ''}
                {item.type === 'movie' && item.details.runtimeMinutes
                  ? ` · ${item.details.runtimeMinutes} min`
                  : ''}
              </Text>

              {item.tags.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 }}>
                  {item.tags.slice(0, 3).map((tag) => (
                    <Badge key={tag} label={tag} tone="secondary" />
                  ))}
                </View>
              ) : null}

              {item.notes.trim().length > 0 ? (
                <Text
                  numberOfLines={2}
                  style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}
                >
                  {item.notes.trim()}
                </Text>
              ) : null}
            </View>
          </View>

          <MobileItemSyncBadge state={getItemSyncState('media', item.id)} />
        </Pressable>

        {item.type === 'series' &&
        position.progressLabel !== null &&
        position.percentage !== null ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text
                style={{
                  fontSize: 12,
                  color: colors.mutedForeground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.progressLabel}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: colors.success,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.percentage}%
              </Text>
            </View>
            <ProgressBar
              value={position.percentage}
              label={`Progresso em ${item.title}`}
              valueText={`${position.progressLabel} (${position.percentage}%)`}
              tone="success"
            />
          </View>
        ) : null}

        <MobileItemCollections
          itemId={item.id}
          itemTitle={item.title}
          itemType={item.type}
          collectionIds={item.collectionIds}
          closedLabel="+ Coleção"
          openLabel="Fechar"
          onBanner={setActionBanner}
        />

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: 12,
          }}
        >
          {item.type === 'series' && item.status !== 'completed' && nextEpisode ? (
            <Button
              label={isAdvancing ? 'Salvando...' : '+1 ep'}
              icon="play-skip-forward-outline"
              variant="secondary"
              disabled={isAdvancing}
              onPress={() => void handleAdvanceEpisode(item)}
            />
          ) : null}

          {item.status !== 'completed' ? (
            <Button
              label="Concluir"
              variant="outline"
              icon="checkmark-circle-outline"
              onPress={() =>
                void runMediaAction(`Conclusão de "${item.title}"`, () =>
                  markMediaCompleted(item.id),
                )
              }
            />
          ) : null}

          <Button
            label="Detalhes"
            variant="ghost"
            onPress={() => setDetailState({ kind: 'saved', itemId: item.id })}
          />

          <Button
            label={deletingMediaId === item.id ? 'Removendo...' : 'Remover'}
            variant="destructive"
            icon="trash-outline"
            disabled={deletingMediaId === item.id}
            onPress={() => confirmDeleteMedia(item)}
          />
        </View>
      </Card>
    );
  }

  const activeTypeFilter: ExploreTypeFilter = viewMode === 'saved' ? mediaFilter.type : exploreType;
  const activeTypeCounts =
    viewMode === 'saved'
      ? savedTypeCounts
      : (currentResult?.counts ?? { all: null, movie: null, series: null });
  const searchValue = viewMode === 'saved' ? savedSearchInput : exploreQuery;

  const discoveriesSection = (
    <MobileMediaDiscoveries
      context={discoverContext}
      activeType={activeDiscoveryType}
      onSelectType={(type) => setDiscoveryOverride(type)}
      suggestions={cachedDiscoveries}
      loading={discoveryLoading && cachedDiscoveries === null}
      error={discoveryError && cachedDiscoveries === null}
      savedLookup={savedLookup}
      savingId={savingLiveId}
      onRetry={() => setDiscoveryNonce((value) => value + 1)}
      onSave={(item) => handleSaveFromLive(item, 'planned')}
      onOpenExplore={(type) => {
        setExploreType(type);
        setViewMode('explore');
      }}
      onOpenDetails={(suggestion) => setDetailState({ kind: 'catalog', item: suggestion })}
    />
  );

  const listHeader = (
    <View style={{ gap: 12, marginBottom: 12 }}>
      <PageHeader
        title="Mídias"
        description={`${totalCount} ${totalCount === 1 ? 'item' : 'itens'} · ${inProgressCount} em andamento · ${completedCount} concluídos`}
        action={
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Button
              label="Importar"
              icon="cloud-upload-outline"
              variant="outline"
              testID="media-import"
              accessibilityLabel="Importar filmes e séries"
              onPress={() => setShowImportSheet(true)}
            />
            <Button
              label="Adicionar"
              icon="add"
              testID="media-new"
              accessibilityLabel="Adicionar mídia"
              onPress={() => setShowAddSheet(true)}
            />
          </View>
        }
      />

      {actionBanner ? (
        <AlertBanner
          tone={actionBanner.tone === 'destructive' ? 'error' : actionBanner.tone}
          message={actionBanner.message}
          onDismiss={() => setActionBanner(null)}
        />
      ) : null}

      <SyncStatusCard compact />

      <SegmentedControl
        role="tab"
        label="Modo de visualização"
        value={viewMode}
        onValueChange={setViewMode}
        options={[
          {
            value: 'saved',
            label: `Minha lista (${totalCount})`,
            icon: 'bookmark-outline',
            testID: 'media-mode-saved',
          },
          {
            value: 'explore',
            label: 'Explorar',
            icon: 'compass-outline',
            testID: 'media-mode-explore',
          },
          {
            value: 'rankings',
            label: 'Ranking',
            icon: 'trophy-outline',
            testID: 'media-mode-rankings',
          },
        ]}
      />

      {viewMode === 'rankings' ? (
        <MobileRankingView
          mediaType="movie"
          onOpenItem={(itemId) => setDetailState({ kind: 'saved', itemId })}
          candidates={mediaItems
            .filter((m) => m.status === 'completed' && m.type === 'movie')
            .map((m) => ({
              id: m.id,
              title: m.title,
              subtitle: m.details.creator ?? null,
              coverUrl: m.coverUrl ?? null,
            }))}
        />
      ) : null}

      {viewMode !== 'rankings' ? (
        <>
          {viewMode === 'saved' && watchingNowSeries.length > 0 ? (
            <MobileWatchingNowCard
              seriesList={watchingNowSeries}
              advancingId={advancingId}
              onAdvanceEpisode={handleAdvanceEpisode}
              onOpenDetails={(series) => setDetailState({ kind: 'saved', itemId: series.id })}
            />
          ) : null}

          <InputField
            icon="search-outline"
            placeholder={
              viewMode === 'saved'
                ? 'Buscar por título ou criador...'
                : exploreType === 'all'
                  ? 'Buscar filmes e séries...'
                  : exploreType === 'movie'
                    ? 'Buscar filmes ao vivo...'
                    : 'Buscar séries ao vivo...'
            }
            maxLength={200}
            value={searchValue}
            onChangeText={(nextValue) => {
              if (viewMode === 'saved') {
                setSavedSearchInput(nextValue);
              } else {
                setExploreQuery(nextValue);
              }
            }}
            rightAdornment={
              searchValue ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Limpar busca"
                  onPress={() => {
                    if (viewMode === 'saved') {
                      setSavedSearchInput('');
                    } else {
                      setExploreQuery('');
                    }
                  }}
                  style={{
                    minWidth: DESIGN_TOKENS.layout.minTouchTarget,
                    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: 8,
                  }}
                >
                  <Ionicons
                    name="close-circle"
                    size={18}
                    color={colors.mutedForeground}
                    accessible={false}
                  />
                </Pressable>
              ) : null
            }
          />

          <FilterList>
            {EXPLORE_CHIPS.map((chip) => {
              const count = activeTypeCounts[chip.value];
              const label = count !== null ? `${chip.label} (${count})` : chip.label;
              return (
                <FilterChip
                  key={chip.value}
                  label={label}
                  icon={chip.icon}
                  active={activeTypeFilter === chip.value}
                  onPress={() => {
                    if (viewMode === 'saved') {
                      setMediaFilter({ type: chip.value });
                    } else {
                      setExploreType(chip.value);
                    }
                  }}
                />
              );
            })}
          </FilterList>

          {viewMode === 'explore' ? (
            <Button
              label="Atualizar catálogo"
              icon="refresh-outline"
              variant="outline"
              size="sm"
              onPress={() => setReloadNonce((value) => value + 1)}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : null}

          {viewMode === 'saved' ? (
            <>
              <FilterList>
                {(['all', 'in_progress', 'planned', 'completed', 'paused', 'dropped'] as const).map(
                  (status) => (
                    <FilterChip
                      key={status}
                      label={status === 'all' ? 'Todos os status' : STATUS_LABELS[status]}
                      active={mediaFilter.status === status}
                      onPress={() => setMediaFilter({ status })}
                    />
                  ),
                )}
              </FilterList>

              {collections.length > 0 ? (
                <FilterList>
                  <FilterChip
                    label="Todas as coleções"
                    icon="layers-outline"
                    active={mediaFilter.collectionId === ''}
                    onPress={() => setMediaFilter({ collectionId: '' })}
                  />
                  {collections
                    .filter(
                      (col) =>
                        col.allowedTypes.length === 0 || col.allowedTypes.some((t) => t !== 'book'),
                    )
                    .map((col) => (
                      <FilterChip
                        key={col.id}
                        label={`${col.name} (${col.itemCount})`}
                        active={mediaFilter.collectionId === col.id}
                        onPress={() => setMediaFilter({ collectionId: col.id })}
                      />
                    ))}
                </FilterList>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );

  const activeDetailSaved = useMemo(() => {
    if (!detailState) return null;
    if (detailState.kind === 'saved') {
      return mediaItems.find((item) => item.id === detailState.itemId) ?? null;
    }
    return (
      savedLookup.get(
        getExternalMediaKey(detailState.item.type, detailState.item.source, detailState.item.id),
      ) ?? null
    );
  }, [detailState, mediaItems, savedLookup]);
  const activeDetailCatalog = detailState?.kind === 'catalog' ? detailState.item : null;

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        {viewMode === 'rankings' ? (
          <ScreenList
            data={[]}
            keyExtractor={(item: MediaItem) => item.id}
            renderItem={renderSavedMedia}
            ListHeaderComponent={listHeader}
          />
        ) : viewMode === 'explore' ? (
          <ScreenList
            data={queryLength === 1 ? [] : (currentResult?.items ?? [])}
            initialNumToRender={6}
            windowSize={5}
            refreshing={!currentResult && queryLength !== 1 && liveResult !== null}
            onRefresh={() => setReloadNonce((value) => value + 1)}
            keyExtractor={(item) => item.id}
            renderItem={renderLiveItem}
            ListHeaderComponent={listHeader}
            ListEmptyComponent={
              queryLength === 1 ? (
                <AlertBanner tone="info" message="Digite pelo menos 2 caracteres para buscar." />
              ) : !currentResult ? (
                <View style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
                  <ActivityIndicator color={colors.primary} size="large" />
                  <Text
                    accessibilityLiveRegion="polite"
                    style={{ fontSize: 13, color: colors.mutedForeground }}
                  >
                    {exploreType === 'all'
                      ? 'Carregando catálogo ao vivo...'
                      : `Carregando ${TYPE_PLURAL_LABELS[exploreType].toLowerCase()} ao vivo...`}
                  </Text>
                </View>
              ) : currentResult.failed ? (
                <EmptyState
                  icon="cloud-offline-outline"
                  title={MEDIA_CATALOG_UNAVAILABLE}
                  description="Tente consultar o catálogo novamente."
                  actionLabel="Tentar novamente"
                  onAction={() => setReloadNonce((value) => value + 1)}
                />
              ) : (
                <EmptyState
                  icon="film-outline"
                  title={query ? 'Nenhum resultado' : 'Nenhum título disponível'}
                  description={
                    query
                      ? 'Tente outro termo ou tipo de mídia.'
                      : 'Busque por um título ou escolha outro tipo de mídia.'
                  }
                  {...(query
                    ? { actionLabel: 'Ver catálogo', onAction: () => setExploreQuery('') }
                    : {})}
                />
              )
            }
          />
        ) : (
          <ScreenList
            data={mediaItems}
            initialNumToRender={6}
            windowSize={5}
            refreshing={mediaLoading && mediaItems.length > 0}
            onRefresh={() => {
              void retryMedia();
            }}
            keyExtractor={(item) => item.id}
            renderItem={renderSavedMedia}
            ListHeaderComponent={
              <>
                {listHeader}
                {mediaError && mediaItems.length > 0 ? (
                  <View style={{ marginBottom: 12 }}>
                    <AlertBanner
                      tone="error"
                      message={mediaError}
                      actionLabel="Tentar novamente"
                      onAction={retryMedia}
                    />
                  </View>
                ) : null}
              </>
            }
            ListEmptyComponent={
              mediaLoading ? (
                <View style={{ gap: 12, paddingVertical: 8 }}>
                  <SkeletonBox height={124} borderRadius={DESIGN_TOKENS.radius.lg} />
                  <SkeletonBox height={124} borderRadius={DESIGN_TOKENS.radius.lg} />
                </View>
              ) : mediaError ? (
                <EmptyState
                  icon="bookmark-outline"
                  title="Não foi possível carregar sua lista"
                  description={mediaError}
                  actionLabel="Tentar novamente"
                  onAction={retryMedia}
                />
              ) : mediaHasMore ? (
                <View style={{ gap: 16 }}>
                  <EmptyState
                    icon="bookmark-outline"
                    title="Nenhum item nesta fatia"
                    description="Continue a busca para verificar os próximos registros salvos."
                    actionLabel={mediaLoadingMore ? 'Buscando...' : 'Continuar busca'}
                    onAction={() => void loadMoreMedia()}
                  />
                  {discoveriesSection}
                </View>
              ) : (
                <View style={{ gap: 16 }}>
                  <EmptyState
                    icon="bookmark-outline"
                    title={
                      !hasSavedFilter
                        ? 'Sua lista está vazia'
                        : 'Nenhum item combina com os filtros'
                    }
                    description="Salve sugestões recomendadas abaixo ou explore o catálogo ao vivo."
                    actionLabel={
                      !hasSavedFilter
                        ? 'Explorar catálogo'
                        : savedSearchInput.trim().length >= 2
                          ? `Buscar "${savedSearchInput.trim()}" em Explorar`
                          : 'Limpar filtros'
                    }
                    onAction={() => {
                      if (!hasSavedFilter) {
                        setViewMode('explore');
                      } else if (savedSearchInput.trim().length >= 2) {
                        setExploreQuery(savedSearchInput.trim());
                        setViewMode('explore');
                      } else {
                        setSavedSearchInput('');
                        setMediaFilter({ type: 'all', status: 'all', query: '', collectionId: '' });
                      }
                    }}
                  />
                  {discoveriesSection}
                </View>
              )
            }
            ListFooterComponent={
              mediaItems.length > 0 ? (
                <View style={{ paddingTop: 8, gap: 16 }}>
                  <View style={{ alignItems: 'center', gap: 8 }}>
                    {mediaHasMore ? (
                      <Button
                        label={mediaLoadingMore ? 'Carregando...' : 'Carregar mais mídias'}
                        variant="outline"
                        disabled={mediaLoadingMore}
                        onPress={() => void loadMoreMedia()}
                      />
                    ) : (
                      <Text
                        style={{
                          fontSize: 12,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        Fim da lista • {mediaItems.length}{' '}
                        {mediaItems.length === 1 ? 'item carregado' : 'itens carregados'}
                      </Text>
                    )}
                  </View>
                  {discoveriesSection}
                </View>
              ) : undefined
            }
          />
        )}
      </View>

      <MobileMediaDetailSheet
        open={detailState !== null && (activeDetailSaved !== null || activeDetailCatalog !== null)}
        onClose={() => setDetailState(null)}
        savedItem={activeDetailSaved}
        catalogItem={activeDetailCatalog}
        syncState={activeDetailSaved ? getItemSyncState('media', activeDetailSaved.id) : undefined}
        advancing={activeDetailSaved ? advancingId === activeDetailSaved.id : false}
        savingCatalog={activeDetailCatalog ? savingLiveId === activeDetailCatalog.id : false}
        onQuickUpdate={async (item, patch, label) => {
          await runMediaAction(label, () => updateMediaPatch(item.id, patch));
        }}
        onAdvanceEpisode={handleAdvanceEpisode}
        onMarkCompleted={async (item) => {
          await runMediaAction(`Conclusão de "${item.title}"`, () => markMediaCompleted(item.id));
        }}
        onSaveFromCatalog={handleSaveFromLive}
        onRequestDelete={(item) => {
          setDetailState(null);
          confirmDeleteMedia(item);
        }}
        onBanner={setActionBanner}
      />

      <MobileAddMediaSheet
        open={showAddSheet}
        defaultType={viewMode === 'explore' ? exploreType : mediaFilter.type}
        onClose={() => setShowAddSheet(false)}
        onSearchMedia={searchExternalMedia}
        onCreateMedia={addMediaItem}
        onBanner={setActionBanner}
      />

      <MobileJsonImportSheet
        open={showImportSheet}
        onClose={() => setShowImportSheet(false)}
        defaultMode="media"
        allowModeSwitch
        onImported={(summary) =>
          setActionBanner({ tone: 'success', message: `Importação concluída: ${summary}` })
        }
      />
    </Screen>
  );
}
