'use client';

import {
  buildArchiveCollectionCopy,
  buildDeleteCollectionCopy,
  type CollectionComputedStats,
  type CollectionLibraryItemLike,
  type CollectionMediaTypeFilter,
  computeCollectionStats,
  extractApiErrorMessage,
  filterCollections,
  formatCollectionTypeBreakdown,
  type MediaStatus,
  type MediaType,
} from '@bookself/shared';
import { ArrowUpRight, Layers, Plus, Search, Star } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatAllowedTypesSummary,
  MEDIA_TYPE_OPTIONS,
} from '@/components/collections/collection-constants';
import { CollectionMosaic } from '@/components/collections/collection-mosaic';

const CreateCollectionDialog = dynamic(
  () =>
    import('@/components/collections/collection-form-dialogs').then(
      (mod) => mod.CreateCollectionDialog,
    ),
  { ssr: false },
);

const CollectionDetailView = dynamic(
  () =>
    import('@/components/collections/collection-detail-view').then(
      (mod) => mod.CollectionDetailView,
    ),
  { ssr: false },
);
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { CollectionsSplitSkeleton } from '@/components/ui/page-skeleton';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  type Collection,
  type CollectionMemberItem,
  type CollectionStatus,
  type SharedCollectionShowcase,
  useBookself,
} from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

