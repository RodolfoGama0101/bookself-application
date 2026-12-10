'use client';

import { MEDIA_CATALOG_UNAVAILABLE } from '@bookself/api-client';
import {
  buildDeleteMediaCopy,
  type CatalogMediaType,
  createMediaItemSchema,
  extractApiErrorMessage,
  getStatusTone,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  type StatusTone,
  SyncMutationError,
} from '@bookself/shared';
import {
  ChevronDown,
  Bookmark,
  CheckCircle2,
  Clapperboard,
  Compass,
  Disc3,
  Pause,
  Play,
  RefreshCw,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Label } from '@/components/ui/label';
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { MediaCover, type MediaCoverProps } from '@/components/media-cover';
import { ActionFeedbackBanner } from '@/components/ui/action-feedback-banner';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog, useConfirmDialog } from '@/components/ui/confirm-dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Progress } from '@/components/ui/progress';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { StarRating } from '@/components/ui/star-rating';
import { Textarea } from '@/components/ui/textarea';
import { type MediaItem, useBookself } from '@/lib/bookself-provider';
import { readResumeMedia, useResumeTarget } from '@/lib/use-resume-target';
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

const BADGE_VARIANT_BY_TONE: Record<StatusTone, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

const SEARCH_PLACEHOLDER_BY_TYPE: Record<CatalogMediaType, string> = {
  movie: 'Buscar filmes',
  music: 'Buscar músicas',
  series: 'Buscar séries',
};

type CatalogResult = {
  key: string;
  items: MediaSearchSuggestion[];
  failed: boolean;
};

const MEDIA_GRID = 'grid gap-4 md:grid-cols-2 xl:gap-5';
const MEDIA_CARD = 'flex min-w-0 flex-col justify-between';
const MEDIA_PANEL = 'space-y-3 [&_:is(button,input,select)]:scroll-my-32';

function MediaCardHeader({
  children,
  ...cover
}: Pick<MediaCoverProps, 'type' | 'title' | 'creator' | 'coverUrl'> & { children: ReactNode }) {
  return (
    <CardHeader className="pb-3 sm:pb-4">
      <div className="flex items-start gap-3">
        <MediaCover {...cover} size="sm" />
        <div className="min-w-0 flex-1 space-y-1">
          <CardTitle className="break-words">{cover.title}</CardTitle>
          {cover.creator ? (
            <CardDescription className="break-words">{cover.creator}</CardDescription>
          ) : null}
          {children}
        </div>
      </div>
    </CardHeader>
  );
}

function MediaGridSkeleton({ label, type }: { label: string; type: 'all' | CatalogMediaType }) {
  return (
    <>
      <p role="status" className="sr-only">
        {label}
      </p>
      {[0, 1].map((slot) => (
        <Card key={slot} aria-hidden="true">
          <CardHeader className="pb-3 sm:pb-4">
            <div className="flex items-start gap-3">
              <Skeleton
                className={cn(
                  'shrink-0 motion-reduce:animate-none',
                  type === 'music' ? 'h-16 w-16' : 'h-[78px] w-[52px]',
                )}
              />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-3 pb-3 sm:px-5 sm:pb-5">
            <Skeleton className="h-9 w-1/2" />
          </CardContent>
        </Card>
      ))}
    </>
  );
}

export default function MediaPage() {
  return (
    <Suspense fallback={<p role="status">Carregando mídias…</p>}>
      <MediaRoute />
    </Suspense>
  );
}

function MediaRoute() {
  const params = useSearchParams();
  const itemId = params.get('item');
  const saved = Boolean(itemId) || params.has('saved');
  return <MediaLibrary key={JSON.stringify([itemId, saved])} itemId={itemId} saved={saved} />;
}

