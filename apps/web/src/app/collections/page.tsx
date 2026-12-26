'use client';

import {
  buildArchiveCollectionCopy,
  buildDeleteCollectionCopy,
  type CollectionComputedStats,
  type CollectionLibraryItemLike,
  type CollectionMediaTypeFilter,
  computeCollectionStats,
  createCollectionSchema,
  extractApiErrorMessage,
  filterCollections,
  formatCollectionTypeBreakdown,
  getStatusTone,
  type MediaStatus,
  type MediaType,
  updateCollectionSchema,
} from '@bookself/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { CollectionMosaic } from '@/components/collections/collection-mosaic';
import { MediaCover } from '@/components/media-cover';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { CollectionsSplitSkeleton } from '@/components/ui/page-skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  type Collection,
  type CollectionMemberItem,
  type CollectionStatus,
  type SharedCollectionShowcase,
  useBookself,
} from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const CollectionSharePanel = dynamic(
  () =>
    import('@/components/collections/collection-share-panel').then(
      (mod) => mod.CollectionSharePanel,
    ),
  {
    ssr: false,
    loading: () => <Skeleton className="h-28 w-full rounded-xl" />,
  },
);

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

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const BADGE_VARIANT_BY_TONE: Record<ReturnType<typeof getStatusTone>, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

function formatAllowedTypesSummary(allowedTypes: readonly MediaType[]): string {
  if (allowedTypes.length === 0) return 'Coleção mista (todas as mídias)';
  return allowedTypes
    .map((mt) => MEDIA_TYPE_OPTIONS.find((o) => o.value === mt)?.label ?? mt)
    .join(', ');
}

