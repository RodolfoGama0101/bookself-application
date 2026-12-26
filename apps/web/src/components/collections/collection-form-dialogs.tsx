'use client';

import {
  createCollectionSchema,
  extractApiErrorMessage,
  type MediaType,
  type UpdateCollectionInput,
  updateCollectionSchema,
} from '@bookself/shared';
import { Check, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import type { Collection } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';
import { MEDIA_TYPE_OPTIONS, MEDIA_TYPE_SINGULAR, toggleTypeInList } from './collection-constants';

interface CreateCollectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (input: {
    name: string;
    description: string;
    allowedTypes: MediaType[];
  }) => Promise<Collection | null>;
  onCreated: (created: Collection | null, name: string) => void;
}

export function CreateCollectionDialog({
  open,
  onOpenChange,
  onCreate,
  onCreated,
}: CreateCollectionDialogProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [allowedTypes, setAllowedTypes] = useState<MediaType[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const parsed = createCollectionSchema.safeParse({
      name,
      description,
      allowedTypes,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setPending(true);
    try {
      const created = await onCreate(parsed.data);
      setName('');
      setDescription('');
      setAllowedTypes([]);
      onOpenChange(false);
      onCreated(created, parsed.data.name);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível criar a coleção.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) {
          onOpenChange(nextOpen);
          if (!nextOpen) setError(null);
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
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <Field>
            <Label htmlFor="create-collection-name">Nome da coleção</Label>
            <Input
              id="create-collection-name"
              placeholder="Ex: Favoritos 2026"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
            />
          </Field>
          <Field>
            <Label htmlFor="create-collection-desc">Descrição (opcional)</Label>
            <Input
              id="create-collection-desc"
              placeholder="Ex: Obras e filmes para reler e rever"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
            />
          </Field>

          <div className="space-y-2">
            <p className="text-xs font-medium text-foreground">
              Tipos aceitos (opcional — vazio aceita qualquer mídia)
            </p>
            <div className="flex flex-wrap gap-2">
              {MEDIA_TYPE_OPTIONS.map((option) => {
                const selected = allowedTypes.includes(option.value);
                return (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setAllowedTypes((prev) => toggleTypeInList(prev, option.value))}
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

          {error ? <Alert tone="error">{error}</Alert> : null}

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Criando…' : 'Criar coleção'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface EditCollectionDialogProps {
  collection: Collection | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (id: string, input: UpdateCollectionInput) => Promise<Collection | null>;
  onSaved: (updated: Collection | null) => void;
}

export function EditCollectionDialog({
  collection,
  open,
  onOpenChange,
  onSave,
  onSaved,
}: EditCollectionDialogProps) {
  const [name, setName] = useState(collection?.name ?? '');
  const [description, setDescription] = useState(collection?.description ?? '');
  const [allowedTypes, setAllowedTypes] = useState<MediaType[]>(
    collection ? [...collection.allowedTypes] : [],
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && collection) {
      setName(collection.name);
      setDescription(collection.description);
      setAllowedTypes([...collection.allowedTypes]);
      setError(null);
    }
  }, [collection, open]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!collection) return;
    setError(null);

    const parsed = updateCollectionSchema.safeParse({
      name,
      description,
      allowedTypes,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Dados inválidos.');
      return;
    }

    setPending(true);
    try {
      const updated = await onSave(collection.id, parsed.data);
      onOpenChange(false);
      onSaved(updated);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Não foi possível atualizar a coleção.'));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !pending) {
          onOpenChange(false);
          setError(null);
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
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <Field>
            <Label htmlFor="edit-collection-name">Nome da coleção</Label>
            <Input
              id="edit-collection-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
            />
          </Field>
          <Field>
            <Label htmlFor="edit-collection-desc">Descrição</Label>
            <Textarea
              id="edit-collection-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={300}
            />
          </Field>
          <div className="space-y-2">
            <p className="text-xs font-medium text-foreground">
              Tipos aceitos (vazio = coleção mista)
            </p>
            <div className="flex flex-wrap gap-2">
              {MEDIA_TYPE_OPTIONS.map((option) => {
                const selected = allowedTypes.includes(option.value);
                return (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setAllowedTypes((prev) => toggleTypeInList(prev, option.value))}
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
          {error ? <Alert tone="error">{error}</Alert> : null}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? 'Salvando…' : 'Salvar alterações'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface CollectionCandidateItem {
  id: string;
  type: MediaType;
  title: string;
  subtitle: string | null;
  coverUrl: string | null;
  collectionIds: string[];
}

interface AddCollectionItemsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  collection: Collection;
  candidates: CollectionCandidateItem[];
  query: string;
  onQueryChange: (query: string) => void;
  membershipBusyId: string | null;
  onAdd: (itemId: string, title: string) => void;
  onRemove: (itemId: string, title: string) => void;
}

export function AddCollectionItemsDialog({
  open,
  onOpenChange,
  collection,
  candidates,
  query,
  onQueryChange,
  membershipBusyId,
  onAdd,
  onRemove,
}: AddCollectionItemsDialogProps) {
  return (
    <Dialog
      open={open && collection.status === 'active'}
      onOpenChange={(nextOpen) => {
        onOpenChange(nextOpen);
        if (!nextOpen) onQueryChange('');
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Adicionar itens</DialogTitle>
          <DialogDescription>
            Escolha obras da sua biblioteca para &ldquo;{collection.name}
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
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              className="pl-9"
            />
          </div>

          {candidates.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted-foreground">
              Nenhum item compatível encontrado na sua biblioteca.
            </p>
          ) : (
            <div className="scrollbar-thin max-h-[50vh] min-w-0 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
              {candidates.map((candidate) => {
                const alreadyIn = candidate.collectionIds.includes(collection.id);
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
                          <Badge variant="muted" className="shrink-0 px-1.5 py-0 text-[10px]">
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
                        onClick={() => onRemove(candidate.id, candidate.title)}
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
                        onClick={() => onAdd(candidate.id, candidate.title)}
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
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Concluir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
