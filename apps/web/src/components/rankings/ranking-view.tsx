'use client';

import type { components } from '@bookself/api-client';
import {
  buildRankingId,
  buildRankingYearOptions,
  extractApiErrorMessage,
  isAbortError,
  moveItemInArray,
  RANKING_MAX_YEAR,
  RANKING_MEDIA_LABELS,
  RANKING_MIN_YEAR,
  RANKING_NOTE_MAX_LENGTH,
  RANKING_PODIUM_SIZE,
  RANKING_TOP_TIER_SIZE,
  type RankingMediaType,
  type RankingScope,
} from '@bookself/shared';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  Crown,
  GripVertical,
  MessageSquareText,
  Plus,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { MediaCover } from '@/components/media-cover';
import {
  AddToRankingDialog,
  type RankableItemOption,
} from '@/components/rankings/add-to-ranking-dialog';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

type Ranking = components['schemas']['Ranking'];
type RankingEntry = components['schemas']['RankingEntry'];
type RankingSummary = components['schemas']['RankingSummary'];

const CUSTOM_YEAR_VALUE = '__custom_year__';

export interface RankingViewProps {
  mediaType: RankingMediaType;
  eligibleItems: RankableItemOption[];
  onRankingsChanged?: () => void;
  onOpenItem?: (mediaItemId: string) => void;
}

