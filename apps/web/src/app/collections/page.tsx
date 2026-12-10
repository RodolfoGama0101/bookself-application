'use client';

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
import {
  Archive,
  ArchiveRestore,
  ArrowUpRight,
  Check,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import { Field } from '@/components/ui/field';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  type Collection,
  type CollectionMemberItem,
  type CollectionStatus,
  useBookself,
} from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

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

const BADGE_VARIANT_BY_TONE: Record<ReturnType<typeof getStatusTone>, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

function formatAllowedTypesSummary(allowedTypes: readonly MediaType[]): string {
  if (allowedTypes.length === 0) return 'Estante mista (todas as mídias)';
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
    books,
    mediaItems,
  } = useBookself();

  useEffect(() => {
    void ensureCollectionsLoaded();
    void ensureBooksLoaded();
    void ensureMediaLoaded();
  }, [ensureBooksLoaded, ensureCollectionsLoaded, ensureMediaLoaded]);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const [statusTab, setStatusTab] = useState<CollectionStatus>('active');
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

  const [itemsTypeFilter, setItemsTypeFilter] = useState<'all' | MediaType>('all');
  const [itemsStatusFilter, setItemsStatusFilter] = useState<'all' | MediaStatus>('all');
  const [memberItems, setMemberItems] = useState<CollectionMemberItem[]>([]);
  const [memberNextCursor, setMemberNextCursor] = useState<string | null>(null);
  const [memberLoading, setMemberLoading] = useState(false);
  const [memberLoadingMore, setMemberLoadingMore] = useState(false);
  const [memberError, setMemberError] = useState<string | null>(null);

  const [showAddPicker, setShowAddPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [membershipBusyId, setMembershipBusyId] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const archiveConfirm = useConfirmDialog<Collection>();
  const deleteConfirm = useConfirmDialog<Collection>();

  const filteredCollections = useMemo(
    () => collections.filter((col) => (col.status ?? 'active') === statusTab),
    [collections, statusTab],
  );

  const activeCollection = useMemo(() => {
    if (selectedCollectionId) {
      const exact = filteredCollections.find((c) => c.id === selectedCollectionId);
      if (exact) return exact;
    }
    return filteredCollections[0] ?? null;
  }, [filteredCollections, selectedCollectionId]);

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
          ...(itemsStatusFilter !== 'all' ? { status: itemsStatusFilter } : {}),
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
      if (created) {
        setSelectedCollectionId(created.id);
      }
      setFeedback({
        tone: 'success',
        message: `Estante "${parsed.data.name}" criada com sucesso.`,
      });
    } catch (err) {
      setCreateError(extractApiErrorMessage(err, 'Não foi possível criar a estante.'));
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
          message: `Estante "${updated.name}" atualizada.`,
        });
      }
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Não foi possível atualizar a estante.'));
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
        message: `Estante "${col.name}" restaurada para Ativas.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível restaurar a estante.'),
      });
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
        message: `"${itemTitle}" adicionado à estante "${activeCollection.name}".`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível adicionar o item à estante.'),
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
        message: `"${itemTitle}" removido desta estante e mantido na sua biblioteca.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Não foi possível remover o item da estante.'),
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
      subtitle: item.details.creator ?? item.details.album ?? null,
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

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Estantes personalizadas"
        description="Reúna livros, filmes, séries e músicas favoritos em listas mistas sincronizadas."
        badge={
          <Badge variant="secondary" className="tabular-nums">
            {collections.length} {collections.length === 1 ? 'estante' : 'estantes'}
          </Badge>
        }
        actions={
          <Button
            type="button"
            size="sm"
            variant={showCreateForm ? 'outline' : 'default'}
            onClick={() => {
              setCreateError(null);
              setShowCreateForm((prev) => !prev);
            }}
          >
            {showCreateForm ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{showCreateForm ? 'Fechar formulário' : 'Nova estante'}</span>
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

      {collectionsError ? (
        <Alert tone="error" className="flex flex-wrap items-center justify-between gap-2">
          <span>{collectionsError}</span>
          <Button type="button" size="sm" variant="outline" onClick={retryCollections}>
            Tentar novamente
          </Button>
        </Alert>
      ) : null}

      {showCreateForm ? (
        <Card>
          <CardHeader>
            <CardTitle>Nova estante personalizada</CardTitle>
            <CardDescription>
              Deixe todos os tipos desmarcados para criar uma estante mista ou restrinja aos tipos
              desejados.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <Label htmlFor="create-collection-name">Nome da estante</Label>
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
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">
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
                          'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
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

              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={createPending}>
                  {createPending ? 'Criando…' : 'Criar estante'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setShowCreateForm(false)}
                  disabled={createPending}
                >
                  Cancelar
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-xl border border-border bg-card p-1">
          {(
            [
              { value: 'active', label: 'Ativas' },
              { value: 'archived', label: 'Arquivadas' },
            ] as const
          ).map((tab) => {
            const count = collections.filter((c) => (c.status ?? 'active') === tab.value).length;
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
                  'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label} ({count})
              </Button>
            );
          })}
        </div>

        {collectionsHasMore ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={collectionsLoadingMore}
            onClick={() => void loadMoreCollections()}
          >
            {collectionsLoadingMore ? 'Carregando…' : 'Carregar mais estantes'}
          </Button>
        ) : null}
      </div>

      {collectionsLoading && collections.length === 0 ? (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <Skeleton className="h-56 w-full rounded-2xl" />
          <Skeleton className="h-72 w-full rounded-2xl" />
        </div>
      ) : filteredCollections.length === 0 ? (
        <EmptyState
          icon={Layers}
          title={
            statusTab === 'active' ? 'Nenhuma estante ativa ainda' : 'Nenhuma estante arquivada'
          }
          description={
            statusTab === 'active'
              ? 'Crie uma estante personalizada para agrupar livros, filmes, séries e músicas em um só lugar.'
              : 'Estantes arquivadas aparecem aqui para consulta ou restauração.'
          }
          action={
            statusTab === 'active' ? (
              <Button type="button" size="sm" onClick={() => setShowCreateForm(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Criar primeira estante</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[340px_1fr] lg:items-start">
          <div className="space-y-3" aria-label="Lista de estantes">
            {filteredCollections.map((col) => {
              const selected = col.id === activeCollection?.id;
              return (
                <Card
                  key={col.id}
                  className={cn(
                    'transition-colors',
                    selected ? 'border-primary ring-2 ring-primary/20' : '',
                  )}
                >
                  <CardContent className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <Button
                        variant="ghost"
                        size="bare"
                        type="button"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => {
                          setSelectedCollectionId(col.id);
                          setEditingId(null);
                          setShowAddPicker(false);
                        }}
                        className="block min-w-0 flex-1 px-2 py-1.5 text-left"
                      >
                        <p className="font-serif text-base font-bold text-foreground break-words">
                          {col.name}
                        </p>
                        {col.description ? (
                          <p className="mt-0.5 text-xs text-muted-foreground line-clamp-2">
                            {col.description}
                          </p>
                        ) : null}
                      </Button>
                      <Badge
                        variant={selected ? 'default' : 'secondary'}
                        className="tabular-nums shrink-0"
                      >
                        {col.itemCount} {col.itemCount === 1 ? 'item' : 'itens'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{formatAllowedTypesSummary(col.allowedTypes)}</span>
                      {col.status === 'archived' ? (
                        <Badge variant="warning">Arquivada</Badge>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSelectedCollectionId(col.id);
                          startEditing(col);
                        }}
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Editar</span>
                      </Button>
                      {col.status === 'archived' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleRestoreCollection(col)}
                        >
                          <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Restaurar</span>
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={(e) => archiveConfirm.open(col, e.currentTarget)}
                        >
                          <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Arquivar</span>
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={(e) => deleteConfirm.open(col, e.currentTarget)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Excluir</span>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {activeCollection ? (
            <div className="space-y-4">
              {editingId === activeCollection.id ? (
                <Card>
                  <CardHeader>
                    <CardTitle>Editar estante</CardTitle>
                    <CardDescription>
                      Atualize nome, descrição ou tipos aceitos. Itens já associados permanecem na
                      estante.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-4">
                      <Field>
                        <Label htmlFor="edit-collection-name">Nome da estante</Label>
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
                        <p className="text-xs font-semibold text-foreground">
                          Tipos aceitos (vazio = estante mista)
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
                                  setEditAllowedTypes((prev) =>
                                    toggleTypeInList(prev, option.value),
                                  )
                                }
                                className={cn(
                                  'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors',
                                  selected
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-card text-foreground hover:bg-secondary',
                                )}
                              >
                                {selected ? (
                                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : null}
                                <span>{option.label}</span>
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                      {editError ? <Alert tone="error">{editError}</Alert> : null}
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" disabled={editPending}>
                          {editPending ? 'Salvando…' : 'Salvar alterações'}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={editPending}
                          onClick={() => setEditingId(null)}
                        >
                          Cancelar
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              ) : null}

              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <CardTitle className="font-serif text-xl">
                          {activeCollection.name}
                        </CardTitle>
                        <Badge variant="secondary" className="tabular-nums">
                          {activeCollection.itemCount}{' '}
                          {activeCollection.itemCount === 1 ? 'item' : 'itens'}
                        </Badge>
                        {activeCollection.status === 'archived' ? (
                          <Badge variant="warning">Arquivada</Badge>
                        ) : null}
                      </div>
                      <CardDescription>
                        {activeCollection.description ||
                          formatAllowedTypesSummary(activeCollection.allowedTypes)}
                      </CardDescription>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {activeCollection.status === 'active' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={showAddPicker ? 'outline' : 'default'}
                          onClick={() => setShowAddPicker((prev) => !prev)}
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                          <span>{showAddPicker ? 'Fechar seleção' : 'Adicionar itens'}</span>
                        </Button>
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
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  {showAddPicker && activeCollection.status === 'active' ? (
                    <div className="rounded-xl border border-border bg-surface-subtle p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-foreground">
                          Adicionar livros ou mídias da sua biblioteca
                        </p>
                        <span className="text-xs text-muted-foreground">
                          Um item pode participar de várias estantes ao mesmo tempo.
                        </span>
                      </div>

                      <div className="relative">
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
                        <p className="text-xs text-muted-foreground">
                          Nenhum item compatível encontrado na sua biblioteca.
                        </p>
                      ) : (
                        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                          {candidateLibraryItems.map((candidate) => {
                            const alreadyIn = candidate.collectionIds.includes(activeCollection.id);
                            const busy = membershipBusyId === candidate.id;
                            return (
                              <div
                                key={candidate.id}
                                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card p-2.5"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <Badge variant="muted">
                                      {MEDIA_TYPE_SINGULAR[candidate.type]}
                                    </Badge>
                                    <span className="truncate text-sm font-semibold text-foreground">
                                      {candidate.title}
                                    </span>
                                  </div>
                                  {candidate.subtitle ? (
                                    <p className="truncate text-xs text-muted-foreground mt-0.5">
                                      {candidate.subtitle}
                                    </p>
                                  ) : null}
                                </div>

                                {alreadyIn ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={membershipBusyId !== null}
                                    onClick={() =>
                                      void handleRemoveMember(candidate.id, candidate.title)
                                    }
                                  >
                                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{busy ? 'Removendo…' : 'Na estante'}</span>
                                  </Button>
                                ) : (
                                  <Button
                                    type="button"
                                    size="sm"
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
                  ) : null}

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {([{ value: 'all', label: 'Todos' }, ...MEDIA_TYPE_OPTIONS] as const).map(
                        (opt) => {
                          const selected = itemsTypeFilter === opt.value;
                          return (
                            <Button
                              variant="ghost"
                              size="bare"
                              key={opt.value}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => setItemsTypeFilter(opt.value)}
                              className={cn(
                                'rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors',
                                selected
                                  ? 'border-primary bg-primary text-primary-foreground'
                                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {opt.label}
                            </Button>
                          );
                        },
                      )}
                    </div>

                    <NativeSelect
                      aria-label="Filtrar itens da estante por status"
                      value={itemsStatusFilter}
                      onChange={(e) => setItemsStatusFilter(e.target.value as 'all' | MediaStatus)}
                      className="w-44"
                    >
                      <NativeSelectOption value="all">Todos os status</NativeSelectOption>
                      <NativeSelectOption value="planned">Planejado</NativeSelectOption>
                      <NativeSelectOption value="in_progress">Em andamento</NativeSelectOption>
                      <NativeSelectOption value="completed">Concluído</NativeSelectOption>
                      <NativeSelectOption value="paused">Pausado</NativeSelectOption>
                      <NativeSelectOption value="dropped">Abandonado</NativeSelectOption>
                    </NativeSelect>
                  </div>

                  {memberError ? (
                    <Alert tone="error" className="flex items-center justify-between gap-2">
                      <span>{memberError}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void loadMembers(activeCollection.id, null, false)}
                      >
                        Tentar novamente
                      </Button>
                    </Alert>
                  ) : null}

                  {memberLoading ? (
                    <div className="space-y-3">
                      <Skeleton className="h-24 w-full rounded-xl" />
                      <Skeleton className="h-24 w-full rounded-xl" />
                    </div>
                  ) : memberItems.length === 0 ? (
                    <EmptyState
                      icon={Layers}
                      title="Nenhum item nesta estante"
                      description={
                        activeCollection.status === 'archived'
                          ? 'Esta estante arquivada não possui itens visíveis com os filtros atuais.'
                          : 'Use "Adicionar itens" acima ou organize diretamente pelas telas de Livros e Mídias.'
                      }
                    />
                  ) : (
                    <div className="space-y-3">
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
                            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-card p-3.5"
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-3">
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
                                  <Badge variant="secondary">
                                    {MEDIA_TYPE_SINGULAR[item.type]}
                                  </Badge>
                                  <Badge
                                    variant={BADGE_VARIANT_BY_TONE[getStatusTone(item.status)]}
                                  >
                                    {STATUS_LABELS[item.status]}
                                  </Badge>
                                </div>
                                <p className="font-serif text-base font-bold text-foreground break-words">
                                  {item.title}
                                </p>
                                {item.subtitle ? (
                                  <p className="text-xs text-muted-foreground break-words">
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

                            <div className="flex flex-wrap items-center gap-2">
                              <Button asChild variant="outline" size="sm">
                                <Link href={itemHref}>
                                  <span>Abrir</span>
                                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </Link>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={membershipBusyId !== null}
                                onClick={() => void handleRemoveMember(item.id, item.title)}
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {membershipBusyId === item.id
                                    ? 'Removendo…'
                                    : 'Remover da estante'}
                                </span>
                              </Button>
                            </div>
                          </div>
                        );
                      })}

                      {memberNextCursor ? (
                        <div className="flex justify-center pt-2">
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
          ) : null}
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
              message: `Estante "${target.name}" arquivada. Seus itens continuam preservados.`,
            });
          }, 'Não foi possível arquivar a estante.');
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
            setFeedback({
              tone: 'success',
              message: `Estante "${target.name}" excluída. Todos os itens foram mantidos na biblioteca.`,
            });
          }, 'Não foi possível excluir a estante.');
        }}
      />
    </div>
  );
}
