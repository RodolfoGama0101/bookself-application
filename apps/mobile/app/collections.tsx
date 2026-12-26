import {
  computeCollectionStats,
  createCollectionSchema,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  filterCollections,
  formatCollectionTypeBreakdown,
  type CollectionComputedStats,
  type CollectionLibraryItemLike,
  type CollectionMediaTypeFilter,
  type MediaType,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { MobileCollectionMosaic } from '../src/components/mobile-collection-mosaic';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  PageHeader,
  ProgressBar,
  ScreenScrollView,
  SegmentedControl,
  Sheet,
  SkeletonBox,
} from '../src/components/ui';
import { type CollectionStatus, useBookselfMobile } from '../src/lib/bookself-context';
import { useMobileTheme } from '../src/lib/theme-provider';

const MEDIA_TYPE_OPTIONS: Array<{ value: MediaType; label: string }> = [
  { value: 'book', label: 'Livros' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
];

const MEDIA_TYPE_SINGULAR: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
};

const MEDIA_FILTER_OPTIONS: Array<{
  value: CollectionMediaTypeFilter;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
}> = [
  { value: 'all', label: 'Todas', icon: 'layers-outline' },
  { value: 'book', label: 'Livros', icon: 'book-outline' },
  { value: 'movie', label: 'Filmes', icon: 'film-outline' },
  { value: 'series', label: 'Séries', icon: 'tv-outline' },
];