export function RankingView({
  mediaType,
  eligibleItems,
  onRankingsChanged,
  onOpenItem,
}: RankingViewProps) {
  const { getToken } = useAuth();
  const labels = RANKING_MEDIA_LABELS[mediaType];
  const currentYear = new Date().getFullYear();

  const [scope, setScope] = useState<RankingScope>('year');
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [summaries, setSummaries] = useState<RankingSummary[]>([]);
  const [activeRanking, setActiveRanking] = useState<Ranking | null>(null);
  const [allTimePositions, setAllTimePositions] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mutating, setMutating] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
  } | null>(null);

  const [showAddDialog, setShowAddDialog] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [fetchedEligible, setFetchedEligible] = useState<RankableItemOption[] | null>(null);
  const [showCustomYearDialog, setShowCustomYearDialog] = useState(false);
  const [customYearInput, setCustomYearInput] = useState(String(currentYear - 1));
  const [customYearError, setCustomYearError] = useState<string | null>(null);
  const [extraYears, setExtraYears] = useState<number[]>([]);

  const [editingEntry, setEditingEntry] = useState<RankingEntry | null>(null);
  const [editNote, setEditNote] = useState('');
  const [editPosition, setEditPosition] = useState('1');
  const [editError, setEditError] = useState<string | null>(null);
  const [removingEntry, setRemovingEntry] = useState<RankingEntry | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const rankingId = useMemo(
    () => buildRankingId(mediaType, scope, scope === 'year' ? selectedYear : null),
    [mediaType, scope, selectedYear],
  );
  const allTimeId = useMemo(() => buildRankingId(mediaType, 'all_time'), [mediaType]);

  const yearOptions = useMemo(() => {
    const fromApi = summaries
      .filter((item) => item.scope === 'year' && item.year !== null)
      .map((item) => item.year as number);
    return buildRankingYearOptions([...fromApi, ...extraYears, selectedYear], currentYear);
  }, [summaries, extraYears, selectedYear, currentYear]);

  const loadSeqRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);

  const loadData = useCallback(
    async (externalSignal?: AbortSignal) => {
      loadAbortRef.current?.abort();
      const controller = new AbortController();
      loadAbortRef.current = controller;
      const onExternalAbort = () => controller.abort();
      externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const api = createWebApiClient(getToken);
        const [listRes, rankingRes, allTimeRes] = await Promise.all([
          api.GET('/v1/rankings', { params: { query: { mediaType } }, signal: controller.signal }),
          api.GET('/v1/rankings/{rankingId}', {
            params: { path: { rankingId } },
            signal: controller.signal,
          }),
          rankingId === allTimeId
            ? Promise.resolve(null)
            : api.GET('/v1/rankings/{rankingId}', {
                params: { path: { rankingId: allTimeId } },
                signal: controller.signal,
              }),
        ]);
        if (controller.signal.aborted || seq !== loadSeqRef.current) return;

        if (listRes.error || !listRes.data) {
          throw new Error(
            extractApiErrorMessage(listRes.error, 'Não foi possível listar rankings.'),
          );
        }
        if (rankingRes.error || !rankingRes.data) {
          throw new Error(
            extractApiErrorMessage(rankingRes.error, 'Não foi possível carregar o ranking.'),
          );
        }

        setSummaries(listRes.data.items);
        setActiveRanking(rankingRes.data);

        const allTimeSource = rankingId === allTimeId ? rankingRes.data : allTimeRes?.data;
        const posMap = new Map<string, number>();
        if (allTimeSource) {
          for (const entry of allTimeSource.entries) {
            posMap.set(entry.mediaItemId, entry.position);
          }
        }
        setAllTimePositions(posMap);
      } catch (err) {
        if (controller.signal.aborted || seq !== loadSeqRef.current || isAbortError(err)) return;
        setError(extractApiErrorMessage(err, 'Erro ao carregar rankings.'));
      } finally {
        externalSignal?.removeEventListener('abort', onExternalAbort);
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [getToken, mediaType, rankingId, allTimeId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadData]);

  const syncAfterMutation = useCallback(
    async (updated: Ranking, refreshSummaries = true) => {
      setActiveRanking(updated);
      if (updated.id === allTimeId) {
        const posMap = new Map<string, number>();
        for (const entry of updated.entries) {
          posMap.set(entry.mediaItemId, entry.position);
        }
        setAllTimePositions(posMap);
      }
      if (refreshSummaries) {
        try {
          const api = createWebApiClient(getToken);
          const listRes = await api.GET('/v1/rankings', { params: { query: { mediaType } } });
          if (listRes.data) {
            setSummaries(listRes.data.items);
          }
        } catch {
          // Mantém lista atual se falhar atualização secundária de contadores
        }
      }
      onRankingsChanged?.();
    },
    [allTimeId, getToken, mediaType, onRankingsChanged],
  );

  const handleAddEntry = async (payload: {
    mediaItemId: string;
    position?: number;
    note?: string;
    sourceYear?: number | null;
  }): Promise<boolean> => {
    setMutating(true);
    setAddError(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error: apiErr } = await api.POST('/v1/rankings/{rankingId}/entries', {
        params: { path: { rankingId } },
        body: {
          mediaItemId: payload.mediaItemId,
          ...(payload.position !== undefined ? { position: payload.position } : {}),
          ...(payload.note !== undefined ? { note: payload.note } : {}),
          ...(payload.sourceYear !== undefined ? { sourceYear: payload.sourceYear } : {}),
        },
      });
      if (apiErr || !data) {
        setAddError(extractApiErrorMessage(apiErr, 'Não foi possível adicionar ao ranking.'));
        return false;
      }
      await syncAfterMutation(data);
      setRemovingEntry(null);
      setRemoveError(null);
      setFeedback({
        tone: 'success',
        message:
          scope === 'all_time'
            ? 'Adicionado ao Ranking da Vida.'
            : `Adicionado ao ranking de ${selectedYear}.`,
      });
      return true;
    } catch (err) {
      setAddError(extractApiErrorMessage(err, 'Erro ao adicionar ao ranking.'));
      return false;
    } finally {
      setMutating(false);
    }
  };

  const handlePromoteToAllTime = async (entry: RankingEntry) => {
    if (scope !== 'year') return;
    setMutating(true);
    setFeedback(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error: apiErr } = await api.POST('/v1/rankings/{mediaType}/all-time/promote', {
        params: { path: { mediaType } },
        body: {
          mediaItemId: entry.mediaItemId,
          sourceYear: selectedYear,
        },
      });
      if (apiErr || !data) {
        setFeedback({
          tone: 'error',
          message: extractApiErrorMessage(
            apiErr,
            `Não foi possível enviar "${entry.title}" para o Ranking da Vida.`,
          ),
        });
        return;
      }
      const posMap = new Map<string, number>();
      for (const item of data.entries) {
        posMap.set(item.mediaItemId, item.position);
      }
      setAllTimePositions(posMap);
      const promotedPos = posMap.get(entry.mediaItemId);
      setFeedback({
        tone: 'success',
        message: `"${entry.title}" enviado para o Ranking da Vida${promotedPos ? ` (#${promotedPos} Geral)` : ''}.`,
      });
      const listRes = await api.GET('/v1/rankings', { params: { query: { mediaType } } });
      if (listRes.data) setSummaries(listRes.data.items);
      onRankingsChanged?.();
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Erro ao promover item.'),
      });
    } finally {
      setMutating(false);
    }
  };

  const handleRemoveEntry = async (entry: RankingEntry) => {
    setMutating(true);
    setFeedback(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error: apiErr } = await api.DELETE(
        '/v1/rankings/{rankingId}/entries/{mediaItemId}',
        {
          params: { path: { rankingId, mediaItemId: entry.mediaItemId } },
        },
      );
      if (apiErr || !data) {
        const msg = extractApiErrorMessage(apiErr, 'Não foi possível remover do ranking.');
        setRemoveError(msg);
        setFeedback({
          tone: 'error',
          message: msg,
        });
        return;
      }
      await syncAfterMutation(data);
      setRemovingEntry(null);
      setRemoveError(null);
      setFeedback({
        tone: 'info',
        message:
          scope === 'year' && allTimePositions.has(entry.mediaItemId)
            ? `"${entry.title}" removido de ${selectedYear}. Ele continua no Ranking da Vida.`
            : `"${entry.title}" removido do ranking.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Erro ao remover do ranking.'),
      });
    } finally {
      setMutating(false);
    }
  };

  const persistOrder = async (nextEntries: RankingEntry[]) => {
    const previous = activeRanking;
    if (previous) {
      setActiveRanking({
        ...previous,
        entries: nextEntries.map((entry, idx) => ({ ...entry, position: idx + 1 })),
      });
    }
    setMutating(true);
    try {
      const api = createWebApiClient(getToken);
      const { data, error: apiErr } = await api.PUT('/v1/rankings/{rankingId}/order', {
        params: { path: { rankingId } },
        body: {
          orderedMediaItemIds: nextEntries.map((entry) => entry.mediaItemId),
        },
      });
      if (apiErr || !data) {
        if (previous) setActiveRanking(previous);
        setFeedback({
          tone: 'error',
          message: extractApiErrorMessage(apiErr, 'Não foi possível reordenar o ranking.'),
        });
        return;
      }
      await syncAfterMutation(data);
    } catch (err) {
      if (previous) setActiveRanking(previous);
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, 'Erro ao salvar a nova ordem.'),
      });
    } finally {
      setMutating(false);
    }
  };

  const handleMove = (fromIndex: number, toIndex: number) => {
    if (!activeRanking) return;
    if (toIndex < 0 || toIndex >= activeRanking.entries.length || fromIndex === toIndex) return;
    const next = moveItemInArray(activeRanking.entries, fromIndex, toIndex);
    void persistOrder(next);
  };

  const openEditDialog = (entry: RankingEntry) => {
    setEditingEntry(entry);
    setEditNote(entry.note);
    setEditPosition(String(entry.position));
    setEditError(null);
  };

  const handleSaveEdit = async () => {
    if (!editingEntry || !activeRanking) return;
    const pos = Number.parseInt(editPosition.trim(), 10);
    if (Number.isNaN(pos) || pos < 1 || pos > activeRanking.entries.length) {
      setEditError(`Informe uma posição entre 1 e ${activeRanking.entries.length}.`);
      return;
    }
    setMutating(true);
    setEditError(null);
    try {
      const api = createWebApiClient(getToken);
      const { data, error: apiErr } = await api.PATCH(
        '/v1/rankings/{rankingId}/entries/{mediaItemId}',
        {
          params: { path: { rankingId, mediaItemId: editingEntry.mediaItemId } },
          body: {
            position: pos,
            note: editNote.trim(),
          },
        },
      );
      if (apiErr || !data) {
        setEditError(extractApiErrorMessage(apiErr, 'Não foi possível atualizar a entrada.'));
        return;
      }
      await syncAfterMutation(data);
      setEditingEntry(null);
      setFeedback({ tone: 'success', message: 'Ranking atualizado.' });
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Erro ao atualizar a entrada.'));
    } finally {
      setMutating(false);
    }
  };

  const handleAddCustomYear = () => {
    const parsed = Number.parseInt(customYearInput.trim(), 10);
    if (Number.isNaN(parsed) || parsed < RANKING_MIN_YEAR || parsed > RANKING_MAX_YEAR) {
      setCustomYearError(`Informe um ano entre ${RANKING_MIN_YEAR} e ${RANKING_MAX_YEAR}.`);
      return;
    }
    setExtraYears((prev) => (prev.includes(parsed) ? prev : [...prev, parsed]));
    setSelectedYear(parsed);
    setShowCustomYearDialog(false);
    setCustomYearError(null);
  };

  const loadEligibleItems = useCallback(async () => {
    try {
      const api = createWebApiClient(getToken);
      const collected: RankableItemOption[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 4; page += 1) {
        if (mediaType === 'book') {
          const res = await api.GET('/v1/books', {
            params: {
              query: {
                status: 'completed',
                limit: 50,
                ...(cursor ? { cursor } : {}),
              },
            },
          });
          if (!res.data) break;
          for (const book of res.data.items) {
            collected.push({
              id: book.id,
              title: book.title,
              creator: book.details.author,
              coverUrl: book.coverUrl ?? null,
              rating: book.rating ?? null,
              finishedAt: book.finishedAt ?? null,
            });
          }
          if (!res.data.nextCursor) break;
          cursor = res.data.nextCursor;
        } else {
          const res = await api.GET('/v1/media', {
            params: {
              query: {
                type: 'movie',
                status: 'completed',
                limit: 50,
                ...(cursor ? { cursor } : {}),
              },
            },
          });
          if (!res.data) break;
          for (const item of res.data.items) {
            collected.push({
              id: item.id,
              title: item.title,
              creator: item.details.creator ?? null,
              coverUrl: item.coverUrl ?? null,
              rating: item.rating ?? null,
            });
          }
          if (!res.data.nextCursor) break;
          cursor = res.data.nextCursor;
        }
      }
      setFetchedEligible(collected);
    } catch {
      // Usa eligibleItems já carregados como fallback
    }
  }, [getToken, mediaType]);

  useEffect(() => {
    void loadEligibleItems();
  }, [loadEligibleItems]);

  const resolvedEligibleItems = useMemo(() => {
    const byId = new Map<string, RankableItemOption>();
    for (const item of eligibleItems) {
      byId.set(item.id, item);
    }
    if (fetchedEligible) {
      for (const item of fetchedEligible) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values());
  }, [eligibleItems, fetchedEligible]);

  const entries = activeRanking?.entries ?? [];
  const existingIds = useMemo(() => new Set(entries.map((e) => e.mediaItemId)), [entries]);
  const podiumEntries = entries.slice(0, RANKING_PODIUM_SIZE);
  const allTimeSummary = summaries.find((item) => item.scope === 'all_time');
  const yearSummary = summaries.find((item) => item.scope === 'year' && item.year === selectedYear);

  return (
    <div className="space-y-5">
      <Card className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              aria-label="Tipo de ranking"
              value={scope}
              onValueChange={(value) => {
                if (value === 'year' || value === 'all_time') {
                  setScope(value);
                }
              }}
              className="rounded-lg bg-surface-subtle p-1"
            >
              <ToggleGroupItem
                value="year"
                className="h-8 gap-1.5 rounded-md px-3 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:ring-0"
              >
                <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Por ano</span>
                {yearSummary ? (
                  <span className="font-metric text-[11px] text-muted-foreground">
                    {yearSummary.entryCount}
                  </span>
                ) : null}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="all_time"
                className="h-8 gap-1.5 rounded-md px-3 text-xs text-muted-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:ring-0"
              >
                <Crown aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Ranking da Vida</span>
                {allTimeSummary ? (
                  <span className="font-metric text-[11px] text-muted-foreground">
                    {allTimeSummary.entryCount}
                  </span>
                ) : null}
              </ToggleGroupItem>
            </ToggleGroup>

            {scope === 'year' ? (
              <Select
                value={String(selectedYear)}
                onValueChange={(value) => {
                  if (value === CUSTOM_YEAR_VALUE) {
                    setCustomYearInput(String(Math.min(...yearOptions) - 1));
                    setCustomYearError(null);
                    setShowCustomYearDialog(true);
                    return;
                  }
                  const num = Number.parseInt(value, 10);
                  if (!Number.isNaN(num)) setSelectedYear(num);
                }}
              >
                <SelectTrigger
                  aria-label="Selecionar ano do ranking"
                  className="font-metric h-9 w-[140px]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {yearOptions.map((y) => {
                    const count = summaries.find(
                      (s) => s.scope === 'year' && s.year === y,
                    )?.entryCount;
                    return (
                      <SelectItem key={y} value={String(y)} className="font-metric">
                        {y}
                        {count ? ` (${count})` : ''}
                      </SelectItem>
                    );
                  })}
                  <Separator className="my-1" />
                  <SelectItem value={CUSTOM_YEAR_VALUE}>Outro ano…</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => {
              setAddError(null);
              setShowAddDialog(true);
            }}
            disabled={loading}
          >
            <Plus aria-hidden="true" className="h-4 w-4" />
            Adicionar {labels.singular}
          </Button>
        </div>

        <p className="mt-2.5 text-xs text-muted-foreground">
          {scope === 'all_time'
            ? `Seus ${labels.plural} inesquecíveis de todos os tempos. Promova destaques dos rankings anuais para preservar em que fase da vida cada um marcou você.`
            : `${labels.annualSubtitle} Quando terminar sua lista, promova os favoritos para o Ranking da Vida.`}
        </p>
      </Card>

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
      ) : error ? (
        <Alert tone="error">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span>{error}</span>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadData()}>
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={scope === 'all_time' ? Crown : Trophy}
          title={
            scope === 'all_time'
              ? `Seu Ranking da Vida de ${labels.plural} ainda está vazio`
              : `Nenhum ${labels.singular} rankeado em ${selectedYear}`
          }
          description={
            scope === 'all_time'
              ? `Envie seus favoritos a partir de um ranking anual ou adicione diretamente um ${labels.singular} concluído.`
              : `Escolha os ${labels.plural} concluídos que mais marcaram ${selectedYear} e organize na sua ordem.`
          }
          action={
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setAddError(null);
                setShowAddDialog(true);
              }}
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Adicionar primeiro {labels.singular}
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {podiumEntries.length > 0 ? (
            <section aria-label="Pódio" className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Trophy aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                  <span>Pódio</span>
                </h2>
                <span className="font-metric text-xs text-muted-foreground">
                  Top {podiumEntries.length}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {podiumEntries.map((entry) => {
                  const allTimePos = allTimePositions.get(entry.mediaItemId) ?? null;
                  const isFirst = entry.position === 1;
                  return (
                    <Card
                      key={entry.mediaItemId}
                      className={cn(
                        'flex min-w-0 flex-col justify-between gap-3 p-3.5 transition-colors',
                        isFirst && 'border-foreground/30 bg-surface-subtle/40',
                      )}
                    >
                      <div className="flex items-start gap-3">
                        <div className="shrink-0">
                          {mediaType === 'book' ? (
                            <BookCover
                              title={entry.title}
                              author={entry.creator ?? ''}
                              coverUrl={entry.coverUrl}
                              size="sm"
                            />
                          ) : (
                            <MediaCover
                              type="movie"
                              title={entry.title}
                              creator={entry.creator}
                              coverUrl={entry.coverUrl}
                              size="sm"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant={isFirst ? 'default' : 'secondary'}
                              className="font-metric px-2 py-0.5 text-[11px] font-bold"
                            >
                              #{entry.position}
                            </Badge>
                            {scope === 'all_time' && entry.sourceYear ? (
                              <span className="font-metric text-[11px] text-muted-foreground">
                                {entry.sourceYear}
                              </span>
                            ) : null}
                            {scope === 'year' && allTimePos !== null ? (
                              <Badge
                                variant="success"
                                className="font-metric px-1.5 py-0.5 text-[10px]"
                              >
                                <Crown aria-hidden="true" className="h-2.5 w-2.5" />#{allTimePos}
                              </Badge>
                            ) : null}
                          </div>
                          {onOpenItem ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="bare"
                              onClick={() => onOpenItem(entry.mediaItemId)}
                              className="line-clamp-2 h-auto justify-start p-0 text-left text-sm font-semibold leading-snug hover:bg-transparent hover:underline"
                            >
                              {entry.title}
                            </Button>
                          ) : (
                            <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                              {entry.title}
                            </p>
                          )}
                          {entry.creator ? (
                            <p className="truncate text-xs text-muted-foreground">
                              {entry.creator}
                            </p>
                          ) : null}
                        </div>
                      </div>

                      {entry.note ? (
                        <p className="line-clamp-2 border-t border-border/60 pt-2 text-xs text-muted-foreground">
                          “{entry.note}”
                        </p>
                      ) : null}
                    </Card>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section aria-label="Lista completa do ranking" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {scope === 'all_time'
                  ? `Ranking da Vida (${entries.length})`
                  : `Ranking de ${selectedYear} (${entries.length})`}
              </h2>
              <span className="text-xs text-muted-foreground">
                Arraste para reordenar ou use as setas
              </span>
            </div>

            <div className="space-y-2">
              {entries.map((entry, index) => {
                const allTimePos = allTimePositions.get(entry.mediaItemId) ?? null;
                const showTierDivider =
                  index === RANKING_TOP_TIER_SIZE && entries.length > RANKING_TOP_TIER_SIZE;
                const isDragged = draggedId === entry.mediaItemId;
                const isDragOver =
                  dragOverId === entry.mediaItemId && draggedId !== entry.mediaItemId;

                return (
                  <div key={entry.mediaItemId} className="space-y-2">
                    {showTierDivider ? (
                      <div className="flex items-center gap-3 py-1">
                        <Separator className="flex-1" />
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Além do Top 10
                        </span>
                        <Separator className="flex-1" />
                      </div>
                    ) : null}

                    <Card
                      draggable={!mutating}
                      onDragStart={() => setDraggedId(entry.mediaItemId)}
                      onDragOver={(event) => {
                        event.preventDefault();
                        if (dragOverId !== entry.mediaItemId) {
                          setDragOverId(entry.mediaItemId);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverId === entry.mediaItemId) setDragOverId(null);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const fromIdx = entries.findIndex((item) => item.mediaItemId === draggedId);
                        setDraggedId(null);
                        setDragOverId(null);
                        if (fromIdx !== -1 && fromIdx !== index) {
                          handleMove(fromIdx, index);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedId(null);
                        setDragOverId(null);
                      }}
                      className={cn(
                        'flex flex-col gap-3 p-3 transition-colors sm:flex-row sm:items-center sm:justify-between',
                        isDragged && 'opacity-50',
                        isDragOver && 'border-foreground/50 bg-surface-subtle/60',
                        entry.position <= RANKING_PODIUM_SIZE && 'border-border/90',
                      )}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
                        <div className="flex shrink-0 items-center gap-1.5 pt-1 sm:pt-0">
                          <GripVertical
                            aria-hidden="true"
                            className="hidden h-4 w-4 cursor-grab text-muted-foreground/60 sm:block"
                          />
                          <span
                            className={cn(
                              'font-metric inline-flex h-8 w-8 items-center justify-center rounded-lg text-sm font-bold',
                              entry.position === 1
                                ? 'bg-primary text-primary-foreground'
                                : entry.position <= RANKING_PODIUM_SIZE
                                  ? 'bg-secondary text-secondary-foreground'
                                  : 'bg-surface-subtle text-muted-foreground',
                            )}
                          >
                            {entry.position}
                          </span>
                        </div>

                        <div className="shrink-0">
                          {mediaType === 'book' ? (
                            <BookCover
                              title={entry.title}
                              author={entry.creator ?? ''}
                              coverUrl={entry.coverUrl}
                              size="xs"
                            />
                          ) : (
                            <MediaCover
                              type={mediaType}
                              title={entry.title}
                              creator={entry.creator}
                              coverUrl={entry.coverUrl}
                              size="xs"
                            />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {onOpenItem ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="bare"
                                onClick={() => onOpenItem(entry.mediaItemId)}
                                className="h-auto max-w-full justify-start p-0 text-left text-sm font-semibold leading-snug hover:bg-transparent hover:underline"
                              >
                                <span className="truncate">{entry.title}</span>
                              </Button>
                            ) : (
                              <span className="truncate text-sm font-semibold text-foreground">
                                {entry.title}
                              </span>
                            )}

                            {entry.rating !== null ? (
                              <span className="font-metric inline-flex items-center gap-0.5 text-xs text-muted-foreground">
                                <Star aria-hidden="true" className="h-3 w-3 fill-current" />
                                {entry.rating}
                              </span>
                            ) : null}

                            {scope === 'all_time' && entry.sourceYear ? (
                              <Badge
                                variant="outline"
                                className="font-metric px-1.5 py-0 text-[10px]"
                              >
                                Veio de {entry.sourceYear}
                              </Badge>
                            ) : null}

                            {scope === 'year' && allTimePos !== null ? (
                              <Badge
                                variant="success"
                                className="font-metric px-1.5 py-0 text-[10px]"
                              >
                                <Crown aria-hidden="true" className="h-2.5 w-2.5" />
                                No geral (#{allTimePos})
                              </Badge>
                            ) : null}
                          </div>

                          {entry.creator ? (
                            <p className="truncate text-xs text-muted-foreground">
                              {entry.creator}
                            </p>
                          ) : null}

                          {entry.note ? (
                            <p className="text-xs leading-relaxed text-muted-foreground">
                              “{entry.note}”
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-end gap-1 border-t border-border/60 pt-2 sm:shrink-0 sm:border-t-0 sm:pt-0">
                        {scope === 'year' && allTimePos === null ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={mutating}
                            onClick={() => void handlePromoteToAllTime(entry)}
                            className="h-8 gap-1 px-2.5 text-xs"
                          >
                            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                            <span>Para a vida</span>
                          </Button>
                        ) : null}

                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Mover ${entry.title} para cima`}
                          disabled={mutating || index === 0}
                          onClick={() => handleMove(index, index - 1)}
                          className="min-h-10 min-w-10 sm:h-9 sm:w-9"
                        >
                          <ArrowUp aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Mover ${entry.title} para baixo`}
                          disabled={mutating || index === entries.length - 1}
                          onClick={() => handleMove(index, index + 1)}
                          className="min-h-10 min-w-10 sm:h-9 sm:w-9"
                        >
                          <ArrowDown aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Editar nota ou posição de ${entry.title}`}
                          disabled={mutating}
                          onClick={() => openEditDialog(entry)}
                          className="min-h-10 min-w-10 sm:h-9 sm:w-9"
                        >
                          <MessageSquareText aria-hidden="true" className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          aria-label={`Remover ${entry.title} do ranking`}
                          disabled={mutating}
                          onClick={() => {
                            setRemoveError(null);
                            setRemovingEntry(entry);
                          }}
                          className="min-h-10 min-w-10 text-muted-foreground hover:text-destructive-foreground sm:h-9 sm:w-9"
                        >
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </Button>
                      </div>
                    </Card>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      <AddToRankingDialog
        open={showAddDialog}
        onOpenChange={setShowAddDialog}
        mediaType={mediaType}
        scope={scope}
        year={scope === 'year' ? selectedYear : null}
        nextPosition={entries.length + 1}
        eligibleItems={resolvedEligibleItems}
        existingIds={existingIds}
        submitting={mutating}
        error={addError}
        onSubmit={handleAddEntry}
      />

      <Dialog open={showCustomYearDialog} onOpenChange={setShowCustomYearDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Abrir ranking de outro ano</DialogTitle>
            <DialogDescription>
              Crie ou visualize o ranking de {labels.plural} de qualquer ano entre{' '}
              {RANKING_MIN_YEAR} e {RANKING_MAX_YEAR}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {customYearError ? <Alert tone="error">{customYearError}</Alert> : null}
            <Field>
              <Label htmlFor="ranking-custom-year-input">Ano</Label>
              <Input
                id="ranking-custom-year-input"
                type="number"
                min={RANKING_MIN_YEAR}
                max={RANKING_MAX_YEAR}
                inputMode="numeric"
                value={customYearInput}
                onChange={(event) => setCustomYearInput(event.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" onClick={() => setShowCustomYearDialog(false)}>
              Cancelar
            </Button>
            <Button type="button" onClick={handleAddCustomYear}>
              Abrir ano
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editingEntry !== null}
        onOpenChange={(next) => {
          if (!next) setEditingEntry(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Editar no ranking</DialogTitle>
            <DialogDescription>{editingEntry?.title}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {editError ? <Alert tone="error">{editError}</Alert> : null}
            <Field>
              <Label htmlFor="ranking-edit-position">
                Posição (1 a {activeRanking?.entries.length ?? 1})
              </Label>
              <Input
                id="ranking-edit-position"
                type="number"
                min={1}
                max={activeRanking?.entries.length ?? 1}
                inputMode="numeric"
                value={editPosition}
                onChange={(event) => setEditPosition(event.target.value)}
                className="font-metric text-base sm:text-sm"
              />
            </Field>
            <Field>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="ranking-edit-note">Nota do período</Label>
                <span className="font-metric text-[11px] text-muted-foreground">
                  {editNote.length}/{RANKING_NOTE_MAX_LENGTH}
                </span>
              </div>
              <Textarea
                id="ranking-edit-note"
                rows={3}
                maxLength={RANKING_NOTE_MAX_LENGTH}
                placeholder="Por que esta obra marcou esse período?"
                value={editNote}
                onChange={(event) => setEditNote(event.target.value)}
                className="resize-none text-base sm:text-sm"
              />
            </Field>
          </div>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setEditingEntry(null)}
              disabled={mutating}
            >
              Cancelar
            </Button>
            <Button type="button" onClick={() => void handleSaveEdit()} disabled={mutating}>
              {mutating ? 'Salvando...' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removingEntry !== null}
        copy={
          removingEntry
            ? {
                title: 'Remover do ranking',
                targetName: removingEntry.title,
                description: `Deseja remover "${removingEntry.title}" deste ranking?`,
                details: removingEntry.note
                  ? ['A nota escrita para este período também será removida.']
                  : [],
                confirmLabel: 'Remover',
                pendingLabel: 'Removendo...',
                cancelLabel: 'Cancelar',
                tone: 'destructive',
              }
            : null
        }
        pending={mutating}
        error={removeError}
        onCancel={() => {
          setRemovingEntry(null);
          setRemoveError(null);
        }}
        onConfirm={() => {
          if (removingEntry) return handleRemoveEntry(removingEntry);
        }}
      />
    </div>
  );
}