function MediaLibrary({ itemId, saved }: { itemId: string | null; saved: boolean }) {
  const {
    mediaItems: libraryItems,
    mediaSummary,
    mediaFilter,
    mediaHasMore: libraryHasMore,
    mediaLoading: libraryLoading,
    mediaLoadingMore,
    mediaError: libraryError,
    collections,
    ensureMediaLoaded,
    ensureCollectionsLoaded,
    setMediaFilter,
    loadMoreMedia,
    retryMedia,
    addMediaItem,
    updateMediaItem,
    deleteMediaItem,
    getItemSyncState,
    discoverExternalMedia,
    searchExternalMedia,
    findCachedMedia,
  } = useBookself();

  const [viewMode, setViewMode] = useState<ViewMode>(saved ? 'saved' : 'explore');
  const [removedTarget, setRemovedTarget] = useState(false);
  const focusedItem = viewMode === 'saved' ? itemId : null;
  const resume = useResumeTarget(focusedItem, readResumeMedia, findCachedMedia);
  const mediaItems = useMemo(
    () => (focusedItem ? (resume.target ? [resume.target] : []) : libraryItems),
    [focusedItem, libraryItems, resume.target],
  );
  const mediaHasMore = !focusedItem && libraryHasMore;
  const mediaLoading = focusedItem ? resume.target === undefined : libraryLoading;
  const mediaError = focusedItem
    ? resume.target === null && !removedTarget
      ? 'Não foi possível abrir a mídia a partir deste link.'
      : null
    : libraryError;

  useEffect(() => {
    if (!focusedItem) void ensureMediaLoaded();
    void ensureCollectionsLoaded();
  }, [ensureCollectionsLoaded, ensureMediaLoaded, focusedItem]);

  const [exploreType, setExploreType] = useState<CatalogMediaType>('movie');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveResult, setLiveResult] = useState<CatalogResult | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const query = exploreQuery.trim();
  const queryLength = [...query].length;
  const catalogKey = JSON.stringify([exploreType, query, reloadNonce]);
  const currentResult = liveResult?.key === catalogKey ? liveResult : null;
  const viewPositions = useRef<Record<ViewMode, number>>({ explore: 0, saved: 0 });
  const scrollOnSwitch = useRef(false);
  const exploreButtonRef = useRef<HTMLButtonElement>(null);
  const exploreSearchRef = useRef<HTMLInputElement>(null);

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
  const resumeEpisodeRef = useRef<HTMLButtonElement | null>(null);
  const focusedResumeRef = useRef(false);
  const deleteDialog = useConfirmDialog<MediaItem>();

  useEffect(() => {
    const button = resumeEpisodeRef.current;
    if (!button || focusedResumeRef.current) return;
    focusedResumeRef.current = true;
    button.scrollIntoView({ block: 'center' });
    button.focus({ preventScroll: true });
  }, [focusedItem, resume.target]);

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
      if (item.id === focusedItem) {
        setRemovedTarget(true);
        resume.setTarget(null);
      }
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
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  function switchView(nextView: ViewMode) {
    if (nextView === viewMode) return;
    viewPositions.current[viewMode] = window.scrollY;
    scrollOnSwitch.current = true;
    stopPreview();
    setViewMode(nextView);
  }

  function reloadCatalog() {
    stopPreview();
    setReloadNonce((value) => value + 1);
  }

  useLayoutEffect(() => {
    if (!scrollOnSwitch.current) return;
    scrollOnSwitch.current = false;
    window.scrollTo({ top: viewPositions.current[viewMode], behavior: 'instant' });
  }, [viewMode]);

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
    if (viewMode !== 'explore' || queryLength === 1) return;
    const controller = new AbortController();
    const timer = window.setTimeout(
      () => {
        const options = { limit: 12, signal: controller.signal };
        const promise =
          queryLength >= 2
            ? searchExternalMedia(exploreType, query, options)
            : discoverExternalMedia(exploreType, options);
        void promise.then(
          (items) => {
            if (!controller.signal.aborted)
              setLiveResult({ key: catalogKey, items, failed: false });
          },
          () => {
            if (!controller.signal.aborted)
              setLiveResult({ key: catalogKey, items: [], failed: true });
          },
        );
      },
      queryLength >= 2 ? 380 : 0,
    );

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    catalogKey,
    discoverExternalMedia,
    exploreType,
    query,
    queryLength,
    searchExternalMedia,
    viewMode,
  ]);

  const savedLookup = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of mediaItems) {
      if (item.externalSource) {
        map.set([item.type, item.externalSource.provider, item.externalSource.id].join('|'), item);
      }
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
    mediaFilter.query.trim().length > 0 ||
    mediaFilter.collectionId.trim().length > 0;

  async function saveOrUpdateFromLive(
    suggestion: MediaSearchSuggestion,
    targetStatus: MediaStatus,
    rating?: number,
  ) {
    const existing = savedLookup.get([suggestion.type, suggestion.source, suggestion.id].join('|'));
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
        externalSource: { provider: suggestion.source, id: suggestion.id },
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
      if (item.id === focusedItem) {
        resume.setTarget(
          outcome.data ?? {
            ...item,
            status: patch.status ?? item.status,
            rating: patch.rating === undefined ? item.rating : patch.rating,
            details: {
              ...item.details,
              currentEpisode:
                patch.currentEpisode === undefined
                  ? item.details.currentEpisode
                  : patch.currentEpisode,
            },
          },
        );
      }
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
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-5 focus:outline-none">
      <PageHeader
        title="Mídias"
        description="Encontre filmes, séries e músicas para acompanhar."
        className="border-0 pb-0"
      />
      <div
        role="group"
        aria-label="Modo de visualização"
        className="sticky top-16 z-20 flex gap-2 rounded-xl border border-border bg-card p-1.5 shadow-card"
      >
        <Button
          ref={exploreButtonRef}
          type="button"
          variant={viewMode === 'explore' ? 'secondary' : 'ghost'}
          aria-pressed={viewMode === 'explore'}
          onClick={() => switchView('explore')}
        >
          <Compass aria-hidden="true" className="h-4 w-4" />
          Explorar
        </Button>
        <Button
          type="button"
          variant={viewMode === 'saved' ? 'secondary' : 'ghost'}
          aria-pressed={viewMode === 'saved'}
          onClick={() => switchView('saved')}
        >
          <Bookmark aria-hidden="true" className="h-4 w-4" />
          Minha lista
        </Button>
      </div>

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
        <section aria-labelledby="catalog-heading" className={MEDIA_PANEL}>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 id="catalog-heading" className="sr-only">
              Catálogo de mídias
            </h2>
            <div className="relative w-full sm:max-w-md">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={exploreSearchRef}
                type="search"
                autoComplete="off"
                aria-label={SEARCH_PLACEHOLDER_BY_TYPE[exploreType]}
                placeholder={SEARCH_PLACEHOLDER_BY_TYPE[exploreType]}
                maxLength={200}
                value={exploreQuery}
                onChange={(event) => {
                  stopPreview();
                  setExploreQuery(event.target.value);
                }}
                className="h-11 pl-9 pr-12 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {exploreQuery ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Limpar busca"
                  onClick={() => {
                    exploreSearchRef.current?.focus();
                    stopPreview();
                    setExploreQuery('');
                  }}
                  className="absolute right-0.5 top-0.5 h-10 w-10"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <div className="flex gap-1">
              <div
                role="group"
                aria-label="Tipo de mídia do catálogo"
                className="flex flex-1 gap-1"
              >
                {(['movie', 'music', 'series'] as const).map((mediaType) => {
                  const active = exploreType === mediaType;
                  return (
                    <Button
                      key={mediaType}
                      type="button"
                      variant={active ? 'secondary' : 'ghost'}
                      aria-pressed={active}
                      onClick={() => {
                        stopPreview();
                        setExploreType(mediaType);
                      }}
                      className="flex-1 px-2.5 sm:flex-none sm:px-4"
                    >
                      {TYPE_PLURAL_LABELS[mediaType]}
                    </Button>
                  );
                })}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-10 w-10 shrink-0 aria-disabled:opacity-50"
                aria-label="Atualizar catálogo"
                aria-disabled={queryLength === 1 || !currentResult || currentResult.failed}
                onClick={() => {
                  if (queryLength !== 1 && currentResult && !currentResult.failed) reloadCatalog();
                }}
              >
                <RefreshCw aria-hidden="true" className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {queryLength === 1 ? (
            <p role="status" className="text-sm text-muted-foreground">
              Digite pelo menos 2 caracteres para buscar.
            </p>
          ) : !currentResult ? (
            <div className={MEDIA_GRID}>
              <MediaGridSkeleton label="Carregando catálogo" type={exploreType} />
            </div>
          ) : currentResult.failed ? (
            <Alert tone="error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{MEDIA_CATALOG_UNAVAILABLE}</span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    exploreSearchRef.current?.focus({ preventScroll: true });
                    reloadCatalog();
                  }}
                >
                  <RefreshCw aria-hidden="true" className="h-4 w-4" />
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : currentResult.items.length === 0 ? (
            <EmptyState
              icon={Clapperboard}
              title={query ? 'Nenhum resultado' : 'Nenhum título disponível'}
              description={
                query
                  ? 'Tente outro termo ou tipo de mídia.'
                  : 'Busque por um título ou escolha outro tipo de mídia.'
              }
              action={
                query ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      exploreSearchRef.current?.focus();
                      setExploreQuery('');
                    }}
                  >
                    Ver catálogo
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className={MEDIA_GRID}>
              {currentResult.items.map((item) => {
                const saved = savedLookup.get([item.type, item.source, item.id].join('|'));
                const isPlaying = playingId === item.id;
                const tone = saved ? getStatusTone(saved.status) : null;

                return (
                  <Card key={item.id} interactive className={MEDIA_CARD}>
                    <MediaCardHeader
                      type={item.type}
                      title={item.title}
                      creator={item.creator}
                      coverUrl={item.coverUrl}
                    >
                      <p className="text-xs text-muted-foreground">
                        Fonte: {MEDIA_SEARCH_SOURCE_LABELS[item.source]}
                      </p>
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
                      {saved && tone ? (
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                            {STATUS_LABELS[saved.status]}
                          </Badge>
                          <ItemSyncBadge state={getItemSyncState('media', saved.id)} />
                        </div>
                      ) : null}
                    </MediaCardHeader>

                    <CardContent className="space-y-2 px-3 pb-3 sm:px-5 sm:pb-5">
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
                        <div className="space-y-0.5 text-xs text-muted-foreground">
                          {item.source !== 'tmdb' ? (
                            <p className="font-medium">Sinopse no idioma da fonte</p>
                          ) : null}
                          <p className="line-clamp-2 break-words leading-relaxed sm:line-clamp-3">
                            {item.description}
                          </p>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                        {item.previewUrl ? (
                          <Button
                            type="button"
                            size="sm"
                            className="min-h-10"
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
                        <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
                          {!saved ? (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-10"
                                variant="outline"
                                onClick={() => void saveOrUpdateFromLive(item, 'planned')}
                              >
                                <Bookmark className="h-3.5 w-3.5" />
                                {item.type === 'music' ? 'Quero ouvir' : 'Quero ver'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-10"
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
                                  className="min-h-10"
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
                                className="h-10 w-10 text-muted-foreground hover:bg-destructive-subtle hover:text-destructive-foreground"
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
            </div>
          )}
        </section>
      ) : (
        <section aria-labelledby="saved-media-heading" className={MEDIA_PANEL}>
          <h2 id="saved-media-heading" className="sr-only">
            Minha lista de mídias
          </h2>

          {!focusedItem ? (
            <Collapsible className="rounded-xl border border-border bg-card">
              <CollapsibleTrigger asChild>
                <Button
                  variant="ghost"
                  size="bare"
                  className="group w-full justify-between gap-3 px-4 py-3 text-left text-foreground sm:px-5"
                >
                  Adicionar mídia manualmente
                  <ChevronDown
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180"
                  />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent
                forceMount
                className="border-t border-border px-4 py-4 data-[state=closed]:hidden sm:px-5 sm:pb-5"
              >
                <form
                  className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_auto]"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const fields = new FormData(form);
                    const parsed = createMediaItemSchema.safeParse({
                      title: fields.get('title'),
                      type: fields.get('type'),
                    });
                    if (!parsed.success) {
                      setFeedback({
                        tone: 'error',
                        message: 'Informe o título e o tipo da mídia.',
                      });
                      return;
                    }
                    try {
                      const saved = await addMediaItem(parsed.data);
                      form.reset();
                      setFeedback({
                        tone: 'success',
                        message:
                          saved.status === 'queued'
                            ? 'Mídia na fila de sincronização.'
                            : 'Mídia adicionada.',
                      });
                    } catch (error) {
                      setFeedback({
                        tone: 'error',
                        message: extractApiErrorMessage(
                          error,
                          'Não foi possível adicionar a mídia.',
                        ),
                      });
                    }
                  }}
                >
                  <Field>
                    <Label htmlFor="new-media-title">Título</Label>
                    <Input id="new-media-title" name="title" required maxLength={200} />
                  </Field>
                  <Field>
                    <Label htmlFor="new-media-type">Tipo</Label>
                    <NativeSelect id="new-media-type" name="type">
                      <NativeSelectOption value="movie">Filme</NativeSelectOption>
                      <NativeSelectOption value="series">Série</NativeSelectOption>
                      <NativeSelectOption value="music">Música</NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Button type="submit" size="sm" className="h-10">
                    Adicionar
                  </Button>
                </form>
              </CollapsibleContent>
            </Collapsible>
          ) : null}
          {focusedItem ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/media?saved=1">Ver lista completa</Link>
            </Button>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-md">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  aria-label="Buscar na minha lista"
                  placeholder="Buscar na minha lista"
                  value={savedSearchInput}
                  onChange={(e) => setSavedSearchInput(e.target.value)}
                  className="h-11 pl-9"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:w-auto">
                <NativeSelect
                  aria-label="Filtrar minha lista por tipo"
                  value={mediaFilter.type}
                  onChange={(event) =>
                    setMediaFilter({ type: event.target.value as typeof mediaFilter.type })
                  }
                >
                  {(['all', 'movie', 'music', 'series'] as const).map((type) => (
                    <NativeSelectOption key={type} value={type}>
                      {type === 'all' ? 'Todos os tipos' : TYPE_PLURAL_LABELS[type]}
                      {savedTypeCounts[type] !== null ? ` (${savedTypeCounts[type]})` : ''}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <NativeSelect
                  aria-label="Filtrar minha lista por status"
                  value={mediaFilter.status}
                  onChange={(event) =>
                    setMediaFilter({ status: event.target.value as typeof mediaFilter.status })
                  }
                >
                  <NativeSelectOption value="all">Todos os status</NativeSelectOption>
                  {Object.entries(STATUS_LABELS).map(([status, label]) => (
                    <NativeSelectOption key={status} value={status}>
                      {label}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <NativeSelect
                  aria-label="Filtrar mídias por estante"
                  value={mediaFilter.collectionId}
                  onChange={(event) => setMediaFilter({ collectionId: event.target.value })}
                >
                  <NativeSelectOption value="">Todas as estantes</NativeSelectOption>
                  {collections
                    .filter(
                      (col) =>
                        col.allowedTypes.length === 0 || col.allowedTypes.some((t) => t !== 'book'),
                    )
                    .map((col) => (
                      <NativeSelectOption key={col.id} value={col.id}>
                        {col.name}
                        {col.status === 'archived' ? ' (Arquivada)' : ''} ({col.itemCount})
                      </NativeSelectOption>
                    ))}
                </NativeSelect>
              </div>
            </div>
          )}

          {mediaError ? (
            <Alert tone="error">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>{mediaError}</span>
                <Button
                  type="button"
                  variant="outline"
                  onClick={focusedItem ? resume.retry : retryMedia}
                >
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : null}

          <div className={MEDIA_GRID}>
            {(focusedItem && removedTarget) ||
            (mediaError && mediaItems.length === 0) ? null : mediaLoading &&
              mediaItems.length === 0 ? (
              <MediaGridSkeleton label="Carregando minha lista" type={mediaFilter.type} />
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
                          setMediaFilter({
                            type: 'all',
                            status: 'all',
                            query: '',
                            collectionId: '',
                          });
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
                  description="Salve filmes, músicas e séries enquanto explora o catálogo."
                  className="md:col-span-2"
                  action={
                    <Button
                      onClick={() => {
                        exploreButtonRef.current?.focus({ preventScroll: true });
                        switchView('explore');
                      }}
                    >
                      <Compass aria-hidden="true" className="h-4 w-4" />
                      Explorar catálogo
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
                        setMediaFilter({ type: 'all', status: 'all', query: '', collectionId: '' });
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
                const nextEp = totalEp > 0 ? Math.min(totalEp, currEp + 1) : currEp + 1;
                const seriesPct =
                  totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : 0;
                const tone = getStatusTone(item.status);

                return (
                  <Card key={item.id} interactive className={MEDIA_CARD}>
                    <MediaCardHeader
                      type={item.type}
                      title={item.title}
                      creator={item.details.creator}
                      coverUrl={item.coverUrl}
                    >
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
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                          {STATUS_LABELS[item.status]}
                        </Badge>
                        <ItemSyncBadge state={getItemSyncState('media', item.id)} />
                      </div>
                    </MediaCardHeader>

                    <CardContent className="space-y-3 px-3 pb-3 sm:px-5 sm:pb-5">
                      {focusedItem ? (
                        <form
                          className="space-y-3"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const fields = new FormData(event.currentTarget);
                            const season = fields.get('season');
                            const episode = fields.get('episode');
                            void runQuickMediaUpdate(
                              item,
                              {
                                title: String(fields.get('title')).trim(),
                                notes: String(fields.get('notes')),
                                status: fields.get('status') as MediaStatus,
                                tags: String(fields.get('tags'))
                                  .split(',')
                                  .map((tag) => tag.trim())
                                  .filter(Boolean),
                                ...(season !== null && episode !== null
                                  ? {
                                      seriesProgress:
                                        season === '' || episode === ''
                                          ? null
                                          : { season: Number(season), episode: Number(episode) },
                                    }
                                  : {}),
                              },
                              'Detalhes atualizados',
                            );
                          }}
                        >
                          <Field>
                            <Label htmlFor={`media-title-${item.id}`}>Título</Label>
                            <Input
                              id={`media-title-${item.id}`}
                              name="title"
                              defaultValue={item.title}
                              required
                              maxLength={200}
                            />
                          </Field>
                          <Field>
                            <Label htmlFor={`media-tags-${item.id}`}>
                              Tags separadas por vírgula
                            </Label>
                            <Input
                              id={`media-tags-${item.id}`}
                              name="tags"
                              defaultValue={item.tags.join(', ')}
                            />
                          </Field>
                          <Field>
                            <Label htmlFor={`media-notes-${item.id}`}>Notas</Label>
                            <Textarea
                              id={`media-notes-${item.id}`}
                              name="notes"
                              defaultValue={item.notes}
                              maxLength={5000}
                            />
                          </Field>
                          <Field>
                            <Label htmlFor={`media-status-${item.id}`}>Status</Label>
                            <NativeSelect
                              id={`media-status-${item.id}`}
                              name="status"
                              defaultValue={item.status}
                            >
                              {(Object.keys(STATUS_LABELS) as MediaStatus[]).map((status) => (
                                <NativeSelectOption key={status} value={status}>
                                  {STATUS_LABELS[status]}
                                </NativeSelectOption>
                              ))}
                            </NativeSelect>
                          </Field>
                          {item.type === 'series' ? (
                            <div className="grid grid-cols-2 gap-2">
                              <Field>
                                <Label htmlFor={`media-season-${item.id}`}>Temporada</Label>
                                <Input
                                  id={`media-season-${item.id}`}
                                  name="season"
                                  type="number"
                                  min={0}
                                  max={5000}
                                  defaultValue={item.details.seriesProgress?.season}
                                />
                              </Field>
                              <Field>
                                <Label htmlFor={`media-episode-${item.id}`}>Episódio</Label>
                                <Input
                                  id={`media-episode-${item.id}`}
                                  name="episode"
                                  type="number"
                                  min={1}
                                  max={5000}
                                  defaultValue={item.details.seriesProgress?.episode}
                                />
                              </Field>
                            </div>
                          ) : null}
                          <Button type="submit" size="sm">
                            Salvar detalhes
                          </Button>
                        </form>
                      ) : (
                        <Button asChild variant="outline" size="sm">
                          <Link href={'/media?item=' + encodeURIComponent(item.id)}>
                            Ver detalhes
                          </Link>
                        </Button>
                      )}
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
                            label={`Progresso em ${item.title}`}
                            valueText={`Episódio ${currEp} de ${totalEp} (${seriesPct}%)`}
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

                      <ItemCollectionsPicker
                        itemId={item.id}
                        itemTitle={item.title}
                        itemType={item.type}
                        collectionIds={item.collectionIds}
                        onFeedback={setFeedback}
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                        <StarRating
                          value={item.rating ?? null}
                          onChange={(next) =>
                            void runQuickMediaUpdate(
                              item,
                              { rating: next },
                              next === null ? 'Remoção de avaliação' : 'Avaliação',
                            )
                          }
                          label={`Avaliação de ${item.title}`}
                          clearStyle="icon"
                        />

                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.type === 'series' && item.status !== 'completed' ? (
                            <Button
                              ref={focusedItem ? resumeEpisodeRef : undefined}
                              size="sm"
                              variant="outline"
                              onClick={() => {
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
                              {focusedItem && (totalEp === 0 || currEp < totalEp)
                                ? `Marcar episódio ${nextEp} como assistido`
                                : '+1 episódio'}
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
          </div>

          {!focusedItem && mediaItems.length > 0 ? (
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
        </section>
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
