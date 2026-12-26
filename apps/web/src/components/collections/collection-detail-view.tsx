'use client';

import {
  type CollectionComputedStats,
  formatCollectionTypeBreakdown,
  getStatusTone,
  MEDIA_STATUS_LABELS as STATUS_LABELS,
  type MediaStatus,
  type MediaType,
  type UpdateCollectionInput,
} from '@bookself/shared';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ArrowUpRight,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { BookCover } from '@/components/book-cover';
import { CollectionMosaic } from '@/components/collections/collection-mosaic';
import { MediaCover } from '@/components/media-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type {
  Collection,
  CollectionMemberItem,
  SharedCollectionShowcase,
} from '@/lib/bookself-provider';
import {
  BADGE_VARIANT_BY_TONE,
  formatAllowedTypesSummary,
  MEDIA_TYPE_OPTIONS,
  MEDIA_TYPE_SINGULAR,
} from './collection-constants';
import { type CollectionCandidateItem } from './collection-form-dialogs';

const EditCollectionDialog = dynamic(
  () => import('./collection-form-dialogs').then((mod) => mod.EditCollectionDialog),
  { ssr: false },
);

const AddCollectionItemsDialog = dynamic(
  () => import('./collection-form-dialogs').then((mod) => mod.AddCollectionItemsDialog),
  { ssr: false },
);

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

interface CollectionDetailViewProps {
  collections: Collection[];
  collection: Collection;
  stats: CollectionComputedStats;
  collectionNamesById: Map<string, string>;
  shareOpen: boolean;
  shareBusy: boolean;
  shareError: string | null;
  editing: boolean;
  actionsMenuOpen: boolean;
  showAddPicker: boolean;
  pickerQuery: string;
  candidateLibraryItems: CollectionCandidateItem[];
  itemsTypeFilter: 'all' | MediaType;
  itemsStatusFilter: 'all' | MediaStatus;
  memberItems: CollectionMemberItem[];
  memberNextCursor: string | null;
  memberLoading: boolean;
  memberLoadingMore: boolean;
  memberError: string | null;
  membershipBusyId: string | null;
  onBack: () => void;
  onSwitchCollection: (nextId: string) => void;
  onToggleShare: () => void;
  onStartEditing: () => void;
  onSetEditing: (open: boolean) => void;
  onUpdateCollection: (id: string, input: UpdateCollectionInput) => Promise<Collection | null>;
  onCollectionSaved: (updated: Collection | null) => void;
  onSetActionsMenuOpen: (open: boolean) => void;
  onRestore: () => void;
  onRequestArchive: (trigger: HTMLElement) => void;
  onRequestDelete: (trigger: HTMLElement) => void;
  onPublishShare: () => Promise<SharedCollectionShowcase | null>;
  onRevokeShare: () => Promise<void>;
  onNotify: (tone: 'success' | 'warning' | 'error', message: string) => void;
  onOpenAddPicker: () => void;
  onSetShowAddPicker: (open: boolean) => void;
  onPickerQueryChange: (query: string) => void;
  onAddMember: (itemId: string, title: string) => void;
  onRemoveMember: (itemId: string, title: string) => void;
  onItemsTypeFilterChange: (value: 'all' | MediaType) => void;
  onItemsStatusFilterChange: (value: 'all' | MediaStatus) => void;
  onRetryMembers: () => void;
  onLoadMoreMembers: () => void;
}

