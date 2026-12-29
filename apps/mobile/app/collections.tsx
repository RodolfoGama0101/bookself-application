import {
  computeCollectionStats,
  createCollectionSchema,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  filterCollections,
  type CollectionComputedStats,
  type CollectionLibraryItemLike,
  type CollectionMediaTypeFilter,
  type MediaType,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { type Href, Stack, useRouter } from 'expo-router';
import { type ComponentProps, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MobileCollectionMosaic } from '../src/components/mobile-collection-mosaic';
import {
  AlertBanner,
  Badge,
  Button,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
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
          message: `Coleção "${created.name}" criada.`,
        });
        router.push({
          pathname: '/collection/[id]',
          params: { id: created.id },
        } as unknown as Href);
      } else {
        setBanner({
          tone: 'info',
          message: 'Coleção enfileirada para sincronização offline.',
        });
      }
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Não foi possível criar a coleção.'));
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
      contentContainerStyle={{ gap: 14 }}
    >
      <Stack.Screen
        options={{
          title: 'Coleções',
          headerRight: () => (
            <Button
              accessibilityLabel="Nova coleção"
              icon="add"
              size="icon"
              variant="ghost"
              onPress={openCreateSheet}
            />
          ),
        }}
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

      <FilterList bleed>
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
        <View style={{ gap: 10 }}>
          <SkeletonBox height={106} borderRadius={16} />
          <SkeletonBox height={106} borderRadius={16} />
          <SkeletonBox height={106} borderRadius={16} />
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
              ? 'Nenhuma coleção encontrada'
              : statusTab === 'active'
                ? 'Nenhuma coleção ativa'
                : 'Nenhuma coleção arquivada'
          }
          description={
            hasFilters
              ? 'Ajuste a busca ou o filtro de mídia.'
              : statusTab === 'active'
                ? 'Reúna livros, filmes e séries por tema ou estudo e compartilhe uma vitrine.'
                : 'Coleções arquivadas ficam guardadas aqui.'
          }
          {...(hasFilters
            ? {
                actionLabel: 'Limpar filtros',
                onAction: () => {
                  setSearchQuery('');
                  setMediaTypeFilter('all');
                },
              }
            : statusTab === 'archived'
              ? {
                  actionLabel: 'Ver ativas',
                  onAction: () => setStatusTab('active'),
                }
              : {})}
        />
      ) : (
        <View style={{ gap: 10 }}>
          {filteredCollections.map((col) => {
            const stats = statsById.get(col.id) ?? computeCollectionStats(col, libraryItems);
            const itemCountText = `${stats.totalItems} ${stats.totalItems === 1 ? 'item' : 'itens'}`;
            const ratingText =
              stats.averageRating !== null ? ` · ★ ${stats.averageRating.toFixed(1)}` : '';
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
                  borderRadius: 16,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  padding: 14,
                  opacity: pressed ? 0.78 : 1,
                })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <MobileCollectionMosaic
                    items={stats.mosaicItems}
                    name={col.name}
                    totalCount={stats.totalItems}
                    size={76}
                  />

                  <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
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
                          fontSize: 16,
                          fontWeight: '600',
                          color: colors.foreground,
                        }}
                      >
                        {col.name}
                      </Text>
                      {col.shareId ? (
                        <Badge label="Vitrine" tone="success" />
                      ) : col.status === 'archived' ? (
                        <Badge label="Arquivada" tone="muted" />
                      ) : null}
                      <Ionicons
                        name="chevron-forward"
                        size={16}
                        color={colors.mutedForeground}
                        accessible={false}
                      />
                    </View>

                    {col.description ? (
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 12, color: colors.mutedForeground }}
                      >
                        {col.description}
                      </Text>
                    ) : null}

                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        color: colors.mutedForeground,
                        fontVariant: ['tabular-nums'],
                      }}
                    >
                      {itemCountText}
                      {ratingText}
                    </Text>

                    <ProgressBar
                      value={stats.completionPercent}
                      label={`Progresso de conclusão de ${col.name}`}
                      valueText={`${stats.completionPercent}%`}
                      tone="success"
                      height={5}
                    />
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
          style={{ flexShrink: 1, minHeight: 0 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 16 }}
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
                  fontWeight: '700',
                  color: colors.foreground,
                }}
              >
                Nova coleção
              </Text>
              <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
                Reúna obras de um tema e publique uma vitrine quando quiser.
              </Text>
            </View>
            <Button
              variant="ghost"
              size="icon"
              icon="close"
              accessibilityLabel="Fechar formulário de nova coleção"
              onPress={closeCreateSheet}
            />
          </View>

          <InputField
            label="Nome da coleção"
            placeholder="Ex.: Clássicos & Cinema 2026"
            maxLength={80}
            value={createName}
            onChangeText={setCreateName}
          />

          <InputField
            label="Descrição (opcional)"
            placeholder="Descreva o tema, meta ou critério"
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
                ? 'Sem restrição: aceita livros, filmes e séries.'
                : `Restrita a: ${createAllowedTypes.map((t) => MEDIA_TYPE_SINGULAR[t]).join(', ')}.`}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {MEDIA_TYPE_OPTIONS.map((opt) => (
                <FilterChip
                  key={opt.value}
                  label={opt.label}
                  active={createAllowedTypes.includes(opt.value)}
                  onPress={() => toggleCreateType(opt.value)}
                />
              ))}
            </View>
          </View>

          {createError ? <AlertBanner tone="error" message={createError} /> : null}

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              label="Cancelar"
              variant="outline"
              style={{ flex: 1 }}
              disabled={createPending}
              onPress={closeCreateSheet}
            />
            <Button
              label={createPending ? 'Criando...' : 'Criar coleção'}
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
