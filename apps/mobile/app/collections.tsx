import {
  buildArchiveCollectionCopy,
  buildDeleteCollectionCopy,
  createCollectionSchema,
  extractApiErrorMessage,
  getStatusTone,
  type MediaStatus,
  type MediaType,
  updateCollectionSchema,
} from '@bookself/shared';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MobileCover } from '../src/components/mobile-cover';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  InputField,
  PageHeader,
  SkeletonBox,
} from '../src/components/ui';
import {
  type Collection,
  type CollectionMemberItem,
  type CollectionStatus,
  useBookselfMobile,
} from '../src/lib/bookself-context';
import { useMobileTheme } from '../src/lib/theme-provider';

const MEDIA_TYPE_OPTIONS: Array<{ value: MediaType; label: string }> = [
  { value: 'book', label: 'Livros' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
  { value: 'music', label: 'Músicas' },
];

const MEDIA_TYPE_SINGULAR: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export default function CollectionsScreen() {
  const router = useRouter();
  const { top, bottom } = useSafeAreaInsets();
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
    updateCollection,
    deleteCollection,
    fetchCollectionItems,
    addItemToCollection,
    removeItemFromCollection,
    books,
    mediaItems,
  } = useBookselfMobile();

  useEffect(() => {
    void ensureCollectionsLoaded();
    void ensureBooksLoaded();
    void ensureMediaLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded, ensureMediaLoaded]);

  const [statusTab, setStatusTab] = useState<CollectionStatus>('active');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createAllowedTypes, setCreateAllowedTypes] = useState<MediaType[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createPending, setCreatePending] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAllowedTypes, setEditAllowedTypes] = useState<MediaType[]>([]);
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);

  const [itemsTypeFilter, setItemsTypeFilter] = useState<'all' | MediaType>('all');
  const [memberItems, setMemberItems] = useState<CollectionMemberItem[]>([]);
  const [memberNextCursor, setMemberNextCursor] = useState<string | null>(null);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberLoadingMore, setMemberLoadingMore] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [showAddPicker, setShowAddPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [banner, setBanner] = useState<{
    tone: 'success' | 'warning' | 'destructive';
    message: string;
  } | null>(null);

  const filteredCollections = useMemo(
    () => collections.filter((c) => (c.status ?? 'active') === statusTab),
    [collections, statusTab],
  );

  const activeCollection = useMemo(() => {
    if (selectedId) {
      const exact = filteredCollections.find((c) => c.id === selectedId);
      if (exact) return exact;
    }
    return filteredCollections[0] ?? null;
  }, [filteredCollections, selectedId]);

  const activeCollectionId = activeCollection?.id ?? null;

  const loadMembers = useCallback(
    async (collectionId: string, cursor: string | null, append: boolean) => {
      if (append) {
        setMemberLoadingMore(true);
      } else {
        setMemberLoading(true);
      }
      setMemberError(null);
      try {
        const res = await fetchCollectionItems(collectionId, {
          ...(itemsTypeFilter !== 'all' ? { type: itemsTypeFilter } : {}),
          limit: 20,
          cursor,
        });
        setMemberItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setMemberNextCursor(res.nextCursor);
      } catch (err) {
        setMemberError(
          extractApiErrorMessage(err, 'Não foi possível carregar os itens desta estante.'),
        );
      } finally {
        setMemberLoading(false);
        setMemberLoadingMore(false);
      }
    },
    [fetchCollectionItems, itemsTypeFilter],
  );

  useEffect(() => {
    if (!activeCollectionId) {
      setMemberItems([]);
      setMemberNextCursor(null);
      setMemberError(null);
      return;
    }
    void loadMembers(activeCollectionId, null, false);
  }, [activeCollectionId, loadMembers]);

  function toggleType(list: MediaType[], value: MediaType): MediaType[] {
    return list.includes(value) ? list.filter((t) => t !== value) : [...list, value];
  }

  async function handleCreate() {
    setCreateError(null);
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
    try {
      const created = await createCollection(parsed.data);
      setCreateName('');
      setCreateDescription('');
      setCreateAllowedTypes([]);
      setShowCreate(false);
      setStatusTab('active');
      if (created) {
        setSelectedId(created.id);
      }
      setBanner({
        tone: 'success',
        message: `Estante "${parsed.data.name}" criada.`,
      });
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Não foi possível criar a estante.'));
    } finally {
      setCreatePending(false);
    }
  }

  async function handleSaveEdit() {
    if (!editingId) return;
    setEditError(null);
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
    try {
      const updated = await updateCollection(editingId, parsed.data);
      setEditingId(null);
      if (updated) {
        setBanner({
          tone: 'success',
          message: `Estante "${updated.name}" atualizada.`,
        });
      }
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível atualizar a estante.'));
    } finally {
      setEditPending(false);
    }
  }

  function confirmArchive(col: Collection) {
    const copy = buildArchiveCollectionCopy({ name: col.name, itemCount: col.itemCount });
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        onPress: () => {
          void (async () => {
            try {
              await updateCollection(col.id, { status: 'archived' });
              setBanner({
                tone: 'warning',
                message: `Estante "${col.name}" arquivada.`,
              });
            } catch (err) {
              Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível arquivar.'));
            }
          })();
        },
      },
    ]);
  }

  function confirmDelete(col: Collection) {
    const copy = buildDeleteCollectionCopy({
      name: col.name,
      itemCount: col.itemCount,
      status: col.status,
    });
    Alert.alert(copy.title, `${copy.description}\n\n${copy.details.join('\n')}`, [
      { text: copy.cancelLabel, style: 'cancel' },
      {
        text: copy.confirmLabel,
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteCollection(col.id);
              if (selectedId === col.id) {
                setSelectedId(null);
              }
              setBanner({
                tone: 'success',
                message: `Estante "${col.name}" excluída. Todos os itens foram preservados.`,
              });
            } catch (err) {
              Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível excluir.'));
            }
          })();
        },
      },
    ]);
  }

  async function handleAddMember(itemId: string, itemTitle: string) {
    if (!activeCollection || busyItemId) return;
    setBusyItemId(itemId);
    try {
      await addItemToCollection(activeCollection.id, itemId);
      await loadMembers(activeCollection.id, null, false);
      setBanner({
        tone: 'success',
        message: `"${itemTitle}" adicionado a "${activeCollection.name}".`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível adicionar o item.'));
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleRemoveMember(itemId: string, itemTitle: string) {
    if (!activeCollection || busyItemId) return;
    setBusyItemId(itemId);
    try {
      await removeItemFromCollection(activeCollection.id, itemId);
      setMemberItems((prev) => prev.filter((item) => item.id !== itemId));
      setBanner({
        tone: 'success',
        message: `"${itemTitle}" removido desta estante e mantido na biblioteca.`,
      });
    } catch (err) {
      Alert.alert('Erro', extractApiErrorMessage(err, 'Não foi possível remover o item.'));
    } finally {
      setBusyItemId(null);
    }
  }

  const candidates = useMemo(() => {
    if (!activeCollection) return [];
    const q = pickerQuery.trim().toLowerCase();
    const allowed = activeCollection.allowedTypes;

    const all = [
      ...books.map((b) => ({
        id: b.id,
        type: 'book' as MediaType,
        title: b.title,
        subtitle: b.details.author,
        collectionIds: b.collectionIds,
      })),
      ...mediaItems.map((m) => ({
        id: m.id,
        type: m.type as MediaType,
        title: m.title,
        subtitle: m.details.creator ?? m.details.album ?? null,
        collectionIds: m.collectionIds,
      })),
    ];

    return all.filter((entry) => {
      if (allowed.length > 0 && !allowed.includes(entry.type)) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) || (entry.subtitle ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeCollection, books, mediaItems, pickerQuery]);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{
        paddingTop: top + 12,
        paddingBottom: bottom + 32,
        paddingHorizontal: 20,
        gap: 14,
      }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Button label="Voltar" icon="arrow-back" variant="ghost" onPress={() => router.back()} />
        <Badge
          label={collections.length === 1 ? '1 estante' : `${collections.length} estantes`}
          tone="info"
        />
      </View>

      <PageHeader
        title="Estantes personalizadas"
        description="Agrupe livros, filmes, séries e músicas favoritos em um só lugar."
        action={
          <Button
            label={showCreate ? 'Fechar formulário' : 'Nova estante'}
            icon={showCreate ? 'close' : 'add'}
            variant={showCreate ? 'outline' : 'primary'}
            onPress={() => {
              setCreateError(null);
              setShowCreate((prev) => !prev);
            }}
          />
        }
      />

      {banner ? (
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
                  banner.tone === 'destructive'
                    ? colors.destructive
                    : banner.tone === 'warning'
                      ? colors.warningForeground
                      : colors.successForeground,
              }}
            >
              {banner.message}
            </Text>
            <Button label="Fechar" variant="ghost" onPress={() => setBanner(null)} />
          </View>
        </Card>
      ) : null}

      {collectionsError ? (
        <Card style={{ gap: 8 }}>
          <Text style={{ fontSize: 13, color: colors.destructive }}>{collectionsError}</Text>
          <Button label="Tentar novamente" variant="outline" onPress={retryCollections} />
        </Card>
      ) : null}

      {showCreate ? (
        <Card style={{ gap: 10 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
            Nova estante
          </Text>
          <InputField
            label="Nome"
            placeholder="Ex: Favoritos 2026"
            value={createName}
            onChangeText={setCreateName}
            maxLength={80}
          />
          <InputField
            label="Descrição (opcional)"
            placeholder="Ex: Leituras e filmes marcantes"
            value={createDescription}
            onChangeText={setCreateDescription}
            maxLength={300}
          />
          <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
            Tipos aceitos (vazio = estante mista)
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {MEDIA_TYPE_OPTIONS.map((opt) => (
              <FilterChip
                key={opt.value}
                label={opt.label}
                active={createAllowedTypes.includes(opt.value)}
                onPress={() => setCreateAllowedTypes((prev) => toggleType(prev, opt.value))}
              />
            ))}
          </View>
          {createError ? (
            <Text style={{ fontSize: 12, color: colors.destructive }}>{createError}</Text>
          ) : null}
          <Button
            label={createPending ? 'Criando...' : 'Criar estante'}
            disabled={createPending}
            onPress={() => void handleCreate()}
          />
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <FilterChip
          label={`Ativas (${collections.filter((c) => (c.status ?? 'active') === 'active').length})`}
          active={statusTab === 'active'}
          onPress={() => setStatusTab('active')}
        />
        <FilterChip
          label={`Arquivadas (${collections.filter((c) => c.status === 'archived').length})`}
          active={statusTab === 'archived'}
          onPress={() => setStatusTab('archived')}
        />
      </View>

      {collectionsLoading && collections.length === 0 ? (
        <View style={{ gap: 10 }}>
          <SkeletonBox height={88} borderRadius={16} />
          <SkeletonBox height={88} borderRadius={16} />
        </View>
      ) : filteredCollections.length === 0 ? (
        <EmptyState
          icon="layers-outline"
          title={statusTab === 'active' ? 'Nenhuma estante ativa' : 'Nenhuma estante arquivada'}
          description="Crie estantes personalizadas para organizar livros, filmes, séries e músicas juntos."
          actionLabel={statusTab === 'active' ? 'Criar estante' : undefined}
          onAction={statusTab === 'active' ? () => setShowCreate(true) : undefined}
        />
      ) : (
        <View style={{ gap: 12 }}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            {filteredCollections.map((col) => (
              <FilterChip
                key={col.id}
                label={`${col.name} (${col.itemCount})`}
                active={col.id === activeCollection?.id}
                onPress={() => {
                  setSelectedId(col.id);
                  setEditingId(null);
                  setShowAddPicker(false);
                }}
              />
            ))}
          </ScrollView>

          {collectionsHasMore ? (
            <Button
              label={collectionsLoadingMore ? 'Carregando...' : 'Carregar mais estantes'}
              variant="outline"
              disabled={collectionsLoadingMore}
              onPress={() => void loadMoreCollections()}
            />
          ) : null}

          {activeCollection ? (
            <Card style={{ gap: 12 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 18, fontWeight: '700', color: colors.foreground }}>
                    {activeCollection.name}
                  </Text>
                  {activeCollection.description ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      {activeCollection.description}
                    </Text>
                  ) : null}
                </View>
                <Badge
                  label={`${activeCollection.itemCount} ${
                    activeCollection.itemCount === 1 ? 'item' : 'itens'
                  }`}
                  tone={activeCollection.status === 'archived' ? 'warning' : 'info'}
                />
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button
                  label="Editar"
                  icon="create-outline"
                  variant="outline"
                  onPress={() => {
                    setEditingId(activeCollection.id);
                    setEditName(activeCollection.name);
                    setEditDescription(activeCollection.description);
                    setEditAllowedTypes([...activeCollection.allowedTypes]);
                    setEditError(null);
                  }}
                />
                {activeCollection.status === 'archived' ? (
                  <Button
                    label="Restaurar"
                    icon="refresh-outline"
                    variant="secondary"
                    onPress={() => {
                      void (async () => {
                        try {
                          await updateCollection(activeCollection.id, { status: 'active' });
                          setStatusTab('active');
                          setSelectedId(activeCollection.id);
                          setBanner({
                            tone: 'success',
                            message: `Estante "${activeCollection.name}" restaurada.`,
                          });
                        } catch (err) {
                          Alert.alert(
                            'Erro',
                            extractApiErrorMessage(err, 'Não foi possível restaurar.'),
                          );
                        }
                      })();
                    }}
                  />
                ) : (
                  <Button
                    label="Arquivar"
                    icon="archive-outline"
                    variant="outline"
                    onPress={() => confirmArchive(activeCollection)}
                  />
                )}
                <Button
                  label="Excluir"
                  icon="trash-outline"
                  variant="destructive"
                  onPress={() => confirmDelete(activeCollection)}
                />
              </View>

              {editingId === activeCollection.id ? (
                <View
                  style={{
                    gap: 10,
                    borderTopWidth: 1,
                    borderTopColor: colors.border,
                    paddingTop: 12,
                  }}
                >
                  <InputField
                    label="Novo nome"
                    value={editName}
                    onChangeText={setEditName}
                    maxLength={80}
                  />
                  <InputField
                    label="Descrição"
                    value={editDescription}
                    onChangeText={setEditDescription}
                    maxLength={300}
                  />
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {MEDIA_TYPE_OPTIONS.map((opt) => (
                      <FilterChip
                        key={opt.value}
                        label={opt.label}
                        active={editAllowedTypes.includes(opt.value)}
                        onPress={() => setEditAllowedTypes((prev) => toggleType(prev, opt.value))}
                      />
                    ))}
                  </View>
                  {editError ? (
                    <Text style={{ fontSize: 12, color: colors.destructive }}>{editError}</Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button
                      label={editPending ? 'Salvando...' : 'Salvar'}
                      disabled={editPending}
                      onPress={() => void handleSaveEdit()}
                    />
                    <Button
                      label="Cancelar"
                      variant="ghost"
                      disabled={editPending}
                      onPress={() => setEditingId(null)}
                    />
                  </View>
                </View>
              ) : null}

              {activeCollection.status === 'active' ? (
                <Button
                  label={showAddPicker ? 'Fechar seleção de itens' : 'Adicionar livros ou mídias'}
                  icon={showAddPicker ? 'close' : 'add'}
                  variant={showAddPicker ? 'outline' : 'primary'}
                  onPress={() => setShowAddPicker((prev) => !prev)}
                />
              ) : null}

              {showAddPicker && activeCollection.status === 'active' ? (
                <View
                  style={{
                    gap: 8,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                    padding: 10,
                  }}
                >
                  <InputField
                    icon="search-outline"
                    placeholder="Buscar na biblioteca..."
                    value={pickerQuery}
                    onChangeText={setPickerQuery}
                  />
                  {candidates.length === 0 ? (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Nenhum item compatível encontrado.
                    </Text>
                  ) : (
                    candidates.map((cand) => {
                      const alreadyIn = cand.collectionIds.includes(activeCollection.id);
                      const busy = busyItemId === cand.id;
                      return (
                        <Pressable
                          key={cand.id}
                          accessibilityRole="button"
                          accessibilityLabel={`${alreadyIn ? 'Remover' : 'Adicionar'} ${cand.title}`}
                          disabled={busyItemId !== null}
                          onPress={() =>
                            void (alreadyIn
                              ? handleRemoveMember(cand.id, cand.title)
                              : handleAddMember(cand.id, cand.title))
                          }
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: alreadyIn ? colors.primary : colors.border,
                            backgroundColor: colors.card,
                            padding: 10,
                          }}
                        >
                          <View style={{ flex: 1, gap: 2 }}>
                            <Text
                              numberOfLines={1}
                              style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}
                            >
                              [{MEDIA_TYPE_SINGULAR[cand.type]}] {cand.title}
                            </Text>
                            {cand.subtitle ? (
                              <Text
                                numberOfLines={1}
                                style={{ fontSize: 11, color: colors.mutedForeground }}
                              >
                                {cand.subtitle}
                              </Text>
                            ) : null}
                          </View>
                          <Badge
                            label={busy ? '...' : alreadyIn ? 'Na estante' : 'Adicionar'}
                            tone={alreadyIn ? 'success' : 'info'}
                          />
                        </Pressable>
                      );
                    })
                  )}
                </View>
              ) : null}

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 6 }}
              >
                {([{ value: 'all', label: 'Todos' }, ...MEDIA_TYPE_OPTIONS] as const).map((opt) => (
                  <FilterChip
                    key={opt.value}
                    label={opt.label}
                    active={itemsTypeFilter === opt.value}
                    onPress={() => setItemsTypeFilter(opt.value)}
                  />
                ))}
              </ScrollView>

              {memberError ? (
                <Text style={{ fontSize: 12, color: colors.destructive }}>{memberError}</Text>
              ) : null}

              {memberLoading ? (
                <SkeletonBox height={80} borderRadius={12} />
              ) : memberItems.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                  Nenhum item associado com os filtros atuais.
                </Text>
              ) : (
                <View style={{ gap: 10 }}>
                  {memberItems.map((item) => (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.border,
                        padding: 10,
                      }}
                    >
                      <View
                        style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}
                      >
                        <MobileCover
                          type={item.type}
                          title={item.title}
                          coverUrl={item.coverUrl}
                          width={42}
                          height={item.type === 'music' ? 42 : 60}
                        />
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text
                            numberOfLines={2}
                            style={{ fontSize: 14, fontWeight: '700', color: colors.foreground }}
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
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                            <Badge label={MEDIA_TYPE_SINGULAR[item.type]} tone="muted" />
                            <Badge
                              label={STATUS_LABELS[item.status]}
                              tone={getStatusTone(item.status)}
                            />
                          </View>
                        </View>
                      </View>
                      <Button
                        label={busyItemId === item.id ? '...' : 'Remover'}
                        variant="outline"
                        disabled={busyItemId !== null}
                        onPress={() => void handleRemoveMember(item.id, item.title)}
                      />
                    </View>
                  ))}

                  {memberNextCursor ? (
                    <Button
                      label={memberLoadingMore ? 'Carregando...' : 'Carregar mais itens'}
                      variant="outline"
                      disabled={memberLoadingMore}
                      onPress={() => void loadMembers(activeCollection.id, memberNextCursor, true)}
                    />
                  ) : null}
                </View>
              )}
            </Card>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
}
