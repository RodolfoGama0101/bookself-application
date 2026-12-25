'use client';

import {
  RANKING_MAX_YEAR,
  RANKING_MEDIA_LABELS,
  RANKING_MIN_YEAR,
  RANKING_NOTE_MAX_LENGTH,
  type RankingMediaType,
  type RankingScope,
  suggestRankingYear,
} from '@bookself/shared';
import { Check, Plus, Search, Star } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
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
import { cn } from '@/lib/utils';

export interface RankableItemOption {
  id: string;
  title: string;
  creator: string | null;
  coverUrl: string | null;
  rating: number | null;
  finishedAt?: string | null;
}

export interface AddToRankingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mediaType: RankingMediaType;
  scope: RankingScope;
  year: number | null;
  nextPosition: number;
  eligibleItems: RankableItemOption[];
  existingIds: ReadonlySet<string>;
  submitting: boolean;
  error: string | null;
  onSubmit: (payload: {
    mediaItemId: string;
    position?: number;
    note?: string;
    sourceYear?: number | null;
  }) => Promise<boolean>;
}

export function AddToRankingDialog({
  open,
  onOpenChange,
  mediaType,
  scope,
  year,
  nextPosition,
  eligibleItems,
  existingIds,
  submitting,
  error,
  onSubmit,
}: AddToRankingDialogProps) {
  const labels = RANKING_MEDIA_LABELS[mediaType];
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [positionInput, setPositionInput] = useState<string>(String(nextPosition));
  const [sourceYearInput, setSourceYearInput] = useState<string>(String(new Date().getFullYear()));
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearch('');
    setSelectedId(null);
    setPositionInput(String(nextPosition));
    setSourceYearInput(String(new Date().getFullYear()));
    setNote('');
    setLocalError(null);
  }, [open, nextPosition]);

  const availableItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return eligibleItems.filter((item) => {
      if (existingIds.has(item.id)) return false;
      if (!query) return true;
      return (
        item.title.toLowerCase().includes(query) ||
        (item.creator ?? '').toLowerCase().includes(query)
      );
    });
  }, [eligibleItems, existingIds, search]);

  const selectedItem = useMemo(
    () => eligibleItems.find((item) => item.id === selectedId) ?? null,
    [eligibleItems, selectedId],
  );

  useEffect(() => {
    if (!selectedItem || scope !== 'all_time') return;
    setSourceYearInput(String(suggestRankingYear(selectedItem.finishedAt)));
  }, [selectedItem, scope]);

  async function handleConfirm() {
    if (!selectedId) {
      setLocalError(`Selecione um ${labels.singular} concluído.`);
      return;
    }
    const parsedPos = Number.parseInt(positionInput.trim(), 10);
    if (positionInput.trim() !== '' && (Number.isNaN(parsedPos) || parsedPos < 1)) {
      setLocalError('Informe uma posição válida (1 ou maior).');
      return;
    }
    let parsedSourceYear: number | null = null;
    if (scope === 'all_time' && sourceYearInput.trim() !== '') {
      const num = Number.parseInt(sourceYearInput.trim(), 10);
      if (Number.isNaN(num) || num < RANKING_MIN_YEAR || num > RANKING_MAX_YEAR) {
        setLocalError(`Informe um ano entre ${RANKING_MIN_YEAR} e ${RANKING_MAX_YEAR}.`);
        return;
      }
      parsedSourceYear = num;
    }
    setLocalError(null);
    const ok = await onSubmit({
      mediaItemId: selectedId,
      position: positionInput.trim() === '' ? undefined : parsedPos,
      note: note.trim() || undefined,
      sourceYear: scope === 'all_time' ? parsedSourceYear : null,
    });
    if (ok) {
      onOpenChange(false);
    }
  }

  const heading =
    scope === 'all_time'
      ? `Adicionar ao Ranking da Vida`
      : `Adicionar ao ranking de ${year ?? new Date().getFullYear()}`;
  const description =
    scope === 'all_time'
      ? `Escolha um ${labels.singular} concluído para entrar na sua lista de todos os tempos.`
      : `Apenas ${labels.plural} concluídos podem entrar no ranking anual.`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {error || localError ? <Alert tone="error">{localError ?? error}</Alert> : null}

          <div className="space-y-2">
            <Label htmlFor="ranking-picker-search">Buscar {labels.singular} concluído</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="ranking-picker-search"
                type="search"
                placeholder={`Filtrar por título ou ${mediaType === 'book' ? 'autor' : 'diretor'}...`}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9 text-base sm:text-sm"
              />
            </div>

            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-surface-subtle/40 p-2">
              {availableItems.length === 0 ? (
                <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                  {eligibleItems.length === 0
                    ? `Você ainda não tem ${labels.plural} marcados como concluídos.`
                    : search.trim()
                      ? `Nenhum ${labels.singular} encontrado para essa busca.`
                      : `Todos os seus ${labels.plural} concluídos já estão neste ranking.`}
                </p>
              ) : (
                availableItems.map((item) => {
                  const selected = selectedId === item.id;
                  return (
                    <Button
                      key={item.id}
                      type="button"
                      variant={selected ? 'secondary' : 'ghost'}
                      onClick={() => setSelectedId(item.id)}
                      className={cn(
                        'h-auto w-full justify-start gap-3 rounded-lg border px-2.5 py-2 text-left',
                        selected
                          ? 'border-foreground/30 bg-card text-foreground'
                          : 'border-transparent hover:bg-card/80',
                      )}
                    >
                      {mediaType === 'book' ? (
                        <BookCover
                          title={item.title}
                          author={item.creator ?? ''}
                          coverUrl={item.coverUrl}
                          size="xs"
                          className="shrink-0"
                        />
                      ) : (
                        <MediaCover
                          type="movie"
                          title={item.title}
                          creator={item.creator}
                          coverUrl={item.coverUrl}
                          size="xs"
                          className="shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{item.title}</p>
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          {item.creator ? <span className="truncate">{item.creator}</span> : null}
                          {item.rating !== null ? (
                            <span className="font-metric inline-flex shrink-0 items-center gap-0.5 text-foreground">
                              <Star aria-hidden="true" className="h-3 w-3 fill-current" />
                              {item.rating}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      {selected ? (
                        <Badge variant="success" className="shrink-0 px-1.5 py-0.5">
                          <Check aria-hidden="true" className="h-3 w-3" />
                        </Badge>
                      ) : null}
                    </Button>
                  );
                })
              )}
            </div>
          </div>

          <div
            className={cn(
              'grid gap-3',
              scope === 'all_time' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1',
            )}
          >
            <Field>
              <Label htmlFor="ranking-entry-position">Posição desejada</Label>
              <Input
                id="ranking-entry-position"
                type="number"
                min={1}
                inputMode="numeric"
                value={positionInput}
                onChange={(event) => setPositionInput(event.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>

            {scope === 'all_time' ? (
              <Field>
                <Label htmlFor="ranking-entry-source-year">Ano que marcou (opcional)</Label>
                <Input
                  id="ranking-entry-source-year"
                  type="number"
                  min={RANKING_MIN_YEAR}
                  max={RANKING_MAX_YEAR}
                  inputMode="numeric"
                  value={sourceYearInput}
                  onChange={(event) => setSourceYearInput(event.target.value)}
                  className="font-metric text-base sm:text-sm"
                />
              </Field>
            ) : null}
          </div>

          <Field>
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="ranking-entry-note">Por que marcou este período? (opcional)</Label>
              <span className="font-metric text-[11px] text-muted-foreground">
                {note.length}/{RANKING_NOTE_MAX_LENGTH}
              </span>
            </div>
            <Textarea
              id="ranking-entry-note"
              rows={2}
              maxLength={RANKING_NOTE_MAX_LENGTH}
              placeholder={
                scope === 'all_time'
                  ? 'Ex.: Obra que mudou minha forma de pensar.'
                  : 'Ex.: Me ajudou a atravessar uma fase importante deste ano.'
              }
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="resize-none text-base sm:text-sm"
            />
          </Field>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting || !selectedId}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            {submitting ? 'Salvando...' : 'Adicionar ao ranking'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