export function CollectionDetailView({
  collections,
  collection,
  stats,
  collectionNamesById,
  shareOpen,
  shareBusy,
  shareError,
  editing,
  actionsMenuOpen,
  showAddPicker,
  pickerQuery,
  candidateLibraryItems,
  itemsTypeFilter,
  itemsStatusFilter,
  memberItems,
  memberNextCursor,
  memberLoading,
  memberLoadingMore,
  memberError,
  membershipBusyId,
  onBack,
  onSwitchCollection,
  onToggleShare,
  onStartEditing,
  onSetEditing,
  onUpdateCollection,
  onCollectionSaved,
  onSetActionsMenuOpen,
  onRestore,
  onRequestArchive,
  onRequestDelete,
  onPublishShare,
  onRevokeShare,
  onNotify,
  onOpenAddPicker,
  onSetShowAddPicker,
  onPickerQueryChange,
  onAddMember,
  onRemoveMember,
  onItemsTypeFilterChange,
  onItemsStatusFilterChange,
  onRetryMembers,
  onLoadMoreMembers,
}: CollectionDetailViewProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="-ml-2 text-muted-foreground hover:text-foreground"
          onClick={onBack}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Todas as coleções</span>
        </Button>

        {collections.length > 1 ? (
          <Select value={collection.id} onValueChange={onSwitchCollection}>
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

      <Card>
        <CardContent className="space-y-5 p-5 sm:p-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-4 sm:gap-5">
              <CollectionMosaic
                items={stats.mosaicItems}
                name={collection.name}
                totalCount={stats.totalItems}
                size="lg"
                className="h-20 w-20 sm:h-24 sm:w-24"
              />
              <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-xl font-semibold leading-tight tracking-tight text-foreground sm:text-2xl">
                    {collection.name}
                  </h2>
                  {collection.shareId ? <Badge variant="success">Vitrine ativa</Badge> : null}
                  {collection.status === 'archived' ? (
                    <Badge variant="warning">Arquivada</Badge>
                  ) : null}
                </div>
                <p className="break-words text-sm leading-relaxed text-muted-foreground">
                  {collection.description || formatAllowedTypesSummary(collection.allowedTypes)}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={shareOpen ? 'default' : collection.shareId ? 'secondary' : 'outline'}
                onClick={onToggleShare}
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {shareOpen ? 'Ocultar vitrine' : collection.shareId ? 'Vitrine' : 'Compartilhar'}
                </span>
              </Button>

              <Button type="button" size="sm" variant="outline" onClick={onStartEditing}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Editar</span>
              </Button>

              <Popover open={actionsMenuOpen} onOpenChange={onSetActionsMenuOpen}>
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
                    {collection.status === 'archived' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="w-full justify-start text-foreground"
                        onClick={() => {
                          onSetActionsMenuOpen(false);
                          onRestore();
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
                          onSetActionsMenuOpen(false);
                          onRequestArchive(e.currentTarget);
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
                        onSetActionsMenuOpen(false);
                        onRequestDelete(e.currentTarget);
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

          <div className="grid grid-cols-1 divide-y divide-border/80 rounded-xl border border-border/80 bg-surface-subtle/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:flex-col sm:items-start sm:justify-center sm:gap-1">
              <p className="text-xs font-medium text-muted-foreground">Acervo</p>
              <div className="flex items-baseline gap-2">
                <p className="font-metric text-xl font-semibold leading-none text-foreground tabular-nums">
                  {stats.totalItems}
                </p>
                <p className="text-xs text-muted-foreground">
                  {formatCollectionTypeBreakdown(stats.typeCounts)
                    .map((entry) => entry.label)
                    .join(' · ') || 'Nenhum item'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-muted-foreground">Conclusão</p>
                <span className="font-metric text-sm font-semibold text-foreground tabular-nums">
                  {stats.completionPercent}%
                </span>
              </div>
              <Progress
                value={stats.completionPercent}
                tone="success"
                size="sm"
                label={`Progresso de conclusão da coleção ${collection.name}`}
                valueText={`${stats.completionPercent}%`}
              />
              <p className="text-xs text-muted-foreground tabular-nums">
                {stats.totalItems === 0
                  ? 'Sem progresso ainda'
                  : `${stats.completedCount} de ${stats.knownItemsCount || stats.totalItems} ${stats.knownItemsCount === 1 ? 'obra concluída' : 'obras concluídas'}`}
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3 sm:flex-col sm:items-start sm:justify-center sm:gap-1">
              <p className="text-xs font-medium text-muted-foreground">Nota média</p>
              <div className="flex items-baseline gap-2">
                <p className="font-metric flex items-center gap-1.5 text-xl font-semibold leading-none text-foreground tabular-nums">
                  <Star className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                  <span>{stats.averageRating !== null ? stats.averageRating.toFixed(1) : '—'}</span>
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {stats.ratedCount > 0
                    ? `${stats.ratedCount} ${stats.ratedCount === 1 ? 'avaliado' : 'avaliados'}`
                    : 'Sem avaliações'}
                </p>
              </div>
            </div>
          </div>

          {shareOpen ? (
            <CollectionSharePanel
              collection={collection}
              stats={stats}
              busy={shareBusy}
              error={shareError}
              onPublish={onPublishShare}
              onRevoke={onRevokeShare}
              onNotify={onNotify}
            />
          ) : null}
        </CardContent>
      </Card>

      {editing ? (
        <EditCollectionDialog
          collection={collection}
          open={editing}
          onOpenChange={onSetEditing}
          onSave={onUpdateCollection}
          onSaved={onCollectionSaved}
        />
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-semibold">Obras nesta coleção</CardTitle>
              <CardDescription>
                {formatAllowedTypesSummary(collection.allowedTypes)}
              </CardDescription>
            </div>
            {collection.status === 'active' ? (
              memberItems.length > 0 ||
              memberLoading ||
              itemsTypeFilter !== 'all' ||
              itemsStatusFilter !== 'all' ? (
                <Button type="button" size="sm" onClick={onOpenAddPicker}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Adicionar itens</span>
                </Button>
              ) : null
            ) : (
              <Button type="button" size="sm" variant="secondary" onClick={onRestore}>
                <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                <span>Restaurar para editar itens</span>
              </Button>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {showAddPicker ? (
            <AddCollectionItemsDialog
              open={showAddPicker}
              onOpenChange={onSetShowAddPicker}
              collection={collection}
              candidates={candidateLibraryItems}
              query={pickerQuery}
              onQueryChange={onPickerQueryChange}
              membershipBusyId={membershipBusyId}
              onAdd={onAddMember}
              onRemove={onRemoveMember}
            />
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <ToggleGroup
              type="single"
              aria-label="Filtrar itens da coleção por tipo"
              value={itemsTypeFilter}
              onValueChange={(value) => {
                if (value) onItemsTypeFilterChange(value as 'all' | MediaType);
              }}
              className="gap-1.5"
            >
              {([{ value: 'all', label: 'Todos' }, ...MEDIA_TYPE_OPTIONS] as const).map((opt) => (
                <ToggleGroupItem
                  key={opt.value}
                  value={opt.value}
                  className="min-h-9 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-muted-foreground hover:text-foreground data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:ring-0"
                >
                  {opt.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <Select
              value={itemsStatusFilter}
              onValueChange={(value) => onItemsStatusFilterChange(value as 'all' | MediaStatus)}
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
                  onClick={onRetryMembers}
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
                collection.status === 'archived'
                  ? 'Esta coleção arquivada não possui itens visíveis com os filtros atuais.'
                  : 'Adicione livros, filmes ou séries da sua biblioteca para começar a montar esta estante.'
              }
              action={
                collection.status === 'active' ? (
                  <Button type="button" size="sm" onClick={onOpenAddPicker}>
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
                    .filter((cid) => cid !== collection.id)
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
                          onClick={() => onRemoveMember(item.id, item.title)}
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
                    onClick={onLoadMoreMembers}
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
  );
}
