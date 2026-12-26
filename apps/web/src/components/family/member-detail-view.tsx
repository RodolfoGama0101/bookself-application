'use client';

import type { components } from '@bookself/api-client';
import {
  extractApiErrorMessage,
  formatRelationshipLabel,
  formatSeriesPosition,
  formatVisibilitySummary,
  isAbortError,
  MEDIA_STATUS_LABELS as STATUS_LABELS,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import {
  ArrowLeft,
  BookOpen,
  Clapperboard,
  Flame,
  Library,
  Loader2,
  Lock,
  Settings2,
  Star,
  Tv,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createWebApiClient } from '@/lib/api';

type FamilyMember = components['schemas']['FamilyMember'];
type FamilyMemberOverview = components['schemas']['FamilyMemberOverview'];
type SharedMediaItem = components['schemas']['SharedMediaItem'];
type MediaType = components['schemas']['MediaType'];

interface MemberDetailViewProps {
  member: FamilyMember;
  getToken: () => Promise<string | null>;
  onBack: () => void;
  onEditPermissions: (member: FamilyMember) => void;
}

export function MemberDetailView({
  member,
  getToken,
  onBack,
  onEditPermissions,
}: MemberDetailViewProps) {
  const [overview, setOverview] = useState<FamilyMemberOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const initialTab: MediaType = member.theirVisibility.shareBooks
    ? 'book'
    : member.theirVisibility.shareMovies
      ? 'movie'
      : 'series';
  const [activeType, setActiveType] = useState<MediaType>(initialTab);

  const [itemsByType, setItemsByType] = useState<Partial<Record<MediaType, SharedMediaItem[]>>>({});
  const [cursorByType, setCursorByType] = useState<Partial<Record<MediaType, string | null>>>({});
  const [itemsLoading, setItemsLoading] = useState(false);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (signal?: AbortSignal) => {
      setOverviewLoading(true);
      setOverviewError(null);
      try {
        const api = createWebApiClient(getToken);
        const { data, error } = await api.GET('/v1/family/members/{memberUid}/overview', {
          params: { path: { memberUid: member.memberUid } },
          ...(signal ? { signal } : {}),
        });
        if (signal?.aborted) return;
        if (error || !data) {
          setOverviewError(
            extractApiErrorMessage(error, 'Não foi possível carregar o resumo do familiar.'),
          );
          return;
        }
        setOverview(data);
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return;
        setOverviewError(
          err instanceof Error ? err.message : 'Não foi possível carregar o resumo do familiar.',
        );
      } finally {
        if (!signal?.aborted) {
          setOverviewLoading(false);
        }
      }
    },
    [getToken, member.memberUid],
  );

  const loadItems = useCallback(
    async (type: MediaType, cursor?: string | null, signal?: AbortSignal) => {
      const allowed =
        (type === 'book' && member.theirVisibility.shareBooks) ||
        (type === 'movie' && member.theirVisibility.shareMovies) ||
        (type === 'series' && member.theirVisibility.shareSeries);
      if (!allowed) return;

      setItemsLoading(true);
      setItemsError(null);
      try {
        const api = createWebApiClient(getToken);
        const { data, error } = await api.GET('/v1/family/members/{memberUid}/items', {
          params: {
            path: { memberUid: member.memberUid },
            query: {
              type,
              limit: 20,
              ...(cursor ? { cursor } : {}),
            },
          },
          ...(signal ? { signal } : {}),
        });
        if (signal?.aborted) return;
        if (error || !data) {
          setItemsError(
            extractApiErrorMessage(error, 'Não foi possível carregar os itens compartilhados.'),
          );
          return;
        }
        setItemsByType((prev) => ({
          ...prev,
          [type]: cursor ? [...(prev[type] ?? []), ...data.items] : data.items,
        }));
        setCursorByType((prev) => ({ ...prev, [type]: data.nextCursor }));
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) return;
        setItemsError(
          err instanceof Error ? err.message : 'Não foi possível carregar os itens compartilhados.',
        );
      } finally {
        if (!signal?.aborted) {
          setItemsLoading(false);
        }
      }
    },
    [getToken, member.memberUid, member.theirVisibility],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadOverview(controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadOverview]);

  useEffect(() => {
    if (!itemsByType[activeType]) {
      const controller = new AbortController();
      void loadItems(activeType, null, controller.signal);
      return () => {
        controller.abort();
      };
    }
    return undefined;
  }, [activeType, itemsByType, loadItems]);

  const resolvedMember = overview?.member ?? member;
  const relLabel = formatRelationshipLabel(
    resolvedMember.relationship,
    resolvedMember.relationshipLabel,
  );
  const bibleSummary = overview?.bible ?? null;
  const biblePercent = bibleSummary
    ? Math.round((bibleSummary.chaptersRead / TOTAL_BIBLE_CHAPTERS) * 100)
    : 0;
  const anyMediaVisible =
    resolvedMember.theirVisibility.shareBooks ||
    resolvedMember.theirVisibility.shareMovies ||
    resolvedMember.theirVisibility.shareSeries;

  const currentItems = itemsByType[activeType] ?? [];
  const currentCursor = cursorByType[activeType] ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button type="button" variant="outline" size="sm" onClick={onBack} className="shrink-0">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" />
            <span>Voltar</span>
          </Button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-semibold tracking-tight text-foreground">
                {resolvedMember.displayName}
              </h2>
              <Badge variant="secondary">{relLabel}</Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Compartilhado com você: {formatVisibilitySummary(resolvedMember.theirVisibility)}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onEditPermissions(resolvedMember)}
        >
          <Settings2 aria-hidden="true" className="h-4 w-4" />
          <span>Editar permissões</span>
        </Button>
      </div>

      {overviewError ? (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>{overviewError}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => void loadOverview()}>
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : null}

      {overviewLoading ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-28 rounded-xl" />
        </div>
      ) : overview ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Card className="border-border bg-card shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <BookOpen aria-hidden="true" className="h-4 w-4 text-success" />
                <span>Bíblia</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {bibleSummary ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-metric text-2xl font-semibold text-foreground">
                      {bibleSummary.chaptersRead}
                      <span className="text-sm font-normal text-muted-foreground">
                        {' '}
                        / {TOTAL_BIBLE_CHAPTERS}
                      </span>
                    </span>
                    <span className="font-metric text-sm font-medium text-success">
                      {biblePercent}%
                    </span>
                  </div>
                  <Progress
                    value={biblePercent}
                    label="Progresso da Bíblia do familiar"
                    tone="success"
                    size="sm"
                  />
                  <p className="text-xs text-muted-foreground">
                    {bibleSummary.completedBooks} livros concluídos
                    {bibleSummary.activePlanName ? ` · ${bibleSummary.activePlanName}` : ''}
                  </p>
                </>
              ) : (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Não compartilhado por {resolvedMember.displayName}</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Library aria-hidden="true" className="h-4 w-4" />
                <span>Livros</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {overview.books ? (
                <>
                  <p className="font-metric text-2xl font-semibold text-foreground">
                    {overview.books.completed}{' '}
                    <span className="text-sm font-normal text-muted-foreground">concluídos</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {overview.books.inProgress} lendo · {overview.books.planned} planejados ·{' '}
                    {overview.books.pagesReadTotal.toLocaleString('pt-BR')} págs.
                  </p>
                </>
              ) : (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Não compartilhado</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Clapperboard aria-hidden="true" className="h-4 w-4" />
                <span>Filmes & Séries</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {overview.media ? (
                <>
                  <p className="font-metric text-2xl font-semibold text-foreground">
                    {overview.media.total ??
                      (overview.media.moviesCount ?? 0) + (overview.media.seriesCount ?? 0)}
                    <span className="text-sm font-normal text-muted-foreground"> títulos</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {overview.media.moviesCount !== null
                      ? `${overview.media.moviesCount} filmes`
                      : 'Filmes privados'}
                    {' · '}
                    {overview.media.seriesCount !== null
                      ? `${overview.media.seriesCount} séries`
                      : 'Séries privadas'}
                  </p>
                </>
              ) : (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Não compartilhado</span>
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border bg-card shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                <Flame aria-hidden="true" className="h-4 w-4 text-success" />
                <span>Atividade de leitura</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1">
              {overview.reading ? (
                <>
                  <p className="font-metric text-2xl font-semibold text-foreground">
                    {overview.reading.currentStreakDays}{' '}
                    <span className="text-sm font-normal text-muted-foreground">dias seguidos</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Recorde: {overview.reading.longestStreakDays} dias ·{' '}
                    {overview.reading.weeklyPagesRead} págs. nos últimos 7 dias
                  </p>
                </>
              ) : (
                <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Não compartilhado</span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {anyMediaVisible ? (
        <Tabs value={activeType} onValueChange={(v) => setActiveType(v as MediaType)}>
          <TabsList className="w-full justify-start sm:w-auto">
            {resolvedMember.theirVisibility.shareBooks ? (
              <TabsTrigger value="book" className="gap-1.5">
                <Library aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Livros</span>
              </TabsTrigger>
            ) : null}
            {resolvedMember.theirVisibility.shareMovies ? (
              <TabsTrigger value="movie" className="gap-1.5">
                <Clapperboard aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Filmes</span>
              </TabsTrigger>
            ) : null}
            {resolvedMember.theirVisibility.shareSeries ? (
              <TabsTrigger value="series" className="gap-1.5">
                <Tv aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Séries</span>
              </TabsTrigger>
            ) : null}
          </TabsList>

          {(['book', 'movie', 'series'] as const).map((type) => (
            <TabsContent key={type} value={type} className="mt-4 space-y-3">
              {itemsError ? (
                <Alert tone="error">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p>{itemsError}</p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadItems(type)}
                    >
                      Tentar novamente
                    </Button>
                  </div>
                </Alert>
              ) : null}

              {itemsLoading && currentItems.length === 0 ? (
                <div className="space-y-2.5">
                  <Skeleton className="h-16 rounded-xl" />
                  <Skeleton className="h-16 rounded-xl" />
                  <Skeleton className="h-16 rounded-xl" />
                </div>
              ) : currentItems.length === 0 ? (
                <EmptyState
                  icon={type === 'book' ? Library : type === 'movie' ? Clapperboard : Tv}
                  title="Nenhum item compartilhado ainda"
                  description="Quando houver itens cadastrados nesta categoria, eles aparecerão aqui em modo somente leitura."
                />
              ) : (
                <>
                  <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                    {currentItems.map((item) => {
                      const subtitle =
                        item.type === 'book'
                          ? (item.bookDetails?.author ?? '')
                          : (item.mediaDetails?.creator ?? '');
                      const progressText =
                        item.type === 'book' && item.bookDetails
                          ? `${item.bookDetails.currentPage}/${item.bookDetails.totalPages} págs.`
                          : item.type === 'series' && item.mediaDetails
                            ? (() => {
                                const pos = formatSeriesPosition(item.mediaDetails);
                                return pos.badge ?? pos.progressLabel;
                              })()
                            : item.mediaDetails?.releaseYear
                              ? String(item.mediaDetails.releaseYear)
                              : null;

                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              {item.title}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {subtitle || STATUS_LABELS[item.status]}
                              {progressText ? ` · ${progressText}` : ''}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {item.rating ? (
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                                <Star
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5 fill-current text-warning"
                                />
                                {item.rating}
                              </span>
                            ) : null}
                            <Badge variant="outline">{STATUS_LABELS[item.status]}</Badge>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {currentCursor ? (
                    <div className="flex justify-center pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={itemsLoading}
                        onClick={() => void loadItems(type, currentCursor)}
                      >
                        {itemsLoading ? (
                          <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
                        ) : null}
                        <span>Carregar mais</span>
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </TabsContent>
          ))}
        </Tabs>
      ) : null}
    </div>
  );
}
