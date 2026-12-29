import {
  buildArchiveCollectionCopy,
  buildCollectionShareUrl,
  buildDeleteCollectionCopy,
  computeCollectionStats,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  formatCollectionShareText,
  formatCollectionTypeBreakdown,
  getStatusTone,
  updateCollectionSchema,
  type ActionImpactCopy,
  type CollectionLibraryItemLike,
  type MediaStatus,
  type MediaType,
} from '@bookself/shared';
import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MobileCollectionMosaic } from '../../src/components/mobile-collection-mosaic';
import { MobileCover } from '../../src/components/mobile-cover';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  InputField,
  ProgressBar,
  ScreenScrollView,
  SettingsRow,
  Sheet,
  showAlertDialog,
  SkeletonBox,
} from '../../src/components/ui';
import { getMobileWebBaseUrl } from '../../src/lib/api';
import {
  type Collection,
  type CollectionMemberItem,
  useBookselfMobile,
} from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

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

const STATUS_FILTER_OPTIONS: Array<{ value: 'all' | MediaStatus; label: string }> = [
  { value: 'all', label: 'Todos os status' },
  { value: 'planned', label: 'Planejado' },
  { value: 'in_progress', label: 'Em andamento' },
  { value: 'completed', label: 'Concluído' },
  { value: 'paused', label: 'Pausado' },
  { value: 'dropped', label: 'Abandonado' },
];

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

