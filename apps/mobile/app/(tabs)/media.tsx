import { MEDIA_CATALOG_UNAVAILABLE } from '@bookself/api-client';
import {
  buildCreateMediaInputFromSuggestion,
  buildDeleteMediaCopy,
  type CatalogMediaType,
  computeMediaTypeCounts,
  computeNextEpisodeUpdate,
  createMediaItemSchema,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  formatSeriesPosition,
  getExternalMediaKey,
  getStatusTone,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
  pickWatchingNowSeries,
  resolveDiscoverRecommendationContext,
  type UpdateMediaItemInput,
  updateMediaItemSchema,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { MobileCover } from '../../src/components/mobile-cover';
import { MobileItemCollections } from '../../src/components/mobile-item-collections';
import { MobileMediaDiscoveries } from '../../src/components/mobile-media-discoveries';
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
  Sheet,
  showAlertDialog,
  SkeletonBox,
} from '../../src/components/ui';
import { type MediaItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type ViewMode = 'saved' | 'explore';
type ExploreTypeFilter = 'all' | CatalogMediaType;

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  music: 'Música',
  series: 'Série',
};

const TYPE_PLURAL_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  music: 'Músicas',
  series: 'Séries',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const TYPE_ICON: Record<CatalogMediaType, ComponentProps<typeof Ionicons>['name']> = {
  movie: 'film-outline',
  music: 'musical-notes-outline',
  series: 'tv-outline',
};

const EXPLORE_CHIPS: ReadonlyArray<{
  value: ExploreTypeFilter;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
}> = [
  { value: 'all', label: 'Todos', icon: 'grid-outline' },
  { value: 'movie', label: 'Filmes', icon: 'film-outline' },
  { value: 'series', label: 'Séries', icon: 'tv-outline' },
  { value: 'music', label: 'Músicas', icon: 'musical-notes-outline' },
];

type ExploreCatalogResult = {
  key: string;
  items: MediaSearchSuggestion[];
  counts: Record<ExploreTypeFilter, number | null>;
  failed: boolean;
};

function MobileSeriesEditor({
  item,
  onSave,
}: {
  item: MediaItem;
  onSave: (progress: { season: number; episode: number } | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [season, setSeason] = useState(String(item.details.seriesProgress?.season ?? ''));
  const [episode, setEpisode] = useState(String(item.details.seriesProgress?.episode ?? ''));
  const [invalid, setInvalid] = useState(false);

  function save() {
    if (season === '' && episode === '') {
      onSave(null);
      setOpen(false);
      return;
    }
    if (
      !/^\d+$/.test(season) ||
      !/^\d+$/.test(episode) ||
      Number(season) > 5000 ||
      Number(episode) < 1 ||
      Number(episode) > 5000
    ) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setOpen(false);
    onSave({ season: Number(season), episode: Number(episode) });
  }

  return (
    <View style={{ gap: 8 }}>
      <Button
        label={
          item.details.seriesProgress
            ? `Temporada ${item.details.seriesProgress.season}, episódio ${item.details.seriesProgress.episode}`
            : 'Registrar temporada e episódio'
        }
        variant="outline"
        icon="options-outline"
        onPress={() => setOpen((value) => !value)}
      />
      {open ? (
        <>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <InputField
                label="Temporada"
                value={season}
                onChangeText={setSeason}
                keyboardType="number-pad"
              />
            </View>
            <View style={{ flex: 1 }}>
              <InputField
                label="Episódio"
                value={episode}
                onChangeText={setEpisode}
                keyboardType="number-pad"
                error={invalid ? 'Informe temporada (0+) e episódio (1+).' : null}
              />
            </View>
          </View>
          <Button label="Salvar posição" onPress={save} />
        </>
      ) : null}
    </View>
  );
}

function MobileMediaDetails({
  item,
  onSave,
}: {
  item: MediaItem;
  onSave: (patch: UpdateMediaItemInput) => void;
}) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [notes, setNotes] = useState(item.notes);
  const [tags, setTags] = useState(item.tags.join(', '));
  const [rating, setRating] = useState(String(item.rating ?? ''));
  const [status, setStatus] = useState(item.status);
  const [error, setError] = useState<string | null>(null);

  function save() {
    const result = updateMediaItemSchema.safeParse({
      title,
      notes,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      rating: rating === '' ? null : Number(rating),
      status,
    });
    if (!result.success) {
      setError('Confira o título, as tags e a nota de 1 a 5.');
      return;
    }
    setError(null);
    setOpen(false);
    onSave(result.data);
  }

  return (
    <View style={{ gap: 8 }}>
      <Button
        label={open ? 'Fechar detalhes' : 'Editar detalhes'}
        variant="outline"
        onPress={() => setOpen((value) => !value)}
      />
      {open ? (
        <>
          <InputField label="Título" value={title} onChangeText={setTitle} maxLength={200} />
          <InputField label="Tags separadas por vírgula" value={tags} onChangeText={setTags} />
          <InputField
            label="Notas"
            value={notes}
            onChangeText={setNotes}
            maxLength={5000}
            multiline
          />
          <InputField
            label="Nota de 1 a 5"
            value={rating}
            onChangeText={setRating}
            keyboardType="number-pad"
            error={error}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(STATUS_LABELS) as MediaStatus[]).map((choice) => (
              <FilterChip
                key={choice}
                label={STATUS_LABELS[choice]}
                active={status === choice}
                onPress={() => setStatus(choice)}
              />
            ))}
          </View>
          <Button label="Salvar detalhes" onPress={save} />
        </>
      ) : null}
    </View>
  );
}

