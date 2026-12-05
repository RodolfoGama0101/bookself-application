'use client';

import {
  buildDeleteMediaCopy,
  type CatalogMediaType,
  createMediaItemSchema,
  extractApiErrorMessage,
  getStatusTone,
  type MediaSearchSource,
  type MediaSearchSuggestion,
  type MediaStatus,
  type StatusTone,
  SyncMutationError,
} from '@bookself/shared';
import {
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Compass,
  Disc3,
  Film,
  Music,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { MediaCover } from '@/components/media-cover';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { type MediaItem, useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

type ViewMode = 'explore' | 'saved';

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  music: 'Música',
  series: 'Série',
};

const TYPE_PLURAL_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  music: 'Músicas',
  series: 'Séries',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const SOURCE_LABELS: Record<MediaSearchSource, string> = {
  tmdb: 'TMDB ao vivo',
  cinemeta: 'Cinemeta / IMDb ao vivo',
  imdb: 'IMDb ao vivo',
  deezer: 'Deezer ao vivo',
  itunes: 'Apple / iTunes ao vivo',
  tvmaze: 'TVMaze ao vivo',
};

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

const SEARCH_PLACEHOLDER_BY_TYPE: Record<CatalogMediaType, string> = {
  movie: 'Buscar filme por título, diretor ou gênero...',
  music: 'Buscar música, álbum ou artista...',
  series: 'Buscar série por nome...',
};

export default function MediaPage() {
  const {
    mediaItems,
    mediaSummary,
    mediaFilter,
    mediaHasMore,
    mediaLoading,
    mediaLoadingMore,
    mediaError,
    ensureMediaLoaded,
    setMediaFilter,
    loadMoreMedia,
    retryMedia,
    addMediaItem,
    updateMediaItem,
    deleteMediaItem,
    getItemSyncState,
    discoverExternalMedia,
    searchExternalMedia,
  } = useBookself();

  useEffect(() => {
    void ensureMediaLoaded();
  }, [ensureMediaLoaded]);

  const [viewMode, setViewMode] = useState<ViewMode>('explore');
  const [exploreType, setExploreType] = useState<CatalogMediaType>('movie');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveItems, setLiveItems] = useState<MediaSearchSuggestion[]>([]);
  const [liveLoading, setLiveLoading] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestAbortRef = useRef<AbortController | null>(null);

  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [savedSearchInput, setSavedSearchInput] = useState(mediaFilter.query);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
    retry?: () => Promise<void>;
  } | null>(null);
  const [retryPending, setRetryPending] = useState(false);

  useEffect(() => {
    setSavedSearchInput(mediaFilter.query);
  }, [mediaFilter.query]);

  useEffect(() => {
    if (savedSearchInput === mediaFilter.query) return;
    const timer = window.setTimeout(() => {
      setMediaFilter({ query: savedSearchInput });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [mediaFilter.query, savedSearchInput, setMediaFilter]);

  const pageFallbackFocusRef = useRef<HTMLDivElement | null>(null);
  const deleteDialog = useConfirmDialog<MediaItem>();

  const deleteCopy = useMemo(() => {
    const item = deleteDialog.target;
    if (!item) return null;
    return buildDeleteMediaCopy({
      title: item.title,
      type: item.type,
      statusLabel: STATUS_LABELS[item.status],
      currentEpisode: item.details.currentEpisode,
      totalEpisodes: item.details.totalEpisodes,
      rating: item.rating ?? null,
      hasNotes: item.notes.trim().length > 0,
    });
  }, [deleteDialog.target]);

  async function handleConfirmDeleteMedia() {
    await deleteDialog.confirm(async (item) => {
      const outcome = await deleteMediaItem(item.id);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `Remoção de "${item.title}" salva na fila pendente para envio ao reconectar.`
            : outcome.status === 'local'
              ? `"${item.title}" removido do modo demonstração local.`
              : `"${item.title}" removido permanentemente da sua lista.`,
      });
    }, 'Não foi possível remover este item da sua lista.');
  }

  const stopPreview = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
    }
    setPlayingId(null);
  }, []);

  useEffect(() => {
    return () => {
      requestAbortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const togglePreview = useCallback(
    (item: MediaSearchSuggestion) => {
      if (!item.previewUrl) return;
      if (playingId === item.id) {
        stopPreview();
        return;
      }

      stopPreview();
      const audio = new Audio(item.previewUrl);
      audioRef.current = audio;
      audio.onended = () => setPlayingId(null);
      audio.onerror = () => setPlayingId(null);
      setPlayingId(item.id);
      void audio.play().catch(() => {
        setPlayingId(null);
      });
    },
    [playingId, stopPreview],
  );

  useEffect(() => {
    if (viewMode !== 'explore') {
      stopPreview();
      return;
    }

    const trimmed = exploreQuery.trim();
    if (trimmed.length === 1) {
      return;
    }

    const delay = trimmed.length >= 2 ? 380 : 0;
    const timer = window.setTimeout(() => {
      requestAbortRef.current?.abort();
      const controller = new AbortController();
      requestAbortRef.current = controller;

      setLiveLoading(true);
      setLiveError(null);

      const promise =
        trimmed.length >= 2
          ? searchExternalMedia(exploreType, trimmed, { limit: 12, signal: controller.signal })
          : discoverExternalMedia(exploreType, { limit: 12, signal: controller.signal });

      promise
        .then((items) => {
          if (requestAbortRef.current !== controller) return;
          setLiveItems(items);
          if (items.length === 0) {
            setLiveError(
              trimmed.length >= 2
                ? `Nenhum resultado encontrado para "${trimmed}".`
                : 'Nenhum item disponível no momento.',
            );
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (requestAbortRef.current !== controller) return;
          setLiveError(
            err instanceof Error ? err.message : 'Não foi possível consultar a API externa.',
          );
        })
        .finally(() => {
          if (requestAbortRef.current === controller) {
            setLiveLoading(false);
          }
        });
    }, delay);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    discoverExternalMedia,
    exploreQuery,
    exploreType,
    reloadNonce,
    searchExternalMedia,
    stopPreview,
    viewMode,
  ]);

  const savedLookup = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of mediaItems) {
      map.set(`${item.type}|${item.title.trim().toLowerCase()}`, item);
    }
    return map;
  }, [mediaItems]);

  const savedTypeCounts = useMemo<Record<'all' | CatalogMediaType, number | null>>(() => {
    if (mediaSummary && mediaFilter.status === 'all' && mediaFilter.query.trim() === '') {
      return {
        all: mediaSummary.total,
        movie: mediaSummary.movies,
        music: mediaSummary.music,
        series: mediaSummary.series,
      };
    }

    const allLoadedUnfiltered =
      !mediaHasMore &&
      mediaFilter.type === 'all' &&
      mediaFilter.status === 'all' &&
      mediaFilter.query.trim() === '';

    if (allLoadedUnfiltered) {
      const counts: Record<'all' | CatalogMediaType, number> = {
        all: mediaItems.length,
        movie: 0,
        music: 0,
        series: 0,
      };
      for (const item of mediaItems) {
        counts[item.type] += 1;
      }
      return counts;
    }

    return {
      all: mediaFilter.type === 'all' && !mediaHasMore ? mediaItems.length : null,
      movie: mediaFilter.type === 'movie' && !mediaHasMore ? mediaItems.length : null,
      music: mediaFilter.type === 'music' && !mediaHasMore ? mediaItems.length : null,
      series: mediaFilter.type === 'series' && !mediaHasMore ? mediaItems.length : null,
    };
  }, [
    mediaFilter.query,
    mediaFilter.status,
    mediaFilter.type,
    mediaHasMore,
    mediaItems,
    mediaSummary,
  ]);

  const hasSavedFilter =
    mediaFilter.type !== 'all' ||
    mediaFilter.status !== 'all' ||
    mediaFilter.query.trim().length > 0;

  const activeSourceLabel = useMemo(() => {
    const first = liveItems[0];
    if (!first) return 'Consulta sob demanda';
    return SOURCE_LABELS[first.source];
  }, [liveItems]);

  async function saveOrUpdateFromLive(
    suggestion: MediaSearchSuggestion,
    targetStatus: MediaStatus,
    rating?: number,
  ) {
    const existing = savedLookup.get(`${suggestion.type}|${suggestion.title.trim().toLowerCase()}`);
    try {
      if (existing) {
        const outcome = await updateMediaItem(existing.id, {
          status: targetStatus,
          ...(rating !== undefined ? { rating } : {}),
        });
        setFeedback({
          tone: outcome.status === 'queued' ? 'warning' : 'success',
          message:
            outcome.status === 'queued'
              ? `"${suggestion.title}" atualizado na fila pendente (aguardando rede).`
              : outcome.status === 'local'
                ? `"${suggestion.title}" atualizado no modo demonstração local.`
                : `"${suggestion.title}" atualizado na sua lista.`,
        });
        return;
      }

      const parsed = createMediaItemSchema.safeParse({
        title: suggestion.title,
        type: suggestion.type,
        coverUrl: suggestion.coverUrl,
        status: targetStatus,
        creator: suggestion.creator,
        releaseYear: suggestion.releaseYear,
        runtimeMinutes: suggestion.type === 'movie' ? suggestion.runtimeMinutes : null,
        totalEpisodes: suggestion.type === 'series' ? suggestion.totalEpisodes : null,
        currentEpisode: suggestion.type === 'series' && suggestion.totalEpisodes ? 0 : null,
        album: suggestion.type === 'music' ? suggestion.album : null,
        totalTracks: suggestion.type === 'music' ? suggestion.totalTracks : null,
        tags: suggestion.genres,
        notes: suggestion.description ?? '',
      });

      if (!parsed.success) {
        setFeedback({
          tone: 'error',
          message: parsed.error.issues[0]?.message ?? 'Dados inválidos para salvar esta mídia.',
        });
        return;
      }
      const outcome = await addMediaItem(parsed.data);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `"${suggestion.title}" salvo na fila pendente para sincronizar ao reconectar.`
            : outcome.status === 'local'
              ? `"${suggestion.title}" salvo apenas no modo demonstração local.`
              : `"${suggestion.title}" salvo na sua lista.`,
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível salvar "${suggestion.title}".`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => saveOrUpdateFromLive(suggestion, targetStatus, rating) }
          : {}),
      });
    }
  }

  async function runQuickMediaUpdate(
    item: MediaItem,
    patch: Parameters<typeof updateMediaItem>[1],
    successLabel: string,
  ) {
    try {
      const outcome = await updateMediaItem(item.id, patch);
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${successLabel} de "${item.title}" salvo na fila pendente.`
            : outcome.status === 'local'
              ? `${successLabel} de "${item.title}" salvo localmente (demonstração).`
              : `${successLabel} de "${item.title}" confirmado.`,
      });
    } catch (err) {
      const recoverable = err instanceof SyncMutationError ? err.recoverable : true;
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(err, `Não foi possível atualizar "${item.title}".`),
        ...(recoverable && !(err instanceof SyncMutationError && err.kind === 'auth')
          ? { retry: () => runQuickMediaUpdate(item, patch, successLabel) }
          : {}),
      });
    }
  }

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-6 focus:outline-none">
      <PageHeader
        title="Filmes, músicas e séries"
        description="Catálogo carregado ao vivo direto da API conforme você navega — salve na sua lista apenas o que quiser marcar."
        badge={
          <Badge variant="secondary" className="gap-1.5">
            <Sparkles className="h-3 w-3 text-primary" />
            {activeSourceLabel}
          </Badge>
        }
        actions={
          <div className="inline-flex rounded-xl border border-border bg-muted/50 p-1">
            <button
              type="button"
              onClick={() => setViewMode('explore')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                viewMode === 'explore'
                  ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Explorar (ao vivo)</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('saved')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors',
                viewMode === 'saved'
                  ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>Minha lista ({mediaItems.length})</span>
            </button>
          </div>
        }
      />

      {feedback ? (
        <ActionFeedbackBanner
          tone={feedback.tone}
          message={feedback.message}
          actionPending={retryPending}
          onAction={
            feedback.retry
              ? async () => {
                  const retryFn = feedback.retry;
                  if (!retryFn) return;
                  setRetryPending(true);
                  try {
                    await retryFn();
                  } finally {
                    setRetryPending(false);
                  }
                }
              : undefined
          }
          onDismiss={() => setFeedback(null)}
        />
      ) : null}

      {viewMode === 'explore' ? (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="inline-flex w-fit rounded-xl border border-border bg-muted/50 p-1">
              {(['movie', 'music', 'series'] as const).map((mediaType) => {
                const active = exploreType === mediaType;
                const Icon = mediaType === 'movie' ? Film : mediaType === 'music' ? Music : Tv;
                return (
                  <button
                    key={mediaType}
                    type="button"
                    onClick={() => {
                      stopPreview();
                      setExploreType(mediaType);
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{TYPE_PLURAL_LABELS[mediaType]}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-1 items-center gap-2 lg:max-w-md">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder={SEARCH_PLACEHOLDER_BY_TYPE[exploreType]}
                  value={exploreQuery}
                  onChange={(e) => setExploreQuery(e.target.value)}
                  className="pl-9 pr-9"
                />
                {exploreQuery ? (
                  <button
                    type="button"
                    aria-label="Limpar busca"
                    onClick={() => setExploreQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              <Button
                type="button"
                size="icon"
                variant="outline"
                aria-label="Atualizar catálogo ao vivo"
                disabled={liveLoading}
                onClick={() => setReloadNonce((n) => n + 1)}
              >
                <RefreshCw className={cn('h-4 w-4', liveLoading && 'animate-spin')} />
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            {exploreQuery.trim().length >= 2
              ? `Resultados ao vivo para "${exploreQuery.trim()}" em ${TYPE_PLURAL_LABELS[exploreType].toLowerCase()}.`
              : `Em alta agora em ${TYPE_PLURAL_LABELS[exploreType].toLowerCase()} — carregado automaticamente sem armazenar no banco.`}
          </p>

          {liveError ? <Alert tone="error">{liveError}</Alert> : null}

          {liveLoading ? (
            <div className="grid gap-4 md:grid-cols-2">
              {[1, 2, 3, 4, 5, 6].map((slot) => (
                <Card key={slot} className="animate-pulse p-5">
                  <div className="flex items-start gap-4">
                    <div
                      className={cn(
                        'shrink-0 rounded-lg bg-muted',
                        exploreType === 'music' ? 'h-20 w-20' : 'h-[108px] w-[72px]',
                      )}
                    />
                    <div className="flex-1 space-y-2.5">
                      <div className="h-4 w-3/4 rounded bg-muted" />
                      <div className="h-3 w-1/2 rounded bg-muted" />
                      <div className="h-3 w-1/3 rounded bg-muted" />
                      <div className="h-8 w-full rounded bg-muted" />
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : liveItems.length === 0 ? (
            <EmptyState
              icon={Clapperboard}
              title="Nada para mostrar agora"
              description="Tente outro termo de busca ou atualize o feed ao vivo."
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setExploreQuery('');
                    setReloadNonce((n) => n + 1);
                  }}
                >
                  Recarregar catálogo
                </Button>
              }
            />
          ) : (
            <section className="grid gap-4 md:grid-cols-2">
              {liveItems.map((item) => {
                const saved = savedLookup.get(`${item.type}|${item.title.trim().toLowerCase()}`);
                const isPlaying = playingId === item.id;
                const tone = saved ? getStatusTone(saved.status) : null;

                return (
                  <Card key={item.id} interactive className="flex flex-col justify-between">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3.5">
                          <MediaCover
                            type={item.type}
                            title={item.title}
                            creator={item.creator}
                            coverUrl={item.coverUrl}
                            size="md"
                          />
                          <div className="min-w-0 space-y-1">
                            <CardTitle className="line-clamp-2">{item.title}</CardTitle>
                            {item.creator ? (
                              <CardDescription className="truncate">{item.creator}</CardDescription>
                            ) : null}
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] tabular-nums text-muted-foreground">
                              {item.kind === 'album' ? (
                                <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                  Álbum
                                </Badge>
                              ) : item.kind === 'song' ? (
                                <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                  Faixa
                                </Badge>
                              ) : null}
                              {item.releaseYear ? <span>{item.releaseYear}</span> : null}
                              {item.runtimeMinutes ? <span>{item.runtimeMinutes} min</span> : null}
                              {item.totalTracks ? <span>{item.totalTracks} faixas</span> : null}
                              {item.externalRating ? (
                                <span className="inline-flex items-center gap-0.5 font-semibold text-warning">
                                  <Star className="h-3 w-3 fill-warning text-warning" />
                                  {item.externalRating.toFixed(1)}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        {saved && tone ? (
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                              {STATUS_LABELS[saved.status]}
                            </Badge>
                            <ItemSyncBadge state={getItemSyncState('media', saved.id)} />
                          </div>
                        ) : null}
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-3">
                      {item.genres.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {item.genres.map((genre) => (
                            <Badge
                              key={genre}
                              variant="outline"
                              className="text-[11px] font-normal"
                            >
                              {genre}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      {item.album && item.kind === 'song' ? (
                        <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
                          <Disc3 className="h-3.5 w-3.5 shrink-0 text-success" />
                          <span className="truncate">Álbum: {item.album}</span>
                        </p>
                      ) : null}

                      {item.description ? (
                        <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                          {item.description}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.previewUrl ? (
                            <Button
                              type="button"
                              size="sm"
                              variant={isPlaying ? 'default' : 'outline'}
                              onClick={() => togglePreview(item)}
                            >
                              {isPlaying ? (
                                <>
                                  <Pause className="h-3.5 w-3.5" />
                                  Pausar prévia
                                </>
                              ) : (
                                <>
                                  <Play className="h-3.5 w-3.5" />
                                  Ouvir 30s
                                </>
                              )}
                            </Button>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {!saved ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => void saveOrUpdateFromLive(item, 'planned')}
                              >
                                <Bookmark className="h-3.5 w-3.5" />
                                {item.type === 'music' ? 'Quero ouvir' : 'Quero ver'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="soft"
                                onClick={() => void saveOrUpdateFromLive(item, 'completed')}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Concluído
                              </Button>
                            </>
                          ) : (
                            <>
                              {saved.status !== 'completed' ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="soft"
                                  onClick={() =>
                                    void runQuickMediaUpdate(
                                      saved,
                                      { status: 'completed' },
                                      'Conclusão',
                                    )
                                  }
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Concluir
                                </Button>
                              ) : null}
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-9 w-9 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                                aria-label={`Remover ${item.title} da minha lista`}
                                disabled={
                                  deleteDialog.pending && deleteDialog.target?.id === saved.id
                                }
                                onClick={(event) => deleteDialog.open(saved, event.currentTarget)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </section>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  placeholder="Buscar por título, criador ou álbum"
                  value={savedSearchInput}
                  onChange={(e) => setSavedSearchInput(e.target.value)}
                  className="pl-9"
                />
              </div>

              <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/50 p-1">
                {(['all', 'movie', 'music', 'series'] as const).map((t) => {
                  const active = mediaFilter.type === t;
                  const count = savedTypeCounts[t];
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setMediaFilter({ type: t })}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium tabular-nums transition-colors',
                        active
                          ? 'bg-card text-foreground shadow-sm ring-1 ring-border'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <span>{t === 'all' ? 'Todos' : TYPE_PLURAL_LABELS[t]}</span>
                      {count !== null ? (
                        <span className="text-[11px] text-muted-foreground">{count}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['all', 'in_progress', 'planned', 'completed'] as const).map((st) => (
                <Button
                  key={st}
                  size="sm"
                  variant={mediaFilter.status === st ? 'secondary' : 'outline'}
                  onClick={() => setMediaFilter({ status: st })}
                >
                  {st === 'all' ? 'Todos os status' : STATUS_LABELS[st]}
                </Button>
              ))}
            </div>
          </div>

          {mediaError ? (
            <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
              <span>{mediaError}</span>
              <Button type="button" size="sm" variant="outline" onClick={retryMedia}>
                Tentar novamente
              </Button>
            </Alert>
          ) : null}

          <section className="grid gap-4 md:grid-cols-2">
            {mediaLoading && mediaItems.length === 0 ? (
              <>
                <Card className="space-y-3 p-5" aria-busy="true">
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-8 w-full" />
                </Card>
                <Card className="space-y-3 p-5" aria-busy="true">
                  <Skeleton className="h-24 w-full rounded-lg" />
                  <Skeleton className="h-8 w-full" />
                </Card>
              </>
            ) : mediaError && mediaItems.length === 0 ? (
              <EmptyState
                icon={Clapperboard}
                title="Não foi possível carregar sua lista pessoal"
                description={mediaError}
                className="md:col-span-2"
                action={
                  <Button type="button" size="sm" variant="outline" onClick={retryMedia}>
                    Tentar novamente
                  </Button>
                }
              />
            ) : mediaItems.length === 0 ? (
              mediaHasMore ? (
                <EmptyState
                  icon={Clapperboard}
                  title="Nenhum item nesta fatia da busca"
                  description="A busca limitou as leituras nesta página. Continue para verificar a próxima fatia da sua lista."
                  className="md:col-span-2"
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        disabled={mediaLoadingMore}
                        onClick={() => void loadMoreMedia()}
                      >
                        {mediaLoadingMore ? 'Buscando...' : 'Continuar busca'}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSavedSearchInput('');
                          setMediaFilter({ type: 'all', status: 'all', query: '' });
                        }}
                      >
                        Limpar filtros
                      </Button>
                    </div>
                  }
                />
              ) : !hasSavedFilter ? (
                <EmptyState
                  icon={Compass}
                  title="Sua lista pessoal está vazia"
                  description="Explore o catálogo ao vivo e marque com 1 clique apenas os filmes, músicas e séries que desejar guardar."
                  className="md:col-span-2"
                  action={
                    <Button size="sm" onClick={() => setViewMode('explore')}>
                      <Compass className="h-4 w-4" />
                      Explorar catálogo ao vivo
                    </Button>
                  }
                />
              ) : (
                <EmptyState
                  icon={Clapperboard}
                  title="Nenhum item combina com os filtros"
                  description="Ajuste a busca, o tipo ou o status aplicado."
                  className="md:col-span-2"
                  action={
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSavedSearchInput('');
                        setMediaFilter({ type: 'all', status: 'all', query: '' });
                      }}
                    >
                      Limpar filtros
                    </Button>
                  }
                />
              )
            ) : (
              mediaItems.map((item) => {
                const totalEp = item.details.totalEpisodes ?? 0;
                const currEp = item.details.currentEpisode ?? 0;
                const seriesPct =
                  totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;
                const tone = getStatusTone(item.status);

                return (
                  <Card key={item.id} interactive className="flex flex-col justify-between">
                    <CardHeader className="pb-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3.5">
                          <MediaCover
                            type={item.type}
                            title={item.title}
                            creator={item.details.creator}
                            coverUrl={item.coverUrl}
                            size="md"
                          />
                          <div className="min-w-0 space-y-1">
                            <CardTitle className="line-clamp-2">{item.title}</CardTitle>
                            <CardDescription className="truncate">
                              {item.details.creator ?? TYPE_LABELS[item.type]}
                            </CardDescription>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <Badge variant="outline" className="text-[11px]">
                                {TYPE_LABELS[item.type]}
                              </Badge>
                              {item.details.releaseYear ? (
                                <span className="text-[11px] tabular-nums text-muted-foreground">
                                  {item.details.releaseYear}
                                </span>
                              ) : null}
                              {item.type === 'movie' && item.details.runtimeMinutes ? (
                                <span className="text-[11px] tabular-nums text-muted-foreground">
                                  {item.details.runtimeMinutes} min
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                            {STATUS_LABELS[item.status]}
                          </Badge>
                          <ItemSyncBadge state={getItemSyncState('media', item.id)} />
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-4">
                      {item.type === 'series' && totalEp > 0 ? (
                        <div className="space-y-1.5">
                          <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
                            <span>
                              Episódio {currEp} de {totalEp}
                            </span>
                            <span className="font-semibold text-foreground">{seriesPct}%</span>
                          </div>
                          <Progress
                            value={seriesPct}
                            size="sm"
                            tone={item.status === 'completed' ? 'success' : 'info'}
                          />
                        </div>
                      ) : null}

                      {item.type === 'music' && (item.details.album || item.details.totalTracks) ? (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Disc3 className="h-3.5 w-3.5 shrink-0 text-success" />
                          {item.details.album ? <span>Álbum: {item.details.album}</span> : null}
                          {item.details.totalTracks ? (
                            <span className="tabular-nums">{item.details.totalTracks} faixas</span>
                          ) : null}
                        </div>
                      ) : null}

                      {item.tags.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {item.tags.map((tag) => (
                            <Badge key={tag} variant="outline" className="text-[11px] font-normal">
                              {tag}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      {item.notes ? (
                        <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {item.notes}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => {
                            const active = (item.rating ?? 0) >= star;
                            const selected = item.rating === star;
                            return (
                              <button
                                key={star}
                                type="button"
                                aria-pressed={selected}
                                aria-label={
                                  selected
                                    ? `Remover avaliação (${star} estrelas)`
                                    : `Avaliar com ${star} estrelas`
                                }
                                onClick={() =>
                                  void runQuickMediaUpdate(
                                    item,
                                    { rating: selected ? null : star },
                                    'Avaliação',
                                  )
                                }
                                className="rounded p-1 transition-transform hover:scale-110"
                              >
                                <Star
                                  className={cn(
                                    'h-4 w-4',
                                    active
                                      ? 'fill-warning text-warning'
                                      : 'text-muted-foreground/50 hover:text-muted-foreground',
                                  )}
                                />
                              </button>
                            );
                          })}
                          {item.rating !== null ? (
                            <button
                              type="button"
                              aria-label="Limpar avaliação"
                              title="Limpar avaliação"
                              onClick={() =>
                                void runQuickMediaUpdate(
                                  item,
                                  { rating: null },
                                  'Remoção de avaliação',
                                )
                              }
                              className="ml-0.5 rounded p-1 text-muted-foreground/70 transition-colors hover:text-foreground"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.type === 'series' && item.status !== 'completed' ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                const nextEp =
                                  totalEp > 0 ? Math.min(totalEp, currEp + 1) : currEp + 1;
                                void runQuickMediaUpdate(
                                  item,
                                  {
                                    currentEpisode: nextEp,
                                    status:
                                      totalEp > 0 && nextEp >= totalEp
                                        ? 'completed'
                                        : 'in_progress',
                                  },
                                  'Progresso de episódio',
                                );
                              }}
                            >
                              +1 episódio
                            </Button>
                          ) : null}

                          {item.status !== 'completed' ? (
                            <Button
                              size="sm"
                              variant="soft"
                              onClick={() =>
                                void runQuickMediaUpdate(
                                  item,
                                  {
                                    status: 'completed',
                                    ...(totalEp > 0 ? { currentEpisode: totalEp } : {}),
                                  },
                                  'Conclusão',
                                )
                              }
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Concluir
                            </Button>
                          ) : null}

                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
                            aria-label={`Excluir ${item.title}`}
                            disabled={deleteDialog.pending && deleteDialog.target?.id === item.id}
                            onClick={(event) => deleteDialog.open(item, event.currentTarget)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>

          {mediaItems.length > 0 ? (
            <div className="flex flex-col items-center gap-2 pt-1">
              {mediaHasMore ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={mediaLoadingMore}
                  onClick={() => void loadMoreMedia()}
                >
                  {mediaLoadingMore ? 'Carregando mais mídias...' : 'Carregar mais mídias'}
                </Button>
              ) : (
                <p className="text-xs tabular-nums text-muted-foreground">
                  Fim da lista • {mediaItems.length}{' '}
                  {mediaItems.length === 1 ? 'item carregado' : 'itens carregados'}
                </p>
              )}
            </div>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={deleteDialog.isOpen}
        copy={deleteCopy}
        pending={deleteDialog.pending}
        error={deleteDialog.error}
        returnFocusTo={deleteDialog.returnFocusTo}
        fallbackFocusRef={pageFallbackFocusRef}
        onCancel={() => deleteDialog.cancel('button')}
        onConfirm={handleConfirmDeleteMedia}
      />
    </div>
  );
}