function formatSharedDatePt(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildRevokeShareCopy(collectionName: string): ActionImpactCopy {
  return {
    title: 'Revogar link da vitrine?',
    targetName: collectionName,
    description: 'Quem abrir o endereço atual da vitrine passará a ver uma página indisponível.',
    details: [
      'Todos os itens da estante e da sua biblioteca permanecem intactos.',
      'Você pode publicar um novo link público a qualquer momento.',
    ],
    confirmLabel: 'Revogar link',
    pendingLabel: 'Revogando...',
    cancelLabel: 'Manter link',
    tone: 'destructive',
  };
}

export default function CollectionDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const collectionId = Array.isArray(params.id) ? (params.id[0] ?? '') : (params.id ?? '');

  const { colors } = useMobileTheme();
  const {
    collections,
    collectionsLoading,
    ensureCollectionsLoaded,
    ensureBooksLoaded,
    ensureMediaLoaded,
    updateCollection,
    deleteCollection,
    fetchCollectionItems,
    addItemToCollection,
    removeItemFromCollection,
    publishCollectionShare,
    revokeCollectionShare,
    books,
    mediaItems,
  } = useBookselfMobile();

  const [fetchedCollection, setFetchedCollection] = useState<Collection | null>(null);
  const collection = useMemo(
    () => collections.find((c) => c.id === collectionId) ?? fetchedCollection,
    [collectionId, collections, fetchedCollection],
  );

  const [itemsTypeFilter, setItemsTypeFilter] = useState<'all' | MediaType>('all');
  const [itemsStatusFilter, setItemsStatusFilter] = useState<'all' | MediaStatus>('all');
  const [memberItems, setMemberItems] = useState<CollectionMemberItem[]>([]);
  const [memberNextCursor, setMemberNextCursor] = useState<string | null>(null);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberLoadingMore, setMemberLoadingMore] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  const [showEdit, setShowEdit] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAllowedTypes, setEditAllowedTypes] = useState<MediaType[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);

  const [showShare, setShowShare] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [sharePending, setSharePending] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  const [banner, setBanner] = useState<{
    tone: 'info' | 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const requestSeqRef = useRef(0);

  useEffect(() => {
    void ensureCollectionsLoaded();
    void ensureBooksLoaded();
    void ensureMediaLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded, ensureMediaLoaded]);

  useEffect(() => {
    setFetchedCollection(null);
    setItemsTypeFilter('all');
    setItemsStatusFilter('all');
  }, [collectionId]);

  const loadMembers = useCallback(
    async (cursor: string | null, append: boolean) => {
      if (!collectionId) return;
      const seq = ++requestSeqRef.current;
      if (append) {
        setMemberLoadingMore(true);
      } else {
        setMemberLoading(true);
      }
      setMemberError(null);
      try {
        const res = await fetchCollectionItems(collectionId, {
          type: itemsTypeFilter === 'all' ? undefined : itemsTypeFilter,
          status: itemsStatusFilter === 'all' ? undefined : itemsStatusFilter,
          limit: 20,
          cursor,
        });
        if (seq !== requestSeqRef.current) return;
        setFetchedCollection(res.collection);
        setMemberItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setMemberNextCursor(res.nextCursor);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        setMemberError(
          extractApiErrorMessage(err, 'Não foi possível carregar os itens da estante.'),
        );
      } finally {
        if (seq === requestSeqRef.current) {
          setMemberLoading(false);
          setMemberLoadingMore(false);
        }
      }
    },
    [collectionId, fetchCollectionItems, itemsStatusFilter, itemsTypeFilter],
  );

  useEffect(() => {
    void loadMembers(null, false);
  }, [loadMembers]);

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

  const memberItemsAsLibraryLike = useMemo<CollectionLibraryItemLike[]>(() => {
    return memberItems.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      coverUrl: item.coverUrl,
      status: item.status,
      rating: item.rating,
      collectionIds: item.collectionIds,
      updatedAt: item.updatedAt,
    }));
  }, [memberItems]);

  const isUnfiltered = itemsTypeFilter === 'all' && itemsStatusFilter === 'all';

  const stats = useMemo(() => {
    if (!collection) return null;
    return computeCollectionStats(
      collection,
      libraryItems,
      isUnfiltered ? memberItemsAsLibraryLike : undefined,
    );
  }, [collection, isUnfiltered, libraryItems, memberItemsAsLibraryLike]);

  const typeFilterChoices = useMemo(() => {
    const allowed = collection?.allowedTypes ?? [];
    if (allowed.length === 0) {
      return MEDIA_TYPE_OPTIONS;
    }
    return MEDIA_TYPE_OPTIONS.filter((opt) => allowed.includes(opt.value));
  }, [collection?.allowedTypes]);

  const candidates = useMemo(() => {
    if (!collection) return [];
    const q = pickerQuery.trim().toLowerCase();
    const allowed = collection.allowedTypes;

    const all = [
      ...books.map((b) => ({
        id: b.id,
        type: 'book' as MediaType,
        title: b.title,
        subtitle: b.details.author,
        coverUrl: b.coverUrl ?? null,
        collectionIds: b.collectionIds,
      })),
      ...mediaItems.map((m) => ({
        id: m.id,
        type: m.type,
        title: m.title,
        subtitle: m.details.creator ?? '',
        coverUrl: m.coverUrl ?? null,
        collectionIds: m.collectionIds,
      })),
    ];

    return all.filter((item) => {
      if (allowed.length > 0 && !allowed.includes(item.type)) return false;
      if (!q) return true;
      return `${item.title} ${item.subtitle}`.toLowerCase().includes(q);
    });
  }, [books, collection, mediaItems, pickerQuery]);

  function openEditSheet() {
    if (!collection) return;
    setEditName(collection.name);
    setEditDescription(collection.description);
    setEditAllowedTypes(collection.allowedTypes);
    setEditError(null);
    setShowEdit(true);
  }

  function toggleEditType(type: MediaType) {
    setEditAllowedTypes((prev) =>
      prev.includes(type) ? prev.filter((item) => item !== type) : [...prev, type],
    );
  }

  async function handleSaveEdit() {
    if (!collection) return;
    const parsed = updateCollectionSchema.safeParse({
      name: editName,
      description: editDescription,
      allowedTypes: editAllowedTypes,
    });
    if (!parsed.success) {
      setEditError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setEditPending(true);
    setEditError(null);
    try {
      const updated = await updateCollection(collection.id, parsed.data);
      if (updated) {
        setFetchedCollection(updated);
      }
      setShowEdit(false);
      setBanner({
        tone: 'success',
        message: 'Detalhes da estante atualizados.',
      });
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível salvar as alterações.'));
    } finally {
      setEditPending(false);
    }
  }

  function handleArchiveOrRestore() {
    if (!collection) return;
    if (collection.status === 'active') {
      const copy = buildArchiveCollectionCopy({
        name: collection.name,
        itemCount: collection.itemCount,
      });
      showAlertDialog(copy, () => {
        void (async () => {
          try {
            const updated = await updateCollection(collection.id, { status: 'archived' });
            if (updated) {
              setFetchedCollection(updated);
            }
            setBanner({
              tone: 'warning',
              message: `Estante "${collection.name}" arquivada. Todos os itens continuam na biblioteca.`,
            });
          } catch (err) {
            Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível arquivar.'));
          }
        })();
      });
      return;
    }

    void (async () => {
      try {
        const updated = await updateCollection(collection.id, { status: 'active' });
        if (updated) {
          setFetchedCollection(updated);
        }
        setBanner({
          tone: 'success',
          message: `Estante "${collection.name}" restaurada para Ativas.`,
        });
      } catch (err) {
        Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível restaurar.'));
      }
    })();
  }

  function confirmDelete() {
    if (!collection) return;
    const copy = buildDeleteCollectionCopy({
      name: collection.name,
      itemCount: collection.itemCount,
      status: collection.status,
    });
    showAlertDialog(copy, () => {
      void (async () => {
        try {
          await deleteCollection(collection.id);
          router.back();
        } catch (err) {
          Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível excluir a estante.'));
        }
      })();
    });
  }

  async function handleAddMember(itemId: string, itemTitle: string) {
    if (!collection || busyItemId) return;
    setBusyItemId(itemId);
    try {
      const res = await addItemToCollection(collection.id, itemId);
      if (res?.collection) {
        setFetchedCollection(res.collection);
      }
      await loadMembers(null, false);
      setBanner({
        tone: 'success',
        message: `"${itemTitle}" adicionado a "${collection.name}".`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível adicionar o item.'));
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleRemoveMember(itemId: string, itemTitle: string) {
    if (!collection || busyItemId) return;
    setBusyItemId(itemId);
    try {
      const res = await removeItemFromCollection(collection.id, itemId);
      if (res?.collection) {
        setFetchedCollection(res.collection);
      }
      setMemberItems((prev) => prev.filter((item) => item.id !== itemId));
      setBanner({
        tone: 'success',
        message: `"${itemTitle}" removido desta estante e preservado na biblioteca.`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível remover o item.'));
    } finally {
      setBusyItemId(null);
    }
  }

  async function handlePublishShare() {
    if (!collection || sharePending) return;
    setSharePending(true);
    setShareError(null);
    try {
      const hadShare = Boolean(collection.shareId);
      const res = await publishCollectionShare(collection.id);
      if (res?.collection) {
        setFetchedCollection(res.collection);
        setBanner({
          tone: 'success',
          message: hadShare
            ? 'Snapshot da vitrine pública atualizado com os itens mais recentes.'
            : 'Vitrine pública criada. Agora você pode compartilhar o link.',
        });
      }
    } catch (err) {
      setShareError(
        extractApiErrorMessage(err, 'Não foi possível publicar a vitrine compartilhável.'),
      );
    } finally {
      setSharePending(false);
    }
  }

  async function handleNativeShare(shareUrl: string, shareText: string) {
    if (!collection) return;
    try {
      await Share.share({
        title: collection.name,
        message: shareText,
        url: shareUrl,
      });
    } catch (err) {
      setShareError(
        extractApiErrorMessage(err, 'Não foi possível abrir o compartilhamento nativo.'),
      );
    }
  }

  function confirmRevokeShare() {
    if (!collection) return;
    showAlertDialog(buildRevokeShareCopy(collection.name), () => {
      void (async () => {
        setSharePending(true);
        setShareError(null);
        try {
          const updated = await revokeCollectionShare(collection.id);
          if (updated) {
            setFetchedCollection(updated);
          }
          setBanner({
            tone: 'info',
            message: 'Link da vitrine pública revogado.',
          });
        } catch (err) {
          setShareError(extractApiErrorMessage(err, 'Não foi possível revogar a vitrine.'));
        } finally {
          setSharePending(false);
        }
      })();
    });
  }

  const shareUrl = useMemo(() => {
    if (!collection?.shareId) return null;
    return buildCollectionShareUrl(collection.shareId, getMobileWebBaseUrl());
  }, [collection?.shareId]);

  const shareText = useMemo(() => {
    if (!collection || !stats || !shareUrl) return '';
    return formatCollectionShareText(
      {
        name: collection.name,
        itemCount: stats.totalItems,
        completedCount: stats.completedCount,
        averageRating: stats.averageRating,
        typeCounts: stats.typeCounts,
      },
      shareUrl,
    );
  }, [collection, shareUrl, stats]);

  const formattedSharedDate = formatSharedDatePt(collection?.sharedAt);
  const breakdown = stats ? formatCollectionTypeBreakdown(stats.typeCounts) : [];
  const hasMemberFilters = itemsTypeFilter !== 'all' || itemsStatusFilter !== 'all';

  return (
    <ScreenScrollView pushed avoidKeyboard>
      <Stack.Screen
        options={{
          title: collection?.name || 'Coleção',
          headerRight: collection
            ? () => (
                <Button
                  accessibilityLabel="Opções da coleção"
                  icon="ellipsis-horizontal"
                  size="icon"
                  variant="ghost"
                  onPress={() => setShowActions(true)}
                />
              )
            : undefined,
        }}
      />

      {!collection && (collectionsLoading || memberLoading) ? (
        <View style={{ gap: DESIGN_TOKENS.spacing.md }}>
          <SkeletonBox height={220} borderRadius={DESIGN_TOKENS.radius.lg} />
          <SkeletonBox height={88} borderRadius={DESIGN_TOKENS.radius.lg} />
          <SkeletonBox height={88} borderRadius={DESIGN_TOKENS.radius.lg} />
        </View>
      ) : !collection || !stats ? (
        <EmptyState
          icon="layers-outline"
          title="Coleção não encontrada"
          description={
            memberError ?? 'Esta estante pode ter sido excluída ou ainda não está disponível.'
          }
          actionLabel="Voltar para coleções"
          onAction={() => router.back()}
        />
      ) : (
        <>
          {banner ? (
            <AlertBanner
              tone={banner.tone}
              message={banner.message}
              onDismiss={() => setBanner(null)}
            />
          ) : null}

          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <MobileCollectionMosaic
                items={stats.mosaicItems}
                name={collection.name}
                totalCount={stats.totalItems}
                size={84}
              />
              <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
                <Text
                  style={{
                    fontSize: 19,
                    fontWeight: '700',
                    color: colors.foreground,
                  }}
                >
                  {collection.name}
                </Text>

                {collection.description ? (
                  <Text style={{ fontSize: 13, lineHeight: 18, color: colors.mutedForeground }}>
                    {collection.description}
                  </Text>
                ) : null}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Badge
                    label={collection.status === 'active' ? 'Ativa' : 'Arquivada'}
                    tone={collection.status === 'active' ? 'success' : 'muted'}
                  />
                  {collection.shareId ? <Badge label="Vitrine" tone="info" /> : null}
                </View>
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
                paddingTop: 12,
                gap: 12,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Itens</Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '700',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {stats.totalItems}
                </Text>
              </View>

              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  gap: 2,
                  borderLeftWidth: StyleSheet.hairlineWidth,
                  borderLeftColor: colors.border,
                  paddingLeft: 12,
                }}
              >
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Concluídos</Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '700',
                    color: colors.success,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {`${stats.completionPercent}%`}
                </Text>
              </View>

              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  gap: 2,
                  borderLeftWidth: StyleSheet.hairlineWidth,
                  borderLeftColor: colors.border,
                  paddingLeft: 12,
                }}
              >
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Nota média</Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '700',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {stats.averageRating !== null ? `★ ${stats.averageRating.toFixed(1)}` : '—'}
                </Text>
              </View>
            </View>

            <ProgressBar
              value={stats.completionPercent}
              label={`Progresso de conclusão de ${collection.name}`}
              valueText={
                stats.knownItemsCount > 0
                  ? `${stats.completedCount}/${stats.knownItemsCount} concluídos`
                  : `${stats.completionPercent}%`
              }
              tone="success"
              height={6}
            />

            {breakdown.length > 0 ? (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                {breakdown.map((entry) => entry.label).join(' · ')}
              </Text>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                label="Adicionar itens"
                icon="add"
                style={{ flex: 1 }}
                disabled={collection.status === 'archived'}
                onPress={() => {
                  setPickerQuery('');
                  setShowPicker(true);
                }}
              />
              <Button
                label="Vitrine"
                variant="outline"
                icon="share-social-outline"
                style={{ flex: 1 }}
                onPress={() => {
                  setShareError(null);
                  setShowShare(true);
                }}
              />
            </View>
          </Card>

          <Sheet open={showActions} onClose={() => setShowActions(false)}>
            <View style={{ gap: 10, paddingBottom: 10 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontSize: 17, fontWeight: '700', color: colors.foreground }}
                >
                  {collection.name}
                </Text>
                <Button
                  size="icon"
                  variant="ghost"
                  icon="close"
                  accessibilityLabel="Fechar opções"
                  onPress={() => setShowActions(false)}
                />
              </View>
              <View
                style={{
                  borderRadius: 16,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                  overflow: 'hidden',
                }}
              >
                <SettingsRow
                  icon="create-outline"
                  title="Editar coleção"
                  onPress={() => {
                    setShowActions(false);
                    openEditSheet();
                  }}
                />
                <SettingsRow
                  icon={collection.status === 'active' ? 'archive-outline' : 'refresh-outline'}
                  iconTone="muted"
                  title={collection.status === 'active' ? 'Arquivar coleção' : 'Restaurar coleção'}
                  onPress={() => {
                    setShowActions(false);
                    handleArchiveOrRestore();
                  }}
                />
                <SettingsRow
                  icon="trash-outline"
                  title="Excluir coleção"
                  destructive
                  isLast
                  onPress={() => {
                    setShowActions(false);
                    confirmDelete();
                  }}
                />
              </View>
            </View>
          </Sheet>

          <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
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
                  fontSize: 18,
                  fontWeight: '600',
                  color: colors.foreground,
                }}
              >
                Obras na estante
              </Text>
              <Text
                style={{
                  fontSize: 12,
                  color: colors.mutedForeground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {`${memberItems.length} carregados de ${collection.itemCount}`}
              </Text>
            </View>

            <FilterList bleed>
              <FilterChip
                label="Todas"
                active={itemsTypeFilter === 'all'}
                onPress={() => setItemsTypeFilter('all')}
              />
              {typeFilterChoices.map((opt) => (
                <FilterChip
                  key={opt.value}
                  label={opt.label}
                  active={itemsTypeFilter === opt.value}
                  onPress={() => setItemsTypeFilter(opt.value)}
                />
              ))}
            </FilterList>

            <FilterList bleed>
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <FilterChip
                  key={opt.value}
                  label={opt.label}
                  active={itemsStatusFilter === opt.value}
                  onPress={() => setItemsStatusFilter(opt.value)}
                />
              ))}
            </FilterList>
          </View>

          {memberLoading && memberItems.length === 0 ? (
            <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
              <SkeletonBox height={88} borderRadius={DESIGN_TOKENS.radius.lg} />
              <SkeletonBox height={88} borderRadius={DESIGN_TOKENS.radius.lg} />
            </View>
          ) : memberError ? (
            <AlertBanner
              tone="error"
              message={memberError}
              actionLabel="Tentar novamente"
              onAction={() => void loadMembers(null, false)}
            />
          ) : memberItems.length === 0 ? (
            <EmptyState
              icon="bookmarks-outline"
              title={
                hasMemberFilters
                  ? 'Nenhum item corresponde a esses filtros'
                  : 'Esta coleção ainda está vazia'
              }
              description={
                hasMemberFilters
                  ? 'Limpe os filtros de formato ou status para ver as outras obras da coleção.'
                  : collection.status === 'archived'
                    ? 'Restaure esta coleção caso deseje vincular novos livros, filmes ou séries.'
                    : 'Adicione obras da sua biblioteca para preencher o mosaico 2×2 e acompanhar o progresso.'
              }
              actionLabel={
                hasMemberFilters
                  ? 'Limpar filtros'
                  : collection.status === 'active'
                    ? 'Adicionar itens'
                    : undefined
              }
              onAction={
                hasMemberFilters
                  ? () => {
                      setItemsTypeFilter('all');
                      setItemsStatusFilter('all');
                    }
                  : collection.status === 'active'
                    ? () => {
                        setPickerQuery('');
                        setShowPicker(true);
                      }
                    : undefined
              }
            />
          ) : (
            <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
              {memberItems.map((item) => (
                <Card key={item.id} style={{ padding: 12 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Abrir ${item.title}`}
                      onPress={() => {
                        const target =
                          item.type === 'book'
                            ? `/books?book=${encodeURIComponent(item.id)}`
                            : `/media?item=${encodeURIComponent(item.id)}`;
                        router.push(target as Href);
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <MobileCover
                        type={item.type}
                        title={item.title}
                        coverUrl={item.coverUrl}
                        width={44}
                        height={64}
                      />
                      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                        <Text
                          numberOfLines={2}
                          style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}
                        >
                          {item.title}
                        </Text>
                        {item.subtitle ? (
                          <Text
                            numberOfLines={1}
                            style={{ fontSize: 12, color: colors.mutedForeground }}
                          >
                            {item.subtitle}
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                          <Badge label={MEDIA_TYPE_SINGULAR[item.type]} tone="muted" />
                          <Badge
                            label={STATUS_LABELS[item.status]}
                            tone={getStatusTone(item.status)}
                          />
                          {typeof item.rating === 'number' ? (
                            <Badge label={`★ ${item.rating.toFixed(1)}`} tone="secondary" />
                          ) : null}
                        </View>
                      </View>
                    </Pressable>
                    <Button
                      accessibilityLabel={`Remover ${item.title} da coleção`}
                      variant="ghost"
                      size="icon"
                      icon="close-circle-outline"
                      disabled={busyItemId === item.id}
                      onPress={() => void handleRemoveMember(item.id, item.title)}
                    />
                  </View>
                </Card>
              ))}

              {memberNextCursor ? (
                <Button
                  label={memberLoadingMore ? 'Carregando mais...' : 'Carregar mais itens'}
                  variant="outline"
                  fullWidth
                  disabled={memberLoadingMore}
                  onPress={() => void loadMembers(memberNextCursor, true)}
                />
              ) : null}
            </View>
          )}

          <Sheet open={showPicker} onClose={() => setShowPicker(false)}>
            <ScrollView
              style={{ flexShrink: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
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
                    Gerenciar obras
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    {collection.allowedTypes.length > 0
                      ? `Mostrando itens compatíveis (${collection.allowedTypes.map((t) => MEDIA_TYPE_SINGULAR[t]).join(', ')}).`
                      : 'Mostrando todos os formatos da sua biblioteca.'}
                  </Text>
                </View>
                <Button
                  variant="ghost"
                  size="icon"
                  icon="close"
                  accessibilityLabel="Fechar seletor de itens"
                  onPress={() => setShowPicker(false)}
                />
              </View>

              <InputField
                label="Buscar na biblioteca"
                icon="search-outline"
                placeholder="Buscar por título ou autor/diretor..."
                value={pickerQuery}
                onChangeText={setPickerQuery}
              />

              {candidates.length === 0 ? (
                <EmptyState
                  icon="search-outline"
                  title="Nenhuma obra encontrada"
                  description="Tente outro termo ou cadastre novas obras nas abas Livros e Mídias."
                />
              ) : (
                <View style={{ gap: 8 }}>
                  {candidates.map((cand) => {
                    const isMember = cand.collectionIds.includes(collection.id);
                    const busy = busyItemId === cand.id;
                    return (
                      <Card key={cand.id} subtle style={{ padding: 10 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <MobileCover
                            type={cand.type}
                            title={cand.title}
                            coverUrl={cand.coverUrl}
                            width={36}
                            height={52}
                          />
                          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                            >
                              {cand.title}
                            </Text>
                            <Text
                              numberOfLines={1}
                              style={{ fontSize: 12, color: colors.mutedForeground }}
                            >
                              {[MEDIA_TYPE_SINGULAR[cand.type], cand.subtitle]
                                .filter(Boolean)
                                .join(' • ')}
                            </Text>
                          </View>
                          <Button
                            label={busy ? 'Aguarde...' : isMember ? 'Remover' : 'Adicionar'}
                            variant={isMember ? 'outline' : 'primary'}
                            size="sm"
                            disabled={busy}
                            onPress={() =>
                              void (isMember
                                ? handleRemoveMember(cand.id, cand.title)
                                : handleAddMember(cand.id, cand.title))
                            }
                          />
                        </View>
                      </Card>
                    );
                  })}
                </View>
              )}
            </ScrollView>
          </Sheet>

          <Sheet
            open={showEdit}
            onClose={() => {
              if (!editPending) setShowEdit(false);
            }}
          >
            <ScrollView
              style={{ flexShrink: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '600',
                    color: colors.foreground,
                  }}
                >
                  Editar estante
                </Text>
                <Button
                  variant="ghost"
                  size="icon"
                  icon="close"
                  accessibilityLabel="Fechar edição de estante"
                  onPress={() => {
                    if (!editPending) setShowEdit(false);
                  }}
                />
              </View>

              <InputField
                label="Nome da estante"
                placeholder="Nome da estante"
                maxLength={80}
                value={editName}
                onChangeText={setEditName}
              />

              <InputField
                label="Descrição (opcional)"
                placeholder="Descreva esta estante"
                maxLength={300}
                multiline
                numberOfLines={3}
                value={editDescription}
                onChangeText={setEditDescription}
              />

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Formatos aceitos
                </Text>
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  {editAllowedTypes.length === 0
                    ? 'Sem restrição: aceita livros, filmes e séries.'
                    : `Restrita a: ${editAllowedTypes.map((t) => MEDIA_TYPE_SINGULAR[t]).join(', ')}.`}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {MEDIA_TYPE_OPTIONS.map((opt) => (
                    <FilterChip
                      key={opt.value}
                      label={opt.label}
                      active={editAllowedTypes.includes(opt.value)}
                      onPress={() => toggleEditType(opt.value)}
                    />
                  ))}
                </View>
              </View>

              {editError ? <AlertBanner tone="error" message={editError} /> : null}

              <View style={{ flexDirection: 'row', gap: DESIGN_TOKENS.spacing.sm }}>
                <Button
                  label="Cancelar"
                  variant="outline"
                  style={{ flex: 1 }}
                  disabled={editPending}
                  onPress={() => setShowEdit(false)}
                />
                <Button
                  label={editPending ? 'Salvando...' : 'Salvar alterações'}
                  style={{ flex: 1 }}
                  disabled={editPending}
                  onPress={() => void handleSaveEdit()}
                />
              </View>
            </ScrollView>
          </Sheet>

          <Sheet
            open={showShare}
            onClose={() => {
              if (!sharePending) setShowShare(false);
            }}
          >
            <ScrollView
              style={{ flexShrink: 1, minHeight: 0 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 20 }}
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
                    Vitrine compartilhável
                  </Text>
                  <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                    Snapshot público de leitura em 1 consulta, sem expor dados da conta.
                  </Text>
                </View>
                <Button
                  variant="ghost"
                  size="icon"
                  icon="close"
                  accessibilityLabel="Fechar opções de vitrine"
                  onPress={() => {
                    if (!sharePending) setShowShare(false);
                  }}
                />
              </View>

              <AlertBanner
                tone="info"
                title="Privacidade garantida"
                message="A página pública exibe até 50 obras com capa, título, tipo, status e nota. Suas anotações privadas, e-mail e identificador da conta nunca são incluídos."
              />

              {shareError ? (
                <AlertBanner
                  tone="error"
                  message={shareError}
                  onDismiss={() => setShareError(null)}
                />
              ) : null}

              {!shareUrl ? (
                <Card subtle style={{ gap: DESIGN_TOKENS.spacing.sm }}>
                  <Text style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}>
                    Esta estante ainda não tem uma vitrine pública
                  </Text>
                  <Text style={{ fontSize: 13, lineHeight: 18, color: colors.mutedForeground }}>
                    Gere um snapshot compartilhável para enviar o mosaico e o progresso da coleção
                    por link.
                  </Text>
                  <Button
                    label={sharePending ? 'Publicando vitrine...' : 'Gerar vitrine pública'}
                    icon="globe-outline"
                    fullWidth
                    disabled={sharePending}
                    onPress={() => void handlePublishShare()}
                  />
                </Card>
              ) : (
                <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
                  <Card subtle style={{ gap: 6 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                        Link da vitrine ativa
                      </Text>
                      {formattedSharedDate ? (
                        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                          {`Desde ${formattedSharedDate}`}
                        </Text>
                      ) : null}
                    </View>
                    <Text
                      selectable
                      style={{
                        fontSize: 13,
                        lineHeight: 18,
                        color: colors.foreground,
                      }}
                    >
                      {shareUrl}
                    </Text>
                  </Card>

                  <Button
                    label="Compartilhar vitrine"
                    icon="share-social-outline"
                    fullWidth
                    onPress={() => void handleNativeShare(shareUrl, shareText)}
                  />

                  {collection.shareId ? (
                    <Button
                      label="Abrir vitrine"
                      variant="outline"
                      icon="open-outline"
                      fullWidth
                      onPress={() => {
                        setShowShare(false);
                        router.push(
                          `/vitrine?id=${encodeURIComponent(collection.shareId!)}` as Href,
                        );
                      }}
                    />
                  ) : null}

                  {Platform.OS === 'web' ? (
                    <Button
                      label="Copiar link"
                      variant="outline"
                      icon="copy-outline"
                      fullWidth
                      onPress={() => {
                        const nav = (
                          globalThis as {
                            navigator?: { clipboard?: { writeText: (t: string) => Promise<void> } };
                          }
                        ).navigator;
                        if (nav?.clipboard) {
                          void nav.clipboard.writeText(shareUrl).then(() => {
                            Alert.alert(
                              'Link copiado',
                              'O link da vitrine foi copiado para a área de transferência.',
                            );
                          });
                        } else {
                          void handleNativeShare(shareUrl, shareText);
                        }
                      }}
                    />
                  ) : null}

                  <Button
                    label={sharePending ? 'Atualizando snapshot...' : 'Atualizar snapshot'}
                    variant="outline"
                    icon="refresh-outline"
                    fullWidth
                    disabled={sharePending}
                    onPress={() => void handlePublishShare()}
                  />

                  <Button
                    label="Revogar link"
                    variant="destructive"
                    icon="unlink-outline"
                    fullWidth
                    disabled={sharePending}
                    onPress={confirmRevokeShare}
                  />
                </View>
              )}
            </ScrollView>
          </Sheet>
        </>
      )}
    </ScreenScrollView>
  );
}