export default function MediaTabScreen() {
  const router = useRouter();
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
  const serifFont = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

  const [viewMode, setViewMode] = useState<ViewMode>('saved');
  const [showManualSheet, setShowManualSheet] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualType, setManualType] = useState<CatalogMediaType>('movie');
  const [manualCreator, setManualCreator] = useState('');
  const [manualTotalEpisodes, setManualTotalEpisodes] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSaving, setManualSaving] = useState(false);

  const [exploreType, setExploreType] = useState<ExploreTypeFilter>('all');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveResult, setLiveResult] = useState<ExploreCatalogResult | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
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
    const timer = setTimeout(
      () => {
        const fetchCatalog = async (): Promise<ExploreCatalogResult> => {
          if (exploreType === 'all') {
            const perTypeLimit = 4;
            const types: readonly CatalogMediaType[] = ['movie', 'series', 'music'];
            const settled = await Promise.allSettled(
              types.map((type) => {
                const options = { limit: perTypeLimit, signal: controller.signal };
                return queryLength >= 2
                  ? searchExternalMedia(type, query, options)
                  : discoverExternalMedia(type, options);
              }),
            );

            const lists: MediaSearchSuggestion[][] = [];
            const counts: Record<ExploreTypeFilter, number | null> = {
              all: 0,
              movie: null,
              series: null,
              music: null,
            };
            let succeeded = 0;

            settled.forEach((result, idx) => {
              const type = types[idx];
              if (!type) return;
              if (result.status === 'fulfilled') {
                succeeded += 1;
                lists.push(result.value);
                counts[type] = result.value.length;
              }
            });

            if (succeeded === 0) {
              return {
                key: catalogKey,
                items: [],
                counts: { all: null, movie: null, series: null, music: null },
                failed: true,
              };
            }

            const merged = mergeMediaSuggestions(lists, 12);
            counts.all = merged.length;
            return { key: catalogKey, items: merged, counts, failed: false };
          }

          const options = { limit: 12, signal: controller.signal };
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
              music: exploreType === 'music' ? items.length : null,
            },
            failed: false,
          };
        };

        void fetchCatalog().then(
          (result) => {
            if (!controller.signal.aborted) setLiveResult(result);
          },
          () => {
            if (!controller.signal.aborted) {
              setLiveResult({
                key: catalogKey,
                items: [],
                counts: { all: null, movie: null, series: null, music: null },
                failed: true,
              });
            }
          },
        );
      },
      queryLength >= 2 ? 420 : 0,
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
    setDiscoveryLoading(true);
    setDiscoveryError(false);
    void discoverExternalMedia(activeDiscoveryType, { limit: 12, signal: controller.signal }).then(
      (items) => {
        if (controller.signal.aborted) return;
        setDiscoveryCache((prev) => ({ ...prev, [activeDiscoveryType]: items }));
        setDiscoveryLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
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
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 }}>
            {item.type === 'music' ? (
              <MobileCover
                type="music"
                title={item.title}
                coverUrl={item.coverUrl}
                width={68}
                height={68}
                framed
              />
            ) : (
              <MobileCover
                type={item.type}
                title={item.title}
                coverUrl={item.coverUrl}
                width={64}
                height={96}
              />
            )}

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
                  fontFamily: serifFont,
                  fontSize: 16,
                  fontWeight: '700',
                  color: colors.foreground,
                }}
              >
                {item.title}
              </Text>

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
                {item.totalTracks ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.totalTracks} faixas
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
        </View>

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
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, flex: 1 }}>
            {item.type === 'music' ? (
              <MobileCover
                type="music"
                title={item.title}
                coverUrl={item.coverUrl}
                width={68}
                height={68}
                framed
              />
            ) : (
              <MobileCover
                type={item.type}
                title={item.title}
                coverUrl={item.coverUrl}
                width={64}
                height={96}
              />
            )}

            <View style={{ flex: 1, gap: 3 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <Badge label={STATUS_LABELS[item.status]} tone={tone} />
                {item.type === 'series' && position.badge ? (
                  <Badge label={position.badge} tone="info" />
                ) : null}
              </View>

              <Text
                numberOfLines={2}
                style={{
                  fontFamily: serifFont,
                  fontSize: 16,
                  fontWeight: '700',
                  color: colors.foreground,
                }}
              >
                {item.title}
              </Text>

              <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
                {TYPE_LABELS[item.type]}
                {item.details.creator ? ` · ${item.details.creator}` : ''}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 }}>
                {item.details.releaseYear ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.details.releaseYear}
                  </Text>
                ) : null}
                {item.type === 'movie' && item.details.runtimeMinutes ? (
                  <Text
                    style={{
                      fontSize: 11,
                      color: colors.mutedForeground,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {item.details.runtimeMinutes} min
                  </Text>
                ) : null}
                {item.type === 'music' && item.details.album ? (
                  <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                    {item.details.album}
                    {item.details.totalTracks ? ` (${item.details.totalTracks} faixas)` : ''}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          <MobileItemSyncBadge state={getItemSyncState('media', item.id)} />
        </View>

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
                  fontWeight: '700',
                  color: item.status === 'completed' ? colors.success : colors.primary,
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
              tone={item.status === 'completed' ? 'success' : 'primary'}
            />
          </View>
        ) : null}

        {item.type === 'series' ? (
          <MobileSeriesEditor
            item={item}
            onSave={(seriesProgress) =>
              void runMediaAction(item.title, () =>
                updateMediaPatch(item.id, {
                  seriesProgress,
                  ...(seriesProgress && item.status === 'planned' ? { status: 'in_progress' } : {}),
                }),
              )
            }
          />
        ) : null}

        <MobileMediaDetails
          key={item.id + item.updatedAt}
          item={item}
          onSave={(patch) =>
            void runMediaAction(item.title, () => updateMediaPatch(item.id, patch))
          }
        />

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
      : (currentResult?.counts ?? { all: null, movie: null, series: null, music: null });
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
    />
  );

  const listHeader = (
    <View style={{ gap: 12, marginBottom: 12 }}>
      <PageHeader
        title="Mídias"
        description={`${totalCount} ${totalCount === 1 ? 'item' : 'itens'} • ${inProgressCount} em andamento • ${completedCount} concluídos`}
        action={
          <Button
            label="Coleções"
            icon="layers-outline"
            variant="outline"
            onPress={() => router.push('/collections' as unknown as Href)}
          />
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
            label: `Minha Lista (${totalCount})`,
            icon: 'bookmark-outline',
            testID: 'media-mode-saved',
          },
          {
            value: 'explore',
            label: 'Explorar',
            icon: 'compass-outline',
            testID: 'media-mode-explore',
          },
        ]}
      />

      <InputField
        icon="search-outline"
        placeholder={
          viewMode === 'saved'
            ? 'Buscar por título, criador ou álbum...'
            : exploreType === 'all'
              ? 'Buscar filmes, séries e músicas...'
              : exploreType === 'movie'
                ? 'Buscar filmes ao vivo...'
                : exploreType === 'music'
                  ? 'Buscar músicas ou álbuns...'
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

          {watchingNowSeries.length > 0 ? (
            <MobileWatchingNowCard
              seriesList={watchingNowSeries}
              advancingId={advancingId}
              onAdvanceEpisode={handleAdvanceEpisode}
            />
          ) : null}
        </>
      ) : null}
    </View>
  );

  return (
    <Screen>
      <View style={{ flex: 1 }}>
        {viewMode === 'explore' ? (
          <ScreenList
            data={queryLength === 1 ? [] : (currentResult?.items ?? [])}
            initialNumToRender={6}
            windowSize={5}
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
            keyExtractor={(item) => item.id}
            renderItem={renderSavedMedia}
            contentContainerStyle={{ paddingBottom: 96 }}
            ListHeaderComponent={
              <>
                {listHeader}
                {mediaError ? (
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
                  <SkeletonBox height={124} borderRadius={16} />
                  <SkeletonBox height={124} borderRadius={16} />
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
                    actionLabel={!hasSavedFilter ? 'Explorar catálogo' : 'Limpar filtros'}
                    onAction={() => {
                      if (!hasSavedFilter) {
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

        {viewMode === 'saved' ? (
          <Pressable
            testID="media-new"
            accessibilityRole="button"
            accessibilityLabel="Adicionar mídia"
            onPress={() => setShowManualSheet(true)}
            style={{
              position: 'absolute',
              right: 4,
              bottom: 16,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              borderRadius: 999,
              backgroundColor: colors.primary,
              paddingHorizontal: 18,
              paddingVertical: 13,
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              shadowColor: '#000',
              shadowOpacity: 0.18,
              shadowRadius: 8,
              shadowOffset: { width: 0, height: 4 },
              elevation: 5,
            }}
          >
            <Ionicons name="add" size={20} color={colors.primaryForeground} accessible={false} />
            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primaryForeground }}>
              Mídia
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Sheet
        open={showManualSheet}
        onClose={() => {
          setManualError(null);
          setShowManualSheet(false);
        }}
      >
        <View style={{ gap: 12, maxHeight: '100%' }}>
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
                fontFamily: serifFont,
                fontSize: 18,
                fontWeight: '700',
                color: colors.foreground,
              }}
            >
              Adicionar mídia
            </Text>
            <Button
              size="icon"
              variant="ghost"
              icon="close"
              accessibilityLabel="Fechar formulário de mídia"
              onPress={() => {
                setManualError(null);
                setShowManualSheet(false);
              }}
            />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={{ gap: 12, paddingBottom: 16 }}>
              <InputField
                label="Título da mídia"
                placeholder="Ex: Duna: Parte Dois"
                value={manualTitle}
                onChangeText={setManualTitle}
                maxLength={200}
              />

              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {(['movie', 'series', 'music'] as const).map((type) => (
                  <FilterChip
                    key={type}
                    label={TYPE_LABELS[type]}
                    icon={TYPE_ICON[type]}
                    active={manualType === type}
                    onPress={() => setManualType(type)}
                  />
                ))}
              </View>

              <InputField
                label={manualType === 'music' ? 'Artista / Banda' : 'Diretor / Criador'}
                placeholder={manualType === 'music' ? 'Ex: Miles Davis' : 'Ex: Denis Villeneuve'}
                value={manualCreator}
                onChangeText={setManualCreator}
                maxLength={200}
              />

              {manualType === 'series' ? (
                <InputField
                  label="Total de episódios (opcional)"
                  placeholder="Ex: 12"
                  value={manualTotalEpisodes}
                  onChangeText={setManualTotalEpisodes}
                  keyboardType="number-pad"
                />
              ) : null}

              {manualError ? <AlertBanner tone="error" message={manualError} /> : null}

              <Button
                label={manualSaving ? 'Salvando...' : 'Adicionar mídia'}
                disabled={manualSaving || manualTitle.trim() === ''}
                onPress={async () => {
                  const totalEp =
                    manualType === 'series' && manualTotalEpisodes.trim() !== ''
                      ? Number(manualTotalEpisodes.trim())
                      : null;
                  const input = createMediaItemSchema.safeParse({
                    title: manualTitle,
                    type: manualType,
                    creator: manualCreator.trim() || null,
                    totalEpisodes: totalEp,
                    currentEpisode: manualType === 'series' && totalEp ? 0 : null,
                  });
                  if (!input.success) {
                    setManualError(
                      input.error.issues[0]?.message ?? 'Confira os dados informados.',
                    );
                    return;
                  }
                  setManualError(null);
                  setManualSaving(true);
                  await runMediaAction(input.data.title, async () => {
                    const result = await addMediaItem(input.data);
                    setManualTitle('');
                    setManualCreator('');
                    setManualTotalEpisodes('');
                    setShowManualSheet(false);
                    return result;
                  });
                  setManualSaving(false);
                }}
              />
            </View>
          </ScrollView>
        </View>
      </Sheet>
    </Screen>
  );
}