export default function CollectionsPage() {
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
  const [createName, setCreateName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createAllowedTypes, setCreateAllowedTypes] = useState<MediaType[]>([]);
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAllowedTypes, setEditAllowedTypes] = useState<MediaType[]>([]);
  const [editPending, setEditPending] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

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

  function toggleTypeInList(list: MediaType[], target: MediaType): MediaType[] {
    return list.includes(target) ? list.filter((t) => t !== target) : [...list, target];
  }

  async function handleCreateSubmit(event: React.FormEvent) {
    event.preventDefault();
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
      setShowCreateForm(false);
      setStatusTab('active');
      setCollectionQuery('');
      setCollectionTypeFilter('all');
      if (created) {
        setSelectedCollectionId(created.id);
      }
      setFeedback({
        tone: 'success',
        message: `Coleção "${parsed.data.name}" criada com sucesso.`,
      });
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Não foi possível criar a coleção.'));
    } finally {
      setCreatePending(false);
    }
  }

  function startEditing(col: Collection) {
    setEditingId(col.id);
    setEditName(col.name);
    setEditDescription(col.description);
    setEditAllowedTypes([...col.allowedTypes]);
    setEditError(null);
    setShareOpenId(null);
  }

  async function handleSaveEdit(event: React.FormEvent) {
    event.preventDefault();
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
        setFeedback({
          tone: 'success',
          message: `Coleção "${updated.name}" atualizada.`,
        });
      }
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível atualizar a coleção.'));
    } finally {
      setEditPending(false);
    }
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
          <Button
            type="button"
            size="sm"
            onClick={() => {
              setCreateError(null);
              setShowCreateForm(true);
            }}
          >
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

      <Dialog
        open={showCreateForm}
        onOpenChange={(open) => {
          if (!createPending) {
            setShowCreateForm(open);
            if (!open) setCreateError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Nova coleção</DialogTitle>
            <DialogDescription>
              Deixe todos os tipos desmarcados para criar uma coleção mista ou restrinja aos tipos
              desejados.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
            <Field>
              <Label htmlFor="create-collection-name">Nome da coleção</Label>
              <Input
                id="create-collection-name"
                placeholder="Ex: Favoritos 2026"
                value={createName}
                onChange={(e) => setCreateName(e.target.value)}
                maxLength={80}
                required
              />
            </Field>
            <Field>
              <Label htmlFor="create-collection-desc">Descrição (opcional)</Label>
              <Input
                id="create-collection-desc"
                placeholder="Ex: Obras e filmes para reler e rever"
                value={createDescription}
                onChange={(e) => setCreateDescription(e.target.value)}
                maxLength={300}
              />
            </Field>

            <div className="space-y-2">
              <p className="text-xs font-medium text-foreground">
                Tipos aceitos (opcional — vazio aceita qualquer mídia)
              </p>
              <div className="flex flex-wrap gap-2">
                {MEDIA_TYPE_OPTIONS.map((option) => {
                  const selected = createAllowedTypes.includes(option.value);
                  return (
                    <Button
                      variant="ghost"
                      size="bare"
                      key={option.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() =>
                        setCreateAllowedTypes((prev) => toggleTypeInList(prev, option.value))
                      }
                      className={cn(
                        'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-secondary',
                      )}
                    >
                      {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                      <span>{option.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {createError ? <Alert tone="error">{createError}</Alert> : null}

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowCreateForm(false)}
                disabled={createPending}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={createPending}>
                {createPending ? 'Criando…' : 'Criar coleção'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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
        <div className="space-y-5">
          {/* Barra superior de navegação e troca rápida entre coleções */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="-ml-2 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setSelectedCollectionId(null);
                setEditingId(null);
                setShowAddPicker(false);
                setActionsMenuOpen(false);
                setShareOpenId(null);
                setShareError(null);
                setItemsTypeFilter('all');
                setItemsStatusFilter('all');
              }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Todas as coleções</span>
            </Button>

            {collections.length > 1 ? (
              <Select
                value={activeCollection.id}
                onValueChange={(nextId) => {
                  setSelectedCollectionId(nextId);
                  setEditingId(null);
                  setShowAddPicker(false);
                  setActionsMenuOpen(false);
                  setShareOpenId(null);
                  setShareError(null);
                  setItemsTypeFilter('all');
                  setItemsStatusFilter('all');
                }}
              >
                <SelectTrigger
                  id="collection-quick-switch"
                  aria-label="Trocar coleção aberta"
                  className="h-9 w-full bg-card sm:w-56"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  {collections.map((col) => (
                    <SelectItem key={col.id} value={col.id}>
                      {col.name}
                      {col.status === 'archived' ? ' (Arquivada)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
          </div>

          {/* Hero unificado ocupando toda a largura */}
          <Card>
            <CardContent className="space-y-5 p-5 sm:p-6">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex min-w-0 flex-1 items-start gap-4 sm:gap-5">
                  <CollectionMosaic
                    items={activeStats.mosaicItems}
                    name={activeCollection.name}
                    totalCount={activeStats.totalItems}
                    size="lg"
                    className="h-20 w-20 sm:h-24 sm:w-24"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="break-words text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
                        {activeCollection.name}
                      </h2>
                      {activeCollection.shareId ? (
                        <Badge variant="success">Vitrine ativa</Badge>
                      ) : null}
                      {activeCollection.status === 'archived' ? (
                        <Badge variant="warning">Arquivada</Badge>
                      ) : null}
                    </div>
                    <p className="break-words text-sm leading-relaxed text-muted-foreground">
                      {activeCollection.description ||
                        formatAllowedTypesSummary(activeCollection.allowedTypes)}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={
                      shareOpenId === activeCollection.id
                        ? 'default'
                        : activeCollection.shareId
                          ? 'secondary'
                          : 'outline'
                    }
                    onClick={() => {
                      setShareError(null);
                      setShareOpenId((prev) =>
                        prev === activeCollection.id ? null : activeCollection.id,
                      );
                    }}
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {shareOpenId === activeCollection.id
                        ? 'Ocultar vitrine'
                        : activeCollection.shareId
                          ? 'Vitrine'
                          : 'Compartilhar'}
                    </span>
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => startEditing(activeCollection)}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </Button>

                  <Popover open={actionsMenuOpen} onOpenChange={setActionsMenuOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        size="icon"
                        variant="outline"
                        aria-label="Mais ações da coleção"
                        title="Mais ações"
                        className="h-9 w-9"
                      >
                        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" className="w-52 p-1.5 sm:p-1.5">
                      <div className="flex flex-col gap-0.5">
                        {activeCollection.status === 'archived' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start text-foreground"
                            onClick={() => {
                              setActionsMenuOpen(false);
                              void handleRestoreCollection(activeCollection);
                            }}
                          >
                            <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                            <span>Restaurar coleção</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="w-full justify-start text-foreground"
                            onClick={(e) => {
                              setActionsMenuOpen(false);
                              archiveConfirm.open(activeCollection, e.currentTarget);
                            }}
                          >
                            <Archive className="h-4 w-4" aria-hidden="true" />
                            <span>Arquivar coleção</span>
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="w-full justify-start text-destructive hover:bg-destructive-subtle hover:text-destructive-foreground"
                          onClick={(e) => {
                            setActionsMenuOpen(false);
                            deleteConfirm.open(activeCollection, e.currentTarget);
                          }}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                          <span>Excluir coleção</span>
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* Faixa compacta de métricas */}
              <div className="grid grid-cols-1 divide-y divide-border/80 rounded-xl border border-border/80 bg-surface-subtle/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                <div className="flex items-center justify-between gap-3 px-4 py-3 sm:flex-col sm:items-start sm:justify-center sm:gap-1">
                  <p className="text-xs font-medium text-muted-foreground">Acervo</p>
                  <div className="flex items-baseline gap-2">
                    <p className="font-metric text-xl font-semibold leading-none text-foreground tabular-nums">
                      {activeStats.totalItems}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatCollectionTypeBreakdown(activeStats.typeCounts)
                        .map((entry) => entry.label)
                        .join(' · ') || 'Nenhum item'}
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-muted-foreground">Conclusão</p>
                    <span className="font-metric text-sm font-semibold text-foreground tabular-nums">
                      {activeStats.completionPercent}%
                    </span>
                  </div>
                  <Progress
                    value={activeStats.completionPercent}
                    tone="success"
                    size="sm"
                    label={`Progresso de conclusão da coleção ${activeCollection.name}`}
                    valueText={`${activeStats.completionPercent}%`}
                  />
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {activeStats.totalItems === 0
                      ? 'Sem progresso ainda'
                      : `${activeStats.completedCount} de ${activeStats.knownItemsCount || activeStats.totalItems} ${activeStats.knownItemsCount === 1 ? 'obra concluída' : 'obras concluídas'}`}
                  </p>
                </div>

                <div className="flex items-center justify-between gap-3 px-4 py-3 sm:flex-col sm:items-start sm:justify-center sm:gap-1">
                  <p className="text-xs font-medium text-muted-foreground">Nota média</p>
                  <div className="flex items-baseline gap-2">
                    <p className="font-metric flex items-center gap-1.5 text-xl font-semibold leading-none text-foreground tabular-nums">
                      <Star className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                      <span>
                        {activeStats.averageRating !== null
                          ? activeStats.averageRating.toFixed(1)
                          : '—'}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {activeStats.ratedCount > 0
                        ? `${activeStats.ratedCount} ${activeStats.ratedCount === 1 ? 'avaliado' : 'avaliados'}`
                        : 'Sem avaliações'}
                    </p>
                  </div>
                </div>
              </div>

              {shareOpenId === activeCollection.id ? (
                <CollectionSharePanel
                  collection={activeCollection}
                  stats={activeStats}
                  busy={shareBusy}
                  error={shareError}
                  onPublish={handlePublishShare}
                  onRevoke={handleRevokeShare}
                  onNotify={(tone, message) => setFeedback({ tone, message })}
                />
              ) : null}
            </CardContent>
          </Card>

          <Dialog
            open={editingId === activeCollection.id}
            onOpenChange={(open) => {
              if (!open && !editPending) {
                setEditingId(null);
                setEditError(null);
              }
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Editar coleção</DialogTitle>
                <DialogDescription>
                  Atualize nome, descrição ou tipos aceitos. Os itens já associados permanecem
                  preservados.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
                <Field>
                  <Label htmlFor="edit-collection-name">Nome da coleção</Label>
                  <Input
                    id="edit-collection-name"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    maxLength={80}
                    required
                  />
                </Field>
                <Field>
                  <Label htmlFor="edit-collection-desc">Descrição</Label>
                  <Textarea
                    id="edit-collection-desc"
                    rows={2}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    maxLength={300}
                  />
                </Field>
                <div className="space-y-2">
                  <p className="text-xs font-medium text-foreground">
                    Tipos aceitos (vazio = coleção mista)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {MEDIA_TYPE_OPTIONS.map((option) => {
                      const selected = editAllowedTypes.includes(option.value);
                      return (
                        <Button
                          variant="ghost"
                          size="bare"
                          key={option.value}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setEditAllowedTypes((prev) => toggleTypeInList(prev, option.value))
                          }
                          className={cn(
                            'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors',
                            selected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-secondary',
                          )}
                        >
                          {selected ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                          <span>{option.label}</span>
                        </Button>
                      );
                    })}
                  </div>
                </div>
                {editError ? <Alert tone="error">{editError}</Alert> : null}
                <DialogFooter className="gap-2 sm:gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={editPending}
                    onClick={() => setEditingId(null)}
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={editPending}>
                    {editPending ? 'Salvando…' : 'Salvar alterações'}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-base font-semibold">Obras nesta coleção</CardTitle>
                  <CardDescription>
                    {formatAllowedTypesSummary(activeCollection.allowedTypes)}
                  </CardDescription>
                </div>
                {activeCollection.status === 'active' ? (
                  memberItems.length > 0 ||
                  memberLoading ||
                  itemsTypeFilter !== 'all' ||
                  itemsStatusFilter !== 'all' ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        setPickerQuery('');
                        setShowAddPicker(true);
                      }}
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Adicionar itens</span>
                    </Button>
                  ) : null
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleRestoreCollection(activeCollection)}
                  >
                    <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                    <span>Restaurar para editar itens</span>
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <Dialog
                open={showAddPicker && activeCollection.status === 'active'}
                onOpenChange={(open) => {
                  setShowAddPicker(open);
                  if (!open) setPickerQuery('');
                }}
              >
                <DialogContent className="sm:max-w-lg">
                  <DialogHeader>
                    <DialogTitle>Adicionar itens</DialogTitle>
                    <DialogDescription>
                      Escolha obras da sua biblioteca para &ldquo;{activeCollection.name}
                      &rdquo;. Um item pode participar de várias coleções.
                    </DialogDescription>
                  </DialogHeader>

                  <div className="min-w-0 space-y-3">
                    <div className="relative min-w-0">
                      <Search
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                      />
                      <Input
                        id="collection-add-search"
                        aria-label="Buscar livros e mídias para adicionar"
                        placeholder="Buscar por título, autor ou criador…"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        className="pl-9"
                      />
                    </div>

                    {candidateLibraryItems.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        Nenhum item compatível encontrado na sua biblioteca.
                      </p>
                    ) : (
                      <div className="scrollbar-thin max-h-[50vh] min-w-0 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
                        {candidateLibraryItems.map((candidate) => {
                          const alreadyIn = candidate.collectionIds.includes(activeCollection.id);
                          const busy = membershipBusyId === candidate.id;
                          return (
                            <div
                              key={candidate.id}
                              className="flex min-w-0 items-center justify-between gap-2.5 overflow-hidden rounded-xl border border-border bg-card p-2.5 sm:gap-3"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                {candidate.type === 'book' ? (
                                  <BookCover
                                    title={candidate.title}
                                    author={candidate.subtitle ?? undefined}
                                    coverUrl={candidate.coverUrl}
                                    size="xs"
                                  />
                                ) : (
                                  <MediaCover
                                    type={candidate.type}
                                    title={candidate.title}
                                    creator={candidate.subtitle}
                                    coverUrl={candidate.coverUrl}
                                    size="xs"
                                  />
                                )}
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground sm:truncate">
                                    {candidate.title}
                                  </p>
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <Badge
                                      variant="muted"
                                      className="shrink-0 px-1.5 py-0 text-[10px]"
                                    >
                                      {MEDIA_TYPE_SINGULAR[candidate.type]}
                                    </Badge>
                                    {candidate.subtitle ? (
                                      <p className="truncate text-xs text-muted-foreground">
                                        {candidate.subtitle}
                                      </p>
                                    ) : null}
                                  </div>
                                </div>
                              </div>

                              {alreadyIn ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="shrink-0"
                                  disabled={membershipBusyId !== null}
                                  onClick={() =>
                                    void handleRemoveMember(candidate.id, candidate.title)
                                  }
                                >
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{busy ? 'Removendo…' : 'Na coleção'}</span>
                                </Button>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="shrink-0"
                                  disabled={membershipBusyId !== null}
                                  onClick={() =>
                                    void handleAddMember(candidate.id, candidate.title)
                                  }
                                >
                                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{busy ? 'Adicionando…' : 'Adicionar'}</span>
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <DialogFooter>
                    <Button type="button" variant="outline" onClick={() => setShowAddPicker(false)}>
                      Concluir
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                <ToggleGroup
                  type="single"
                  aria-label="Filtrar itens da coleção por tipo"
                  value={itemsTypeFilter}
                  onValueChange={(value) => {
                    if (value) setItemsTypeFilter(value as 'all' | MediaType);
                  }}
                  className="gap-1.5"
                >
                  {([{ value: 'all', label: 'Todos' }, ...MEDIA_TYPE_OPTIONS] as const).map(
                    (opt) => (
                      <ToggleGroupItem
                        key={opt.value}
                        value={opt.value}
                        className="min-h-9 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                      >
                        {opt.label}
                      </ToggleGroupItem>
                    ),
                  )}
                </ToggleGroup>

                <Select
                  value={itemsStatusFilter}
                  onValueChange={(value) => setItemsStatusFilter(value as 'all' | MediaStatus)}
                >
                  <SelectTrigger
                    id="collection-items-status-filter"
                    aria-label="Filtrar itens da coleção por status"
                    className="w-full sm:w-48"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os status</SelectItem>
                    <SelectItem value="planned">Planejado</SelectItem>
                    <SelectItem value="in_progress">Em andamento</SelectItem>
                    <SelectItem value="completed">Concluído</SelectItem>
                    <SelectItem value="paused">Pausado</SelectItem>
                    <SelectItem value="dropped">Abandonado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {memberError ? (
                <Alert tone="error">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <span>{memberError}</span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="w-full shrink-0 sm:w-auto"
                      onClick={() => void loadMembers(activeCollection.id, null, false)}
                    >
                      Tentar novamente
                    </Button>
                  </div>
                </Alert>
              ) : null}

              {memberLoading ? (
                <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
                  <p role="status" aria-live="polite" className="sr-only">
                    Carregando itens da coleção…
                  </p>
                  {Array.from({ length: 2 }, (_, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-3.5 rounded-xl border border-border/70 p-3.5"
                      aria-hidden="true"
                    >
                      <Skeleton className="h-16 w-11 shrink-0 rounded-md" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-2/3 rounded-md" />
                        <Skeleton className="h-3 w-1/3 rounded-md" />
                      </div>
                      <Skeleton className="h-8 w-16 shrink-0 rounded-lg" />
                    </div>
                  ))}
                </div>
              ) : memberItems.length === 0 ? (
                <EmptyState
                  icon={Layers}
                  title="Nenhum item nesta coleção"
                  description={
                    activeCollection.status === 'archived'
                      ? 'Esta coleção arquivada não possui itens visíveis com os filtros atuais.'
                      : 'Adicione livros, filmes ou séries da sua biblioteca para começar a montar esta estante.'
                  }
                  action={
                    activeCollection.status === 'active' ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setPickerQuery('');
                          setShowAddPicker(true);
                        }}
                      >
                        <Plus className="h-4 w-4" aria-hidden="true" />
                        <span>Adicionar itens</span>
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-4">
                  <div className="grid gap-3 md:grid-cols-2">
                    {memberItems.map((item) => {
                      const otherCollectionNames = item.collectionIds
                        .filter((cid) => cid !== activeCollection.id)
                        .map((cid) => collectionNamesById.get(cid))
                        .filter((name): name is string => Boolean(name));
                      const itemHref =
                        item.type === 'book'
                          ? `/books?book=${encodeURIComponent(item.id)}`
                          : `/media?item=${encodeURIComponent(item.id)}`;
                      return (
                        <div
                          key={item.id}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
                        >
                          <div className="flex min-w-0 items-start gap-3">
                            {item.type === 'book' ? (
                              <BookCover
                                title={item.title}
                                author={item.subtitle ?? undefined}
                                coverUrl={item.coverUrl}
                                size="sm"
                              />
                            ) : (
                              <MediaCover
                                type={item.type}
                                title={item.title}
                                creator={item.subtitle}
                                coverUrl={item.coverUrl}
                                size="sm"
                              />
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary">{MEDIA_TYPE_SINGULAR[item.type]}</Badge>
                                <Badge variant={BADGE_VARIANT_BY_TONE[getStatusTone(item.status)]}>
                                  {STATUS_LABELS[item.status]}
                                </Badge>
                                {item.rating ? (
                                  <Badge variant="muted" className="font-metric gap-1 tabular-nums">
                                    <Star className="h-3 w-3" aria-hidden="true" />
                                    <span>{item.rating}/5</span>
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="break-words text-sm font-semibold text-foreground">
                                {item.title}
                              </p>
                              {item.subtitle ? (
                                <p className="break-words text-xs text-muted-foreground">
                                  {item.subtitle}
                                </p>
                              ) : null}
                              {otherCollectionNames.length > 0 ? (
                                <p className="text-xs text-muted-foreground">
                                  Também em: {otherCollectionNames.join(', ')}
                                </p>
                              ) : null}
                            </div>
                          </div>

                          <div className="flex items-center justify-end gap-2 border-t border-border/60 pt-2.5">
                            <Button asChild variant="outline" size="sm">
                              <Link href={itemHref}>
                                <span>Abrir</span>
                                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="text-muted-foreground hover:text-destructive"
                              disabled={membershipBusyId !== null}
                              onClick={() => void handleRemoveMember(item.id, item.title)}
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{membershipBusyId === item.id ? 'Removendo…' : 'Remover'}</span>
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {memberNextCursor ? (
                    <div className="flex justify-center pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={memberLoadingMore}
                        onClick={() =>
                          void loadMembers(activeCollection.id, memberNextCursor, true)
                        }
                      >
                        {memberLoadingMore ? 'Carregando…' : 'Carregar mais itens'}
                      </Button>
                    </div>
                  ) : null}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        /* Visão de Galeria (Index) ocupando 100% da largura */
        <div className="space-y-5">
          {/* Toolbar horizontal única no desktop */}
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
                        onClick={() => {
                          setSelectedCollectionId(col.id);
                          setEditingId(null);
                          setShowAddPicker(false);
                          setActionsMenuOpen(false);
                          setShareOpenId(null);
                          setShareError(null);
                          setItemsTypeFilter('all');
                          setItemsStatusFilter('all');
                        }}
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