export function CollectionsPageClient() {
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
    publishCollectionShare,
    revokeCollectionShare,
    books,
    mediaItems,
  } = useBookself();

  useEffect(() => {
    void ensureCollectionsLoaded();
  }, [ensureCollectionsLoaded]);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const [statusTab, setStatusTab] = useState<CollectionStatus>('active');
  const [collectionQuery, setCollectionQuery] = useState('');
  const [collectionTypeFilter, setCollectionTypeFilter] =
    useState<CollectionMediaTypeFilter>('all');
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [shareOpenId, setShareOpenId] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);

  const [itemsTypeFilter, setItemsTypeFilter] = useState<'all' | MediaType>('all');
  const [itemsStatusFilter, setItemsStatusFilter] = useState<'all' | MediaStatus>('all');
  const [memberItems, setMemberItems] = useState<CollectionMemberItem[]>([]);
  const [memberNextCursor, setMemberNextCursor] = useState<string | null>(null);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberLoadingMore, setMemberLoadingMore] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [showAddPicker, setShowAddPicker] = useState(false);
  useEffect(() => {
    if (!showAddPicker) return;
    void ensureBooksLoaded();
    void ensureMediaLoaded();
  }, [showAddPicker, ensureBooksLoaded, ensureMediaLoaded]);
  const [pickerQuery, setPickerQuery] = useState('');
  const [membershipBusyId, setMembershipBusyId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const archiveConfirm = useConfirmDialog<Collection>();
  const deleteConfirm = useConfirmDialog<Collection>();

  const combinedLibraryItems = useMemo<CollectionLibraryItemLike[]>(() => {
    const mappedBooks: CollectionLibraryItemLike[] = books.map((book) => ({
      id: book.id,
      type: 'book',
      title: book.title,
      coverUrl: book.coverUrl ?? null,
      status: book.status,
      rating: book.rating ?? null,
      collectionIds: book.collectionIds,
      updatedAt: book.updatedAt,
    }));
    const mappedMedia: CollectionLibraryItemLike[] = mediaItems.map((item) => ({
      id: item.id,
      type: item.type,
      title: item.title,
      coverUrl: item.coverUrl ?? null,
      status: item.status,
      rating: item.rating ?? null,
      collectionIds: item.collectionIds,
      updatedAt: item.updatedAt,
    }));
    return [...mappedBooks, ...mappedMedia];
  }, [books, mediaItems]);

  const memberItemsAsStatsInput = useMemo<CollectionLibraryItemLike[]>(
    () =>
      memberItems.map((item) => ({
        id: item.id,
        type: item.type,
        title: item.title,
        coverUrl: item.coverUrl ?? null,
        status: item.status,
        rating: item.rating ?? null,
        collectionIds: item.collectionIds,
        updatedAt: item.updatedAt,
      })),
    [memberItems],
  );

  const statusTabCollections = useMemo(
    () => collections.filter((col) => (col.status ?? 'active') === statusTab),
    [collections, statusTab],
  );

  const unfilteredStatsMap = useMemo(() => {
    const map = new Map<string, CollectionComputedStats>();
    for (const col of collections) {
      map.set(col.id, computeCollectionStats(col, combinedLibraryItems));
    }
    return map;
  }, [collections, combinedLibraryItems]);

  const filteredCollections = useMemo(
    () =>
      filterCollections(
        collections,
        {
          status: statusTab,
          query: collectionQuery,
          mediaType: collectionTypeFilter,
        },
        unfilteredStatsMap,
      ),
    [collectionQuery, collectionTypeFilter, collections, statusTab, unfilteredStatsMap],
  );

  const activeCollection = useMemo(() => {
    if (!selectedCollectionId) return null;
    return collections.find((c) => c.id === selectedCollectionId) ?? null;
  }, [collections, selectedCollectionId]);

  const activeCollectionId = activeCollection?.id ?? null;

  const activeStats = useMemo(() => {
    if (!activeCollection) return null;
    const explicit =
      itemsTypeFilter === 'all' && itemsStatusFilter === 'all' && !memberLoading
        ? memberItemsAsStatsInput
        : undefined;
    return computeCollectionStats(activeCollection, combinedLibraryItems, explicit);
  }, [
    activeCollection,
    combinedLibraryItems,
    itemsStatusFilter,
    itemsTypeFilter,
    memberItemsAsStatsInput,
    memberLoading,
  ]);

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
          ...(itemsStatusFilter !== 'all' ? { status: itemsStatusFilter } : {}),
          limit: 20,
          cursor,
        });
        setMemberItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setMemberNextCursor(res.nextCursor);
      } catch (err) {
        setMemberError(
          extractApiErrorMessage(err, 'Não foi possível carregar os itens desta coleção.'),
        );
      } finally {
        setMemberLoading(false);
        setMemberLoadingMore(false);
      }
    },
    [fetchCollectionItems, itemsStatusFilter, itemsTypeFilter],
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

  function resetSelectionUI(nextId: string | null) {
    setSelectedCollectionId(nextId);
    setEditingId(null);
    setShowAddPicker(false);
    setActionsMenuOpen(false);
    setShareOpenId(null);
    setShareError(null);
    setItemsTypeFilter('all');
    setItemsStatusFilter('all');
  }

  async function handleRestoreCollection(col: Collection) {
    try {
      await updateCollection(col.id, { status: 'active' });
      setStatusTab('active');
      setSelectedCollectionId(col.id);
      setFeedback({
        tone: 'success',
        message: `Coleção "${col.name}" restaurada para Ativas.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível restaurar a coleção.'),
      });
    }
  }

  async function handlePublishShare(): Promise<SharedCollectionShowcase | null> {
    if (!activeCollection || shareBusy) return null;
    setShareBusy(true);
    setShareError(null);
    try {
      const hadShare = Boolean(activeCollection.shareId);
      const res = await publishCollectionShare(activeCollection.id);
      if (res) {
        setFeedback({
          tone: 'success',
          message: hadShare
            ? `Vitrine de "${activeCollection.name}" atualizada mantendo o mesmo link.`
            : `Vitrine pública de "${activeCollection.name}" publicada.`,
        });
        return res.showcase;
      }
      return null;
    } catch (err) {
      const msg = extractApiErrorMessage(err, 'Não foi possível gerar o link da vitrine.');
      setShareError(msg);
      return null;
    } finally {
      setShareBusy(false);
    }
  }

  async function handleRevokeShare(): Promise<void> {
    if (!activeCollection || shareBusy) return;
    setShareBusy(true);
    setShareError(null);
    try {
      await revokeCollectionShare(activeCollection.id);
      setFeedback({
        tone: 'warning',
        message: `Link da vitrine de "${activeCollection.name}" revogado.`,
      });
    } catch (err) {
      setShareError(extractApiErrorMessage(err, 'Não foi possível revogar o link da vitrine.'));
    } finally {
      setShareBusy(false);
    }
  }

  async function handleAddMember(itemId: string, itemTitle: string) {
    if (!activeCollection || membershipBusyId) return;
    setMembershipBusyId(itemId);
    try {
      await addItemToCollection(activeCollection.id, itemId);
      await loadMembers(activeCollection.id, null, false);
      setFeedback({
        tone: 'success',
        message: `"${itemTitle}" adicionado à coleção "${activeCollection.name}".`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível adicionar o item à coleção.'),
      });
    } finally {
      setMembershipBusyId(null);
    }
  }

  async function handleRemoveMember(itemId: string, itemTitle: string) {
    if (!activeCollection || membershipBusyId) return;
    setMembershipBusyId(itemId);
    try {
      await removeItemFromCollection(activeCollection.id, itemId);
      setMemberItems((prev) => prev.filter((item) => item.id !== itemId));
      setFeedback({
        tone: 'success',
        message: `"${itemTitle}" removido desta coleção e mantido na sua biblioteca.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível remover o item da coleção.'),
      });
    } finally {
      setMembershipBusyId(null);
    }
  }

  const candidateLibraryItems = useMemo(() => {
    if (!activeCollection) return [];
    const normalizedQuery = pickerQuery.trim().toLowerCase();
    const allowed = activeCollection.allowedTypes;

    const bookCandidates = books.map((book) => ({
      id: book.id,
      type: 'book' as MediaType,
      title: book.title,
      subtitle: book.details.author,
      coverUrl: book.coverUrl ?? null,
      collectionIds: book.collectionIds,
    }));
    const mediaCandidates = mediaItems.map((item) => ({
      id: item.id,
      type: item.type as MediaType,
      title: item.title,
      subtitle: item.details.creator ?? null,
      coverUrl: item.coverUrl ?? null,
      collectionIds: item.collectionIds,
    }));

    return [...bookCandidates, ...mediaCandidates].filter((entry) => {
      if (allowed.length > 0 && !allowed.includes(entry.type)) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        entry.title.toLowerCase().includes(normalizedQuery) ||
        (entry.subtitle ?? '').toLowerCase().includes(normalizedQuery)
      );
    });
  }, [activeCollection, books, mediaItems, pickerQuery]);

  const collectionNamesById = useMemo(
    () => new Map(collections.map((c) => [c.id, c.name])),
    [collections],
  );

  const hasActiveFilters = collectionQuery.trim().length > 0 || collectionTypeFilter !== 'all';

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        className="border-0 pb-0"
        title="Coleções"
        description="Reúna livros, filmes e séries em estantes curadas."
        badge={
          <Badge variant="secondary" className="font-metric tabular-nums">
            {collections.length} {collections.length === 1 ? 'coleção' : 'coleções'}
          </Badge>
        }
        actions={
          <Button type="button" size="sm" onClick={() => setShowCreateForm(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Nova coleção</span>
          </Button>
        }
      />

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {collectionsError && collections.length > 0 ? (
        <Alert tone="error">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>{collectionsError}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="w-full shrink-0 sm:w-auto"
              onClick={retryCollections}
            >
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {showCreateForm ? (
        <CreateCollectionDialog
          open={showCreateForm}
          onOpenChange={setShowCreateForm}
          onCreate={createCollection}
          onCreated={(created, name) => {
            setStatusTab('active');
            setCollectionQuery('');
            setCollectionTypeFilter('all');
            if (created) {
              setSelectedCollectionId(created.id);
            }
            setFeedback({
              tone: 'success',
              message: `Coleção "${name}" criada com sucesso.`,
            });
          }}
        />
      ) : null}

      {collectionsLoading && collections.length === 0 ? (
        <div aria-busy="true">
          <p role="status" aria-live="polite" className="sr-only">
            Carregando coleções…
          </p>
          <CollectionsSplitSkeleton />
        </div>
      ) : collectionsError && collections.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="Não foi possível carregar suas coleções"
          description={collectionsError}
          action={
            <Button type="button" size="sm" variant="outline" onClick={retryCollections}>
              Tentar novamente
            </Button>
          }
        />
      ) : collections.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="Nenhuma coleção criada ainda"
          description="Crie coleções para reunir livros, filmes e séries com mosaico de capas e vitrine compartilhável."
          action={
            <Button type="button" size="sm" onClick={() => setShowCreateForm(true)}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Criar primeira coleção</span>
            </Button>
          }
        />
      ) : activeCollection && activeStats ? (
        <CollectionDetailView
          collections={collections}
          collection={activeCollection}
          stats={activeStats}
          collectionNamesById={collectionNamesById}
          shareOpen={shareOpenId === activeCollection.id}
          shareBusy={shareBusy}
          shareError={shareError}
          editing={editingId === activeCollection.id}
          actionsMenuOpen={actionsMenuOpen}
          showAddPicker={showAddPicker}
          pickerQuery={pickerQuery}
          candidateLibraryItems={candidateLibraryItems}
          itemsTypeFilter={itemsTypeFilter}
          itemsStatusFilter={itemsStatusFilter}
          memberItems={memberItems}
          memberNextCursor={memberNextCursor}
          memberLoading={memberLoading}
          memberLoadingMore={memberLoadingMore}
          memberError={memberError}
          membershipBusyId={membershipBusyId}
          onBack={() => resetSelectionUI(null)}
          onSwitchCollection={(nextId) => resetSelectionUI(nextId)}
          onToggleShare={() => {
            setShareError(null);
            setShareOpenId((prev) => (prev === activeCollection.id ? null : activeCollection.id));
          }}
          onStartEditing={() => {
            setEditingId(activeCollection.id);
            setShareOpenId(null);
          }}
          onSetEditing={(open) => setEditingId(open ? activeCollection.id : null)}
          onUpdateCollection={updateCollection}
          onCollectionSaved={(updated) => {
            if (updated) {
              setFeedback({
                tone: 'success',
                message: `Coleção "${updated.name}" atualizada.`,
              });
            }
          }}
          onSetActionsMenuOpen={setActionsMenuOpen}
          onRestore={() => void handleRestoreCollection(activeCollection)}
          onRequestArchive={(trigger) => archiveConfirm.open(activeCollection, trigger)}
          onRequestDelete={(trigger) => deleteConfirm.open(activeCollection, trigger)}
          onPublishShare={handlePublishShare}
          onRevokeShare={handleRevokeShare}
          onNotify={(tone, message) => setFeedback({ tone, message })}
          onOpenAddPicker={() => {
            setPickerQuery('');
            setShowAddPicker(true);
          }}
          onSetShowAddPicker={setShowAddPicker}
          onPickerQueryChange={setPickerQuery}
          onAddMember={(itemId, title) => void handleAddMember(itemId, title)}
          onRemoveMember={(itemId, title) => void handleRemoveMember(itemId, title)}
          onItemsTypeFilterChange={setItemsTypeFilter}
          onItemsStatusFilterChange={setItemsStatusFilter}
          onRetryMembers={() => void loadMembers(activeCollection.id, null, false)}
          onLoadMoreMembers={() => void loadMembers(activeCollection.id, memberNextCursor, true)}
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:flex-1">
              <div
                className="grid shrink-0 grid-cols-2 rounded-lg border border-border bg-surface-subtle p-1 sm:w-56"
                role="group"
                aria-label="Filtrar coleções por status"
              >
                {(
                  [
                    { value: 'active', label: 'Ativas' },
                    { value: 'archived', label: 'Arquivadas' },
                  ] as const
                ).map((tab) => {
                  const count = collections.filter(
                    (c) => (c.status ?? 'active') === tab.value,
                  ).length;
                  const active = statusTab === tab.value;
                  return (
                    <Button
                      variant="ghost"
                      size="bare"
                      key={tab.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setStatusTab(tab.value)}
                      className={cn(
                        'min-h-8 rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors',
                        active
                          ? 'bg-card text-foreground shadow-sm ring-1 ring-inset ring-border'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {tab.label} ({count})
                    </Button>
                  );
                })}
              </div>

              <div className="relative min-w-0 flex-1 lg:max-w-xs">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="collections-search"
                  aria-label="Buscar coleções por nome ou descrição"
                  placeholder="Buscar coleções…"
                  value={collectionQuery}
                  onChange={(e) => setCollectionQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
            </div>

            <ToggleGroup
              type="single"
              aria-label="Filtrar por mídia"
              value={collectionTypeFilter}
              onValueChange={(value) => {
                if (value) setCollectionTypeFilter(value as CollectionMediaTypeFilter);
              }}
              className="gap-1.5"
            >
              {([{ value: 'all', label: 'Todas' }, ...MEDIA_TYPE_OPTIONS] as const).map(
                (option) => (
                  <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className="min-h-9 rounded-lg border border-border bg-card px-3 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:shadow-none data-[state=on]:ring-0 sm:min-h-8"
                  >
                    {option.label}
                  </ToggleGroupItem>
                ),
              )}
            </ToggleGroup>
          </div>

          {filteredCollections.length === 0 ? (
            <EmptyState
              icon={Layers}
              title={
                hasActiveFilters
                  ? 'Nenhuma coleção encontrada'
                  : statusTab === 'active'
                    ? 'Nenhuma coleção ativa'
                    : 'Nenhuma coleção arquivada'
              }
              description={
                hasActiveFilters
                  ? 'Ajuste a busca ou o filtro de mídia para ver outras coleções.'
                  : statusTab === 'active'
                    ? 'Crie uma nova coleção ou restaure uma coleção arquivada.'
                    : 'Coleções arquivadas ficam preservadas aqui para consulta ou restauração.'
              }
              action={
                hasActiveFilters ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setCollectionQuery('');
                      setCollectionTypeFilter('all');
                    }}
                  >
                    Limpar filtros
                  </Button>
                ) : statusTab === 'active' && statusTabCollections.length === 0 ? (
                  <Button type="button" size="sm" onClick={() => setShowCreateForm(true)}>
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Nova coleção</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-4">
              <div
                className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
                aria-label="Grade de coleções"
              >
                {filteredCollections.map((col) => {
                  const computed =
                    unfilteredStatsMap.get(col.id) ??
                    computeCollectionStats(col, combinedLibraryItems);
                  const breakdown = formatCollectionTypeBreakdown(computed.typeCounts);
                  const subtitleSummary =
                    breakdown.length > 0
                      ? breakdown.map((entry) => entry.label).join(' · ')
                      : formatAllowedTypesSummary(col.allowedTypes);

                  return (
                    <Card
                      key={col.id}
                      interactive
                      className="flex flex-col overflow-hidden transition-colors hover:border-primary/50"
                    >
                      <Button
                        variant="ghost"
                        size="bare"
                        type="button"
                        onClick={() => resetSelectionUI(col.id)}
                        className="flex h-full w-full flex-col items-stretch justify-between gap-4 p-4 text-left"
                      >
                        <div className="space-y-3.5">
                          <div className="flex items-start justify-between gap-3">
                            <CollectionMosaic
                              items={computed.mosaicItems}
                              name={col.name}
                              totalCount={computed.totalItems}
                              size="md"
                            />
                            <div className="flex flex-col items-end gap-1.5">
                              <Badge variant="secondary" className="font-metric tabular-nums">
                                {computed.totalItems} {computed.totalItems === 1 ? 'obra' : 'obras'}
                              </Badge>
                              {col.shareId ? <Badge variant="success">Vitrine</Badge> : null}
                              {col.status === 'archived' ? (
                                <Badge variant="warning">Arquivada</Badge>
                              ) : null}
                            </div>
                          </div>

                          <div className="min-w-0 space-y-1">
                            <p className="truncate text-base font-semibold leading-snug tracking-tight text-foreground">
                              {col.name}
                            </p>
                            <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                              {col.description || subtitleSummary}
                            </p>
                          </div>
                        </div>

                        <div className="mt-auto border-t border-border/60 pt-3">
                          {computed.totalItems > 0 ? (
                            <div className="space-y-1.5">
                              <Progress
                                value={computed.completionPercent}
                                tone="success"
                                size="sm"
                                label={`Progresso de conclusão da coleção ${col.name}`}
                                valueText={`${computed.completionPercent}%`}
                              />
                              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
                                <span className="font-metric font-medium text-foreground">
                                  {computed.completionPercent}% concluído
                                </span>
                                {computed.averageRating !== null ? (
                                  <span className="font-metric inline-flex items-center gap-1 font-medium text-foreground">
                                    <Star className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                                    <span>{computed.averageRating.toFixed(1)}</span>
                                  </span>
                                ) : (
                                  <span>Sem notas</span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                              <span>Sem itens ainda</span>
                              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                                Abrir
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </span>
                            </div>
                          )}
                        </div>
                      </Button>
                    </Card>
                  );
                })}
              </div>

              {collectionsHasMore ? (
                <div className="flex justify-center">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={collectionsLoadingMore}
                    onClick={() => void loadMoreCollections()}
                  >
                    {collectionsLoadingMore ? 'Carregando…' : 'Carregar mais coleções'}
                  </Button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={archiveConfirm.isOpen}
        copy={
          archiveConfirm.target
            ? buildArchiveCollectionCopy({
                name: archiveConfirm.target.name,
                itemCount: archiveConfirm.target.itemCount,
              })
            : null
        }
        pending={archiveConfirm.pending}
        error={archiveConfirm.error}
        returnFocusTo={archiveConfirm.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => archiveConfirm.cancel('button')}
        onConfirm={async () => {
          await archiveConfirm.confirm(async (target) => {
            await updateCollection(target.id, { status: 'archived' });
            setFeedback({
              tone: 'warning',
              message: `Coleção "${target.name}" arquivada. Seus itens continuam preservados.`,
            });
          }, 'Não foi possível arquivar a coleção.');
        }}
      />

      <ConfirmDialog
        open={deleteConfirm.isOpen}
        copy={
          deleteConfirm.target
            ? buildDeleteCollectionCopy({
                name: deleteConfirm.target.name,
                itemCount: deleteConfirm.target.itemCount,
                status: deleteConfirm.target.status,
              })
            : null
        }
        pending={deleteConfirm.pending}
        error={deleteConfirm.error}
        returnFocusTo={deleteConfirm.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => deleteConfirm.cancel('button')}
        onConfirm={async () => {
          await deleteConfirm.confirm(async (target) => {
            await deleteCollection(target.id);
            if (selectedCollectionId === target.id) {
              setSelectedCollectionId(null);
            }
            if (shareOpenId === target.id) {
              setShareOpenId(null);
            }
            setFeedback({
              tone: 'success',
              message: `Coleção "${target.name}" excluída. Todos os itens foram mantidos na biblioteca.`,
            });
          }, 'Não foi possível excluir a coleção.');
        }}
      />
    </div>
  );
}