export default function CollectionsScreen() {
  const router = useRouter();
  const { colors } = useMobileTheme();
  const {
    collections,
    collectionsHasMore,
    collectionsLoading,
    collectionsLoadingMore,
    collectionsError,
    ensureCollectionsLoaded,
    ensureBooksLoaded,
    ensureMediaLoaded,
    loadMoreCollections,
    retryCollections,
    createCollection,
    books,
    mediaItems,
  } = useBookselfMobile();

  useEffect(() => {
    void ensureCollectionsLoaded();
    void ensureBooksLoaded();
    void ensureMediaLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded, ensureMediaLoaded]);

  const [statusTab, setStatusTab] = useState<CollectionStatus>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<CollectionMediaTypeFilter>('all');

  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createAllowedTypes, setCreateAllowedTypes] = useState<MediaType[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createPending, setCreatePending] = useState(false);

  const [banner, setBanner] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const libraryItems = useMemo<CollectionLibraryItemLike[]>(() => {
    return [
      ...books.map((book) => ({
        id: book.id,
        type: 'book' as const,
        title: book.title,
        coverUrl: book.coverUrl,
        status: book.status,
        rating: book.rating,
        collectionIds: book.collectionIds,
        updatedAt: book.updatedAt,
      })),
      ...mediaItems.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        coverUrl: item.coverUrl,
        status: item.status,
        rating: item.rating,
        collectionIds: item.collectionIds,
        updatedAt: item.updatedAt,
      })),
    ];
  }, [books, mediaItems]);

  const statsById = useMemo(() => {
    const map = new Map<string, CollectionComputedStats>();
    for (const col of collections) {
      map.set(col.id, computeCollectionStats(col, libraryItems));
    }
    return map;
  }, [collections, libraryItems]);

  const activeCount = useMemo(
    () => collections.filter((col) => col.status === 'active').length,
    [collections],
  );
  const archivedCount = useMemo(
    () => collections.filter((col) => col.status === 'archived').length,
    [collections],
  );

  const filteredCollections = useMemo(
    () =>
      filterCollections(
        collections,
        {
          status: statusTab,
          query: searchQuery,
          mediaType: mediaTypeFilter,
        },
        statsById,
      ),
    [collections, mediaTypeFilter, searchQuery, statsById, statusTab],
  );

  const hasFilters = searchQuery.trim().length > 0 || mediaTypeFilter !== 'all';

  function openCreateSheet() {
    setCreateError(null);
    setShowCreate(true);
  }

  function closeCreateSheet() {
    if (createPending) return;
    setShowCreate(false);
    setCreateError(null);
  }

  function toggleCreateType(type: MediaType) {
    setCreateAllowedTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  }

  async function handleCreate() {
    const parsed = createCollectionSchema.safeParse({
      name: createName,
      description: createDescription,
      allowedTypes: createAllowedTypes,
    });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setCreatePending(true);
    setCreateError(null);
    try {
      const created = await createCollection(parsed.data);
      setShowCreate(false);
      setCreateName('');
      setCreateDescription('');
      setCreateAllowedTypes([]);
      if (created) {
        setStatusTab('active');
        setSearchQuery('');
        setMediaTypeFilter('all');
        setBanner({
          tone: 'success',
          message: `Estante "${created.name}" criada. Adicione obras ou publique uma vitrine.`,
        });
        router.push({
          pathname: '/collection/[id]',
          params: { id: created.id },
        } as unknown as Href);
      } else {
        setBanner({
          tone: 'info',
          message: 'Estante enfileirada para sincronização offline.',
        });
      }
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Não foi possível criar a estante.'));
    } finally {
      setCreatePending(false);
    }
  }

  return (
    <ScreenScrollView
      pushed
      avoidKeyboard
      refreshing={collectionsLoading && collections.length > 0}
      onRefresh={() => {
        void retryCollections();
      }}
    >
      <PageHeader
        title="Coleções"
        description="Organize livros, filmes e séries em coleções temáticas e vitrines compartilháveis."
        action={<Button label="Nova coleção" icon="add" onPress={openCreateSheet} />}
      />

      {banner ? (
        <AlertBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {collectionsError && collections.length > 0 ? (
        <AlertBanner
          tone="error"
          title="Erro ao atualizar coleções"
          message={collectionsError}
          actionLabel="Tentar novamente"
          onAction={() => void retryCollections()}
        />
      ) : null}

      <SegmentedControl
        label="Estado das coleções"
        value={statusTab}
        role="tab"
        options={[
          { value: 'active', label: `Ativas (${activeCount})` },
          { value: 'archived', label: `Arquivadas (${archivedCount})` },
        ]}
        onValueChange={setStatusTab}
      />

      <InputField
        label="Buscar coleções"
        icon="search-outline"
        placeholder="Buscar por nome, descrição ou formato..."
        value={searchQuery}
        onChangeText={setSearchQuery}
        rightAdornment={
          searchQuery.length > 0 ? (
            <Button
              variant="ghost"
              size="icon"
              icon="close-circle-outline"
              accessibilityLabel="Limpar busca de coleções"
              onPress={() => setSearchQuery('')}
            />
          ) : undefined
        }
      />

      <FilterList>
        {MEDIA_FILTER_OPTIONS.map((opt) => (
          <FilterChip
            key={opt.value}
            label={opt.label}
            icon={opt.icon}
            active={mediaTypeFilter === opt.value}
            onPress={() => setMediaTypeFilter(opt.value)}
          />
        ))}
      </FilterList>

      {collectionsLoading && collections.length === 0 ? (
        <View style={{ gap: DESIGN_TOKENS.spacing.md }}>
          <SkeletonBox height={132} borderRadius={DESIGN_TOKENS.radius.lg} />
          <SkeletonBox height={132} borderRadius={DESIGN_TOKENS.radius.lg} />
          <SkeletonBox height={132} borderRadius={DESIGN_TOKENS.radius.lg} />
        </View>
      ) : collectionsError && collections.length === 0 ? (
        <AlertBanner
          tone="error"
          title="Erro ao carregar coleções"
          message={collectionsError}
          actionLabel="Tentar novamente"
          onAction={() => void retryCollections()}
        />
      ) : filteredCollections.length === 0 ? (
        <EmptyState
          icon="layers-outline"
          title={
            hasFilters
              ? 'Nenhuma coleção encontrada para estes filtros'
              : statusTab === 'active'
                ? 'Nenhuma coleção ativa'
                : 'Nenhuma coleção arquivada'
          }
          description={
            hasFilters
              ? 'Ajuste a busca ou o filtro de mídia para visualizar suas coleções.'
              : statusTab === 'active'
                ? 'Crie uma estante para reunir obras por tema, estudo ou maratona e gerar uma vitrine.'
                : 'Coleções arquivadas ficam guardadas aqui sem excluir nenhum item da biblioteca.'
          }
          actionLabel={
            hasFilters ? 'Limpar filtros' : statusTab === 'active' ? 'Nova estante' : 'Ver ativas'
          }
          onAction={() => {
            if (hasFilters) {
              setSearchQuery('');
              setMediaTypeFilter('all');
            } else if (statusTab === 'active') {
              openCreateSheet();
            } else {
              setStatusTab('active');
            }
          }}
        />
      ) : (
        <View style={{ gap: DESIGN_TOKENS.spacing.md }}>
          {filteredCollections.map((col) => {
            const stats = statsById.get(col.id) ?? computeCollectionStats(col, libraryItems);
            const breakdown = formatCollectionTypeBreakdown(stats.typeCounts);
            const itemCountText = `${stats.totalItems} ${stats.totalItems === 1 ? 'item' : 'itens'}`;
            const ratingText =
              stats.averageRating !== null ? `★ ${stats.averageRating.toFixed(1)}` : 'Sem notas';
            const cardA11yLabel = [
              col.name,
              itemCountText,
              `${stats.completionPercent}% concluído`,
              col.shareId ? 'Vitrine pública ativa' : null,
              col.status === 'archived' ? 'Arquivada' : null,
            ]
              .filter(Boolean)
              .join(', ');

            return (
              <Pressable
                key={col.id}
                accessibilityRole="button"
                accessibilityLabel={cardA11yLabel}
                onPress={() =>
                  router.push({
                    pathname: '/collection/[id]',
                    params: { id: col.id },
                  } as unknown as Href)
                }
                style={({ pressed }) => ({
                  minHeight: 112,
                  borderRadius: DESIGN_TOKENS.radius.lg,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.surfaceSubtle : colors.card,
                  padding: DESIGN_TOKENS.spacing.lg,
                  opacity: pressed ? 0.92 : 1,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
                  <MobileCollectionMosaic
                    items={stats.mosaicItems}
                    name={col.name}
                    totalCount={stats.totalItems}
                    size={84}
                  />

                  <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <Text
                        numberOfLines={2}
                        style={{
                          flex: 1,
                          fontSize: 17,
                          fontWeight: '600',
                          color: colors.foreground,
                        }}
                      >
                        {col.name}
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={colors.mutedForeground}
                        accessible={false}
                      />
                    </View>

                    {col.description ? (
                      <Text
                        numberOfLines={2}
                        style={{ fontSize: 13, lineHeight: 18, color: colors.mutedForeground }}
                      >
                        {col.description}
                      </Text>
                    ) : null}

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                      <Badge label={itemCountText} tone="secondary" />
                      {breakdown.map((entry) => (
                        <Badge key={entry.type} label={entry.label} tone="muted" />
                      ))}
                      {col.shareId ? <Badge label="Vitrine" tone="success" /> : null}
                      {col.status === 'archived' ? <Badge label="Arquivada" tone="muted" /> : null}
                      {col.allowedTypes.length > 0 ? (
                        <Badge
                          label={col.allowedTypes.map((t) => MEDIA_TYPE_SINGULAR[t]).join(' • ')}
                          tone="secondary"
                        />
                      ) : null}
                    </View>

                    <ProgressBar
                      value={stats.completionPercent}
                      label={`Progresso de conclusão de ${col.name}`}
                      valueText={`${stats.completionPercent}%`}
                      tone="success"
                      height={6}
                    />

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
                          fontSize: 12,
                          color: colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {stats.knownItemsCount > 0
                          ? `${stats.completedCount}/${stats.knownItemsCount} concluídos${
                              stats.isPartialSample ? ' (amostra)' : ''
                            }`
                          : 'Nenhum item catalogado'}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '600',
                          color:
                            stats.averageRating !== null
                              ? colors.foreground
                              : colors.mutedForeground,
                          fontVariant: ['tabular-nums'],
                        }}
                      >
                        {ratingText}
                      </Text>
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      {collectionsHasMore ? (
        <Button
          label={collectionsLoadingMore ? 'Carregando mais...' : 'Carregar mais coleções'}
          variant="outline"
          fullWidth
          disabled={collectionsLoadingMore}
          onPress={() => void loadMoreCollections()}
        />
      ) : null}

      <Sheet open={showCreate} onClose={closeCreateSheet}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: '600',
                  color: colors.foreground,
                }}
              >
                Nova estante
              </Text>
              <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
                Reúna obras de um tema e compartilhe uma vitrine pública quando quiser.
              </Text>
            </View>
            <Button
              variant="ghost"
              size="icon"
              icon="close"
              accessibilityLabel="Fechar formulário de nova estante"
              onPress={closeCreateSheet}
            />
          </View>

          <InputField
            label="Nome da estante"
            placeholder="Ex.: Clássicos & Cinema 2026"
            maxLength={80}
            value={createName}
            onChangeText={setCreateName}
          />

          <InputField
            label="Descrição (opcional)"
            placeholder="Descreva o tema, meta ou critério desta coleção"
            maxLength={300}
            multiline
            numberOfLines={3}
            value={createDescription}
            onChangeText={setCreateDescription}
          />

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
              Formatos aceitos
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              {createAllowedTypes.length === 0
                ? 'Sem restrição: aceita livros, filmes, séries e músicas.'
                : `Restrita a: ${createAllowedTypes.map((t) => MEDIA_TYPE_SINGULAR[t]).join(', ')}.`}
            </Text>
            <FilterList>
              {MEDIA_TYPE_OPTIONS.map((opt) => (
                <FilterChip
                  key={opt.value}
                  label={opt.label}
                  active={createAllowedTypes.includes(opt.value)}
                  onPress={() => toggleCreateType(opt.value)}
                />
              ))}
            </FilterList>
          </View>

          {createError ? <AlertBanner tone="error" message={createError} /> : null}

          <View style={{ flexDirection: 'row', gap: DESIGN_TOKENS.spacing.sm }}>
            <Button
              label="Cancelar"
              variant="outline"
              style={{ flex: 1 }}
              disabled={createPending}
              onPress={closeCreateSheet}
            />
            <Button
              label={createPending ? 'Criando...' : 'Criar estante'}
              style={{ flex: 1 }}
              disabled={createPending}
              onPress={() => void handleCreate()}
            />
          </View>
        </ScrollView>
      </Sheet>
    </ScreenScrollView>
  );
}
