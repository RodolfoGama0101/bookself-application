'use client';

import { extractApiErrorMessage, isPendingEntityId, type MediaType } from '@bookself/shared';
import { Check, Layers, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

export function ItemCollectionsPicker({
  itemId,
  itemTitle,
  itemType,
  collectionIds,
  triggerLabel,
  onFeedback,
}: {
  itemId: string;
  itemTitle: string;
  itemType: MediaType;
  collectionIds: readonly string[];
  triggerLabel?: string;
  onFeedback?: (feedback: { tone: 'success' | 'error'; message: string }) => void;
}) {
  const { collections, addItemToCollection, removeItemFromCollection } = useBookself();
  const [open, setOpen] = useState(false);
  const [pendingColId, setPendingColId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const isPendingItem = isPendingEntityId(itemId);
  const collectionMap = new Map(collections.map((c) => [c.id, c]));
  const assignedCollections = collectionIds
    .map((id) => collectionMap.get(id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const eligibleCollections = collections.filter(
    (col) =>
      col.status === 'active' &&
      (col.allowedTypes.length === 0 || col.allowedTypes.includes(itemType)),
  );

  async function handleToggle(
    collectionId: string,
    collectionName: string,
    currentlyMember: boolean,
  ) {
    if (pendingColId || isPendingItem) return;
    setPendingColId(collectionId);
    setLocalError(null);
    try {
      if (currentlyMember) {
        await removeItemFromCollection(collectionId, itemId);
        onFeedback?.({
          tone: 'success',
          message: `"${itemTitle}" removido da estante "${collectionName}".`,
        });
      } else {
        await addItemToCollection(collectionId, itemId);
        onFeedback?.({
          tone: 'success',
          message: `"${itemTitle}" adicionado à estante "${collectionName}".`,
        });
      }
    } catch (err) {
      const msg = extractApiErrorMessage(err, 'Não foi possível atualizar a estante.');
      setLocalError(msg);
      onFeedback?.({ tone: 'error', message: msg });
    } finally {
      setPendingColId(null);
    }
  }

  const buttonText =
    triggerLabel ?? (assignedCollections.length > 0 ? 'Estantes' : 'Adicionar à estante');

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {assignedCollections.map((col) => (
          <Badge key={col.id} variant="secondary" className="gap-1">
            <Layers className="h-3 w-3" aria-hidden="true" />
            <span>{col.name}</span>
          </Badge>
        ))}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isPendingItem}
          aria-expanded={open}
          aria-label={`Gerenciar coleções de ${itemTitle}`}
          onClick={() => {
            setLocalError(null);
            setOpen((prev) => !prev);
          }}
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{buttonText}</span>
        </Button>
      </div>

      {isPendingItem ? (
        <p className="text-xs text-muted-foreground">
          Aguardando sincronização para associar a estantes personalizadas.
        </p>
      ) : null}

      {open && !isPendingItem ? (
        <div className="rounded-xl border border-border bg-surface-subtle p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-foreground">
              Escolha em quais estantes incluir
            </p>
            <Link
              href="/collections"
              className="text-xs font-semibold text-primary hover:underline"
            >
              Gerenciar estantes
            </Link>
          </div>
          {eligibleCollections.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nenhuma estante ativa compatível. Crie uma na aba Estantes.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {eligibleCollections.map((col) => {
                const isMember = collectionIds.includes(col.id);
                const busy = pendingColId === col.id;
                return (
                  <Button
                    variant="ghost"
                    size="bare"
                    key={col.id}
                    type="button"
                    disabled={pendingColId !== null}
                    aria-pressed={isMember}
                    onClick={() => void handleToggle(col.id, col.name, isMember)}
                    className={cn(
                      'inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60',
                      isMember
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-secondary',
                    )}
                  >
                    {isMember ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                    <span>{busy ? 'Salvando…' : col.name}</span>
                  </Button>
                );
              })}
            </div>
          )}
          {localError ? <p className="text-xs text-destructive">{localError}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
