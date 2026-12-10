import { MEDIA_CATALOG_UNAVAILABLE } from '@bookself/api-client';
import {
  buildDeleteMediaCopy,
  type CatalogMediaType,
  createMediaItemSchema,
  extractApiErrorMessage,
  getStatusTone,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  type UpdateMediaItemInput,
  updateMediaItemSchema,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, ScrollView, Text, View } from 'react-native';
import { MobileCover } from '../../src/components/mobile-cover';
import { MobileItemCollections } from '../../src/components/mobile-item-collections';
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
import { type MediaItem, useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type ViewMode = 'explore' | 'saved';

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
    onSave({ season: Number(season), episode: Number(episode) });
  }

  return (
    <View style={{ gap: 8 }}>
      <Button
        label={
          item.details.seriesProgress
            ? 'Temporada ' +
              item.details.seriesProgress.season +
              ', episódio ' +
              item.details.seriesProgress.episode
            : 'Registrar temporada e episódio'
        }
        variant="outline"
        onPress={() => setOpen((value) => !value)}
      />
      {open ? (
        <>
          <InputField
            label="Temporada"
            value={season}
            onChangeText={setSeason}
            keyboardType="number-pad"
          />
          <InputField
            label="Episódio"
            value={episode}
            onChangeText={setEpisode}
            keyboardType="number-pad"
            error={invalid ? 'Informe uma temporada e um episódio válidos.' : null}
          />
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

  const [viewMode, setViewMode] = useState<ViewMode>('explore');
  const [manual, setManual] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualType, setManualType] = useState<CatalogMediaType>('movie');
  const [manualSaving, setManualSaving] = useState(false);
  const [exploreType, setExploreType] = useState<CatalogMediaType>('movie');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveResult, setLiveResult] = useState<{
    key: string;
    items: MediaSearchSuggestion[];
    failed: boolean;
  } | null>(null);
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
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        style: 'destructive',
        onPress: () => void executeDeleteMedia(item.id),
      },
    ]);
  }

  useEffect(() => {
    if (viewMode !== 'explore' || queryLength === 1) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        const options = { signal: controller.signal };
        const promise =
          queryLength >= 2
            ? searchExternalMedia(exploreType, query, options)
            : discoverExternalMedia(exploreType, options);
        void promise.then(
          (items) => {
            if (!controller.signal.aborted)
              setLiveResult({ key: catalogKey, items, failed: false });
          },
          () => {
            if (!controller.signal.aborted)
              setLiveResult({ key: catalogKey, items: [], failed: true });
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
        map.set([item.type, item.externalSource.provider, item.externalSource.id].join('|'), item);
      }
    }
    return map;
  }, [mediaItems]);

  const hasSavedFilter =
    mediaFilter.type !== 'all' ||
    mediaFilter.status !== 'all' ||
    mediaFilter.query.trim().length > 0 ||
    mediaFilter.collectionId.trim().length > 0;

  async function runMediaAction(
    label: string,
    action: () => Promise<{ status: 'saved' | 'queued' | 'local' }>,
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

  async function handleSaveFromLive(item: MediaSearchSuggestion, status: MediaStatus) {
    const parsed = createMediaItemSchema.safeParse({
      title: item.title,
      type: item.type,
      externalSource: { provider: item.source, id: item.id },
      coverUrl: item.coverUrl,
      status,
      creator: item.creator,
      releaseYear: item.releaseYear,
      runtimeMinutes: item.type === 'movie' ? item.runtimeMinutes : null,
      totalEpisodes: item.type === 'series' ? item.totalEpisodes : null,
      currentEpisode: item.type === 'series' && item.totalEpisodes ? 0 : null,
      album: item.type === 'music' ? item.album : null,
      totalTracks: item.type === 'music' ? item.totalTracks : null,
      tags: item.genres,
      notes: item.description ?? '',
    });

    if (!parsed.success) {
      Alert.alert('Dados inválidos', parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }
    await runMediaAction(`"${item.title}"`, () => addMediaItem(parsed.data));
  }

  function renderLiveItem({ item }: { item: MediaSearchSuggestion }) {
    const saved = savedLookup.get([item.type, item.source, item.id].join('|'));
    const tone = saved ? getStatusTone(saved.status) : null;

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
            <MobileCover type={item.type} title={item.title} coverUrl={item.coverUrl} />

            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={2}
                style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}
              >
                {item.title}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}
              >
                {item.creator ?? TYPE_LABELS[item.type]}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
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
                label={item.type === 'music' ? 'Quero ouvir' : 'Quero ver'}
                testID="media-save-catalog-item"
                variant="outline"
                icon="bookmark-outline"
                onPress={() => void handleSaveFromLive(item, 'planned')}
              />
              <Button
                label="Concluído"
                variant="secondary"
                icon="checkmark-circle-outline"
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
    const totalEp = item.details.totalEpisodes ?? 0;
    const currEp = item.details.currentEpisode ?? 0;
    const seriesPct = totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;
    const tone = getStatusTone(item.status);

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
            <MobileCover type={item.type} title={item.title} coverUrl={item.coverUrl} />

            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={2}
                style={{ fontSize: 16, fontWeight: '700', color: colors.foreground }}
              >
                {item.title}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontSize: 12, color: colors.mutedForeground, marginTop: 2 }}
              >
                {TYPE_LABELS[item.type]}
                {item.details.creator ? ` · ${item.details.creator}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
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

          <View style={{ alignItems: 'flex-end', gap: 4 }}>
            <Badge label={STATUS_LABELS[item.status]} tone={tone} />
            <MobileItemSyncBadge state={getItemSyncState('media', item.id)} />
          </View>
        </View>

        {item.type === 'series' ? (
          <MobileSeriesEditor
            item={item}
            onSave={(seriesProgress) =>
              void runMediaAction(item.title, () => updateMediaPatch(item.id, { seriesProgress }))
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

        {item.type === 'series' && totalEp > 0 ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text
                style={{
                  fontSize: 12,
                  color: colors.mutedForeground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                Episódio {currEp} de {totalEp}
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '700',
                  color: item.status === 'completed' ? colors.success : colors.info,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {seriesPct}%
              </Text>
            </View>
            <ProgressBar
              value={seriesPct}
              label={`Progresso em ${item.title}`}
              valueText={`Episódio ${currEp} de ${totalEp} (${seriesPct}%)`}
              tone={item.status === 'completed' ? 'success' : 'info'}
            />
          </View>
        ) : null}

        <MobileItemCollections
          itemId={item.id}
          itemTitle={item.title}
          itemType={item.type}
          collectionIds={item.collectionIds}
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
          {item.type === 'series' && item.status !== 'completed' ? (
            <Button
              label="+1 ep."
              variant="outline"
              onPress={() =>
                void runMediaAction(`Episódio de "${item.title}"`, () => advanceEpisode(item.id))
              }
            />
          ) : null}

          {item.status !== 'completed' ? (
            <Button
              label="Concluir"
              variant="secondary"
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingHorizontal: 20 }}>
      <View style={{ paddingTop: 16, gap: 12, marginBottom: 12 }}>
        <PageHeader
          title={viewMode === 'explore' ? 'Explorar mídias' : 'Minha lista'}
          description={viewMode === 'explore' ? 'Encontre filmes, séries e músicas.' : undefined}
          action={
            <Button
              label="Estantes"
              icon="layers-outline"
              variant="outline"
              onPress={() => router.push('/collections' as unknown as Href)}
            />
          }
        />

        {actionBanner ? (
          <Card style={{ gap: 6 }}>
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
                  flex: 1,
                  fontSize: 12,
                  color:
                    actionBanner.tone === 'destructive'
                      ? colors.destructive
                      : actionBanner.tone === 'warning'
                        ? colors.warningForeground
                        : colors.successForeground,
                }}
              >
                {actionBanner.message}
              </Text>
              <Button label="Fechar" variant="ghost" onPress={() => setActionBanner(null)} />
            </View>
          </Card>
        ) : null}

        <SyncStatusCard compact />

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            backgroundColor: colors.card,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 6,
          }}
        >
          <FilterChip
            label="Explorar"
            icon="compass-outline"
            active={viewMode === 'explore'}
            onPress={() => setViewMode('explore')}
          />
          <FilterChip
            label={`Minha lista (${mediaItems.length})`}
            icon="bookmark-outline"
            active={viewMode === 'saved'}
            onPress={() => setViewMode('saved')}
          />
        </View>

        {viewMode === 'saved' ? (
          <View style={{ gap: 8 }}>
            <Button
              label={manual ? 'Fechar cadastro manual' : 'Adicionar mídia manualmente'}
              variant="outline"
              onPress={() => setManual((value) => !value)}
            />
            {manual ? (
              <>
                <InputField
                  label="Título da mídia"
                  value={manualTitle}
                  onChangeText={setManualTitle}
                  maxLength={200}
                />
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {(['movie', 'series', 'music'] as const).map((type) => (
                    <FilterChip
                      key={type}
                      label={TYPE_LABELS[type]}
                      active={manualType === type}
                      onPress={() => setManualType(type)}
                    />
                  ))}
                </View>
                <Button
                  label="Adicionar mídia"
                  disabled={manualSaving || manualTitle.trim() === ''}
                  onPress={async () => {
                    const input = createMediaItemSchema.safeParse({
                      title: manualTitle,
                      type: manualType,
                    });
                    if (!input.success) return;
                    setManualSaving(true);
                    await runMediaAction(input.data.title, async () => {
                      const result = await addMediaItem(input.data);
                      setManualTitle('');
                      setManual(false);
                      return result;
                    });
                    setManualSaving(false);
                  }}
                />
              </>
            ) : null}
          </View>
        ) : null}

        {viewMode === 'explore' ? (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {(['movie', 'music', 'series'] as const).map((t) => (
                <FilterChip
                  key={t}
                  label={TYPE_PLURAL_LABELS[t]}
                  icon={TYPE_ICON[t]}
                  active={exploreType === t}
                  onPress={() => setExploreType(t)}
                />
              ))}
            </ScrollView>

            <InputField
              icon="search-outline"
              placeholder={
                exploreType === 'movie'
                  ? 'Buscar filmes ao vivo...'
                  : exploreType === 'music'
                    ? 'Buscar músicas ou álbuns...'
                    : 'Buscar séries ao vivo...'
              }
              maxLength={200}
              value={exploreQuery}
              onChangeText={setExploreQuery}
            />
          </>
        ) : (
          <>
            <InputField
              icon="search-outline"
              placeholder="Buscar por título, criador ou álbum..."
              value={savedSearchInput}
              onChangeText={setSavedSearchInput}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
            >
              {(['all', 'movie', 'music', 'series'] as const).map((t) => (
                <FilterChip
                  key={t}
                  label={t === 'all' ? 'Todos' : TYPE_PLURAL_LABELS[t]}
                  icon={t === 'all' ? undefined : TYPE_ICON[t]}
                  active={mediaFilter.type === t}
                  onPress={() => setMediaFilter({ type: t })}
                />
              ))}
            </ScrollView>

            {collections.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <FilterChip
                  label="Todas as estantes"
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
              </ScrollView>
            ) : null}
          </>
        )}
      </View>

      {viewMode === 'explore' ? (
        queryLength === 1 ? (
          <Text accessibilityLiveRegion="polite" style={{ color: colors.mutedForeground }}>
            Digite pelo menos 2 caracteres para buscar.
          </Text>
        ) : !currentResult ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
              Carregando {TYPE_PLURAL_LABELS[exploreType].toLowerCase()} ao vivo...
            </Text>
          </View>
        ) : (
          <FlatList
            data={currentResult.items}
            initialNumToRender={6}
            windowSize={5}
            keyExtractor={(item) => item.id}
            renderItem={renderLiveItem}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 24 }}
            ListEmptyComponent={
              currentResult.failed ? (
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
        )
      ) : (
        <>
          {mediaError ? (
            <Card style={{ marginBottom: 12, gap: 10 }}>
              <Text style={{ fontSize: 13, color: colors.destructive }}>{mediaError}</Text>
              <Button label="Tentar novamente" variant="outline" onPress={retryMedia} />
            </Card>
          ) : null}
          <FlatList
            data={mediaItems}
            initialNumToRender={6}
            windowSize={5}
            keyExtractor={(item) => item.id}
            renderItem={renderSavedMedia}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 24 }}
            ListEmptyComponent={
              mediaLoading ? (
                <View style={{ gap: 12, paddingVertical: 8 }}>
                  <SkeletonBox height={108} borderRadius={16} />
                  <SkeletonBox height={108} borderRadius={16} />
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
                <EmptyState
                  icon="bookmark-outline"
                  title="Nenhum item nesta fatia"
                  description="Continue a busca para verificar os próximos registros salvos."
                  actionLabel={mediaLoadingMore ? 'Buscando...' : 'Continuar busca'}
                  onAction={() => void loadMoreMedia()}
                />
              ) : (
                <EmptyState
                  icon="bookmark-outline"
                  title={
                    !hasSavedFilter ? 'Sua lista está vazia' : 'Nenhum item combina com os filtros'
                  }
                  description="Explore o catálogo ao vivo e marque apenas o que quiser guardar."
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
              )
            }
            ListFooterComponent={
              mediaItems.length > 0 ? (
                <View style={{ paddingTop: 8, alignItems: 'center', gap: 8 }}>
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
              ) : null
            }
          />
        </>
      )}
    </View>
  );
}
