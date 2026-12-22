'use client';

import { MEDIA_CATALOG_UNAVAILABLE } from '@bookself/api-client';
import {
  buildCreateMediaInputFromSuggestion,
  buildDeleteMediaCopy,
  type CatalogMediaType,
  computeMediaTypeCounts,
  computeNextEpisodeUpdate,
  createMediaItemSchema,
  extractApiErrorMessage,
  formatSeriesPosition,
  getExternalMediaKey,
  getStatusTone,
  MEDIA_SEARCH_SOURCE_LABELS,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeMediaSuggestions,
  pickWatchingNowSeries,
  resolveDiscoverRecommendationContext,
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
  LayoutGrid,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Star,
  Trash2,
  Tv,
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
import { ItemCollectionsPicker } from '@/components/item-collections-picker';
import { ItemSyncBadge } from '@/components/item-sync-badge';
import { RecommendedDiscoveriesStrip } from '@/components/media/recommended-discoveries-strip';
import { WatchingNowHero } from '@/components/media/watching-now-hero';
import { MediaCover, type MediaCoverProps } from '@/components/media-cover';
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
import { PageSkeleton } from '@/components/ui/page-skeleton';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { StarRating } from '@/components/ui/star-rating';
import { Textarea } from '@/components/ui/textarea';
import { type MediaItem, useBookself } from '@/lib/bookself-provider';
import { readResumeMedia, useResumeTarget } from '@/lib/use-resume-target';
import { cn } from '@/lib/utils';

type ViewMode = 'saved' | 'explore';
type ExploreTypeFilter = 'all' | CatalogMediaType;

const TYPE_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  music: 'Música',
  series: 'Série',
};

const EXPLORE_TYPE_CHIPS: ReadonlyArray<{
  value: ExploreTypeFilter;
  label: string;
}> = [
  { value: 'all', label: 'Todos' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
  { value: 'music', label: 'Músicas' },
];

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

const SEARCH_PLACEHOLDER_BY_TYPE: Record<ExploreTypeFilter, string> = {
  all: 'Buscar filmes, séries e músicas no catálogo',
  movie: 'Buscar filmes no catálogo',
  series: 'Buscar séries no catálogo',
  music: 'Buscar álbuns e faixas no catálogo',
};

type CatalogResult = {
  key: string;
  items: MediaSearchSuggestion[];
  counts: Record<ExploreTypeFilter, number | null>;
  failed: boolean;
  pendingTypes: CatalogMediaType[];
};

const MEDIA_GRID = 'grid gap-4 md:grid-cols-2 xl:gap-5';
const MEDIA_CARD = 'flex min-w-0 flex-col justify-between';
const MEDIA_PANEL = 'space-y-4 [&_:is(button,input,select)]:scroll-my-32';

function TypeIcon({ type, className }: { type: ExploreTypeFilter; className?: string }) {
  if (type === 'movie') return <Film aria-hidden="true" className={className} />;
  if (type === 'series') return <Tv aria-hidden="true" className={className} />;
  if (type === 'music') return <Music aria-hidden="true" className={className} />;
  return <LayoutGrid aria-hidden="true" className={className} />;
}

function MediaCardHeader({
  children,
  ...cover
}: Pick<MediaCoverProps, 'type' | 'title' | 'creator' | 'coverUrl' | 'priority'> & {
  children: ReactNode;
}) {
  return (
    <CardHeader className="pb-3 sm:pb-4">
      <div className="flex items-start gap-3.5">
        <MediaCover {...cover} size="md" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <CardTitle className="line-clamp-2 break-words text-base font-semibold leading-snug">
            {cover.title}
          </CardTitle>
          {cover.creator ? (
            <CardDescription className="truncate break-words">{cover.creator}</CardDescription>
          ) : null}
          {children}
        </div>
      </div>
    </CardHeader>
  );
}

function MediaGridSkeleton({ label, type }: { label: string; type: ExploreTypeFilter }) {
  return (
    <>
      <p role="status" className="sr-only">
        {label}
      </p>
      {[0, 1, 2, 3].map((slot) => (
        <Card key={slot} aria-hidden="true">
          <CardHeader className="pb-3 sm:pb-4">
            <div className="flex items-start gap-3.5">
              <Skeleton
                className={cn(
                  'shrink-0',
                  type === 'music' ? 'h-20 w-20 rounded-xl' : 'h-[120px] w-[80px] rounded-lg',
                )}
              />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton className="h-5 w-3/4" />
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pb-4 sm:px-6 sm:pb-6">
            <Skeleton className="h-9 w-1/2" />
          </CardContent>
        </Card>
      ))}
    </>
  );
}

export default function MediaPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="media" label="Carregando mídias…" />}>
      <MediaRoute />
    </Suspense>
  );
}

function MediaRoute() {
  const params = useSearchParams();
  const itemId = params.get('item');
  const exploreRequested = params.get('mode') === 'explore' || params.has('explore');
  const savedRequested = Boolean(itemId) || params.has('saved');
  const initialViewMode: ViewMode = savedRequested
    ? 'saved'
    : exploreRequested
      ? 'explore'
      : 'saved';
  return (
    <MediaLibrary
      key={JSON.stringify([itemId, initialViewMode])}
      itemId={itemId}
      initialViewMode={initialViewMode}
    />
  );
}

function MediaLibrary({
  itemId,
  initialViewMode,
}: {
  itemId: string | null;
  initialViewMode: ViewMode;
}) {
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

  const [viewMode, setViewMode] = useState<ViewMode>(initialViewMode);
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

  const [exploreType, setExploreType] = useState<ExploreTypeFilter>('all');
  const [exploreQuery, setExploreQuery] = useState('');
  const [liveResult, setLiveResult] = useState<CatalogResult | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const lastConsumedReloadNonceRef = useRef(0);
  const query = exploreQuery.trim();
  const queryLength = [...query].length;
  const catalogKey = JSON.stringify([exploreType, query, reloadNonce]);
  const currentResult = liveResult?.key === catalogKey ? liveResult : null;
  const viewPositions = useRef<Record<ViewMode, number>>({ saved: 0, explore: 0 });
  const scrollOnSwitch = useRef(false);
  const exploreButtonRef = useRef<HTMLButtonElement>(null);
  const savedButtonRef = useRef<HTMLButtonElement>(null);
  const unifiedSearchRef = useRef<HTMLInputElement>(null);

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualType, setManualType] = useState<CatalogMediaType>('movie');
  const [manualCreator, setManualCreator] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualTotalEpisodes, setManualTotalEpisodes] = useState('');
  const [manualPending, setManualPending] = useState(false);

  const [advancingId, setAdvancingId] = useState<string | null>(null);
  const [savingLiveId, setSavingLiveId] = useState<string | null>(null);
  const [editingPositionId, setEditingPositionId] = useState<string | null>(null);
  const [positionSeason, setPositionSeason] = useState('1');
  const [positionEpisode, setPositionEpisode] = useState('1');

  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [savedSearchInput, setSavedSearchInput] = useState(mediaFilter.query);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    message: string;
    retry?: () => Promise<void>;
  } | null>(null);
  const [retryPending, setRetryPending] = useState(false);

  const [discoveryOverride, setDiscoveryOverride] = useState<CatalogMediaType | null>(null);
  const [discoveryCache, setDiscoveryCache] = useState<
    Partial<Record<CatalogMediaType, MediaSearchSuggestion[]>>
  >({});
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState(false);
  const [discoveryNonce, setDiscoveryNonce] = useState(0);
  const lastConsumedDiscoveryNonceRef = useRef(0);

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
    const bypassCache = reloadNonce > lastConsumedReloadNonceRef.current;
    const timer = window.setTimeout(
      () => {
        if (exploreType === 'all') {
          const types: readonly CatalogMediaType[] = ['movie', 'series', 'music'];
          const byType = new Map<CatalogMediaType, MediaSearchSuggestion[]>();
          const counts: Record<ExploreTypeFilter, number | null> = {
            all: 0,
            movie: null,
            series: null,
            music: null,
          };
          const remaining = new Set<CatalogMediaType>(types);
          let succeeded = 0;

          types.forEach((type) => {
            const isSearch = queryLength >= 2;
            const options = {
              limit: isSearch ? 4 : 12,
              signal: controller.signal,
              ...(bypassCache ? { bypassCache: true } : {}),
            };
            const promise = isSearch
              ? searchExternalMedia(type, query, options)
              : discoverExternalMedia(type, options);

            void promise.then(
              (items) => {
                if (controller.signal.aborted) return;
                remaining.delete(type);
                if (remaining.size === 0) {
                  lastConsumedReloadNonceRef.current = reloadNonce;
                }
                succeeded += 1;
                const sliced = isSearch ? items : items.slice(0, 4);
                byType.set(type, sliced);
                counts[type] = sliced.length;

                const orderedLists = types
                  .map((entry) => byType.get(entry))
                  .filter((list): list is MediaSearchSuggestion[] => list !== undefined);
                const merged = mergeMediaSuggestions(orderedLists, 12);
                setLiveResult({
                  key: catalogKey,
                  items: merged,
                  counts: { ...counts, all: merged.length },
                  failed: false,
                  pendingTypes: [...remaining],
                });
              },
              () => {
                if (controller.signal.aborted) return;
                remaining.delete(type);
                if (remaining.size === 0) {
                  lastConsumedReloadNonceRef.current = reloadNonce;
                }
                if (remaining.size === 0 && succeeded === 0) {
                  setLiveResult({
                    key: catalogKey,
                    items: [],
                    counts: { all: null, movie: null, series: null, music: null },
                    failed: true,
                    pendingTypes: [],
                  });
                  return;
                }
                if (succeeded > 0) {
                  const orderedLists = types
                    .map((entry) => byType.get(entry))
                    .filter((list): list is MediaSearchSuggestion[] => list !== undefined);
                  const merged = mergeMediaSuggestions(orderedLists, 12);
                  setLiveResult({
                    key: catalogKey,
                    items: merged,
                    counts: { ...counts, all: merged.length },
                    failed: false,
                    pendingTypes: [...remaining],
                  });
                }
              },
            );
          });
          return;
        }

        const options = {
          limit: 12,
          signal: controller.signal,
          ...(bypassCache ? { bypassCache: true } : {}),
        };
        const promise =
          queryLength >= 2
            ? searchExternalMedia(exploreType, query, options)
            : discoverExternalMedia(exploreType, options);

        void promise.then(
          (items) => {
            if (controller.signal.aborted) return;
            lastConsumedReloadNonceRef.current = reloadNonce;
            const counts: Record<ExploreTypeFilter, number | null> = {
              all: null,
              movie: exploreType === 'movie' ? items.length : null,
              series: exploreType === 'series' ? items.length : null,
              music: exploreType === 'music' ? items.length : null,
            };
            setLiveResult({
              key: catalogKey,
              items,
              counts,
              failed: false,
              pendingTypes: [],
            });
          },
          () => {
            if (controller.signal.aborted) return;
            lastConsumedReloadNonceRef.current = reloadNonce;
            setLiveResult({
              key: catalogKey,
              items: [],
              counts: { all: null, movie: null, series: null, music: null },
              failed: true,
              pendingTypes: [],
            });
          },
        );
      },
      queryLength >= 2 ? 280 : 0,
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
    reloadNonce,
    searchExternalMedia,
    viewMode,
  ]);

  const savedLookup = useMemo(() => {
    const map = new Map<string, MediaItem>();
    for (const item of libraryItems) {
      if (item.externalSource) {
        map.set(
          getExternalMediaKey(item.type, item.externalSource.provider, item.externalSource.id),
          item,
        );
      }
    }
    return map;
  }, [libraryItems]);

  const savedTypeCounts = useMemo(
    () => computeMediaTypeCounts(libraryItems, mediaSummary, mediaFilter, libraryHasMore),
    [libraryHasMore, libraryItems, mediaFilter, mediaSummary],
  );

  const watchingNowSeries = useMemo(() => pickWatchingNowSeries(libraryItems), [libraryItems]);

  const totalCount = mediaSummary?.total ?? libraryItems.length;
  const inProgressCount =
    mediaSummary?.inProgress ?? libraryItems.filter((item) => item.status === 'in_progress').length;
  const completedCount =
    mediaSummary?.completed ?? libraryItems.filter((item) => item.status === 'completed').length;

  const hasSavedFilter =
    mediaFilter.type !== 'all' ||
    mediaFilter.status !== 'all' ||
    mediaFilter.query.trim().length > 0 ||
    mediaFilter.collectionId.trim().length > 0;

  const discoverContext = useMemo(
    () =>
      resolveDiscoverRecommendationContext(
        libraryItems,
        discoveryOverride ?? mediaFilter.type,
        mediaSummary,
      ),
    [discoveryOverride, libraryItems, mediaFilter.type, mediaSummary],
  );

  const activeDiscoveryType = discoveryOverride ?? discoverContext.mediaType;
  const cachedDiscoveries = discoveryCache[activeDiscoveryType] ?? null;

  useEffect(() => {
    if (viewMode !== 'saved' || focusedItem || cachedDiscoveries !== null) return;
    const controller = new AbortController();
    const bypassCache = discoveryNonce > lastConsumedDiscoveryNonceRef.current;
    setDiscoveryLoading(true);
    setDiscoveryError(false);
    void discoverExternalMedia(activeDiscoveryType, {
      limit: 12,
      signal: controller.signal,
      ...(bypassCache ? { bypassCache: true } : {}),
    }).then(
      (items) => {
        if (controller.signal.aborted) return;
        lastConsumedDiscoveryNonceRef.current = discoveryNonce;
        setDiscoveryCache((prev) => ({ ...prev, [activeDiscoveryType]: items }));
        setDiscoveryLoading(false);
      },
      () => {
        if (controller.signal.aborted) return;
        lastConsumedDiscoveryNonceRef.current = discoveryNonce;
        setDiscoveryError(true);
        setDiscoveryLoading(false);
      },
    );
    return () => controller.abort();
  }, [
    activeDiscoveryType,
    cachedDiscoveries,
    discoverExternalMedia,
    discoveryNonce,
    focusedItem,
    viewMode,
  ]);

  async function saveOrUpdateFromLive(
    suggestion: MediaSearchSuggestion,
    targetStatus: MediaStatus,
    rating?: number,
  ) {
    const existing = savedLookup.get(
      getExternalMediaKey(suggestion.type, suggestion.source, suggestion.id),
    );
    setSavingLiveId(suggestion.id);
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
              : `"${suggestion.title}" atualizado na sua lista.`,
        });
        return;
      }

      const parsed = buildCreateMediaInputFromSuggestion(suggestion, targetStatus);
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
    } finally {
      setSavingLiveId((current) => (current === suggestion.id ? null : current));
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
              seriesProgress:
                patch.seriesProgress !== undefined
                  ? patch.seriesProgress
                  : patch.currentEpisode !== undefined
                    ? null
                    : (item.details.seriesProgress ?? null),
            },
          },
        );
      }
      setFeedback({
        tone: outcome.status === 'queued' ? 'warning' : 'success',
        message:
          outcome.status === 'queued'
            ? `${successLabel} de "${item.title}" salvo na fila pendente.`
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

  async function handleAdvanceEpisode(item: MediaItem) {
    if (advancingId) return;
    const next = computeNextEpisodeUpdate(item);
    if (!next) return;
    setAdvancingId(item.id);
    try {
      await runQuickMediaUpdate(
        item,
        next.patch,
        next.completed ? `Conclusão (${next.displayLabel})` : `Avanço (${next.displayLabel})`,
      );
    } finally {
      setAdvancingId((current) => (current === item.id ? null : current));
    }
  }

  async function handleCreateManualMedia(event: React.FormEvent) {
    event.preventDefault();
    const yearValue = manualYear.trim() ? Number(manualYear.trim()) : null;
    const totalEpisodesValue =
      manualType === 'series' && manualTotalEpisodes.trim()
        ? Number(manualTotalEpisodes.trim())
        : null;

    const parsed = createMediaItemSchema.safeParse({
      title: manualTitle,
      type: manualType,
      creator: manualCreator.trim() || null,
      releaseYear: yearValue,
      totalEpisodes: totalEpisodesValue,
      currentEpisode: manualType === 'series' && totalEpisodesValue ? 0 : null,
      status: 'planned',
    });

    if (!parsed.success) {
      setFeedback({
        tone: 'error',
        message: parsed.error.issues[0]?.message ?? 'Confira os dados da mídia.',
      });
      return;
    }

    setManualPending(true);
    try {
      const saved = await addMediaItem(parsed.data);
      setManualTitle('');
      setManualCreator('');
      setManualYear('');
      setManualTotalEpisodes('');
      setShowManualForm(false);
      setFeedback({
        tone: saved.status === 'queued' ? 'warning' : 'success',
        message:
          saved.status === 'queued'
            ? `"${parsed.data.title}" salvo na fila de sincronização.`
            : `"${parsed.data.title}" adicionado à sua lista.`,
      });
    } catch (error) {
      setFeedback({
        tone: 'error',
        message: extractApiErrorMessage(error, 'Não foi possível adicionar a mídia.'),
      });
    } finally {
      setManualPending(false);
    }
  }

  const activeTypeFilter: ExploreTypeFilter = viewMode === 'saved' ? mediaFilter.type : exploreType;
  const activeTypeCounts =
    viewMode === 'saved'
      ? savedTypeCounts
      : (currentResult?.counts ?? { all: null, movie: null, series: null, music: null });

  const searchValue = viewMode === 'saved' ? savedSearchInput : exploreQuery;

  return (
    <div ref={pageFallbackFocusRef} tabIndex={-1} className="space-y-5 focus:outline-none">
      <PageHeader
        title="Mídias"
        description={`${totalCount} ${totalCount === 1 ? 'item' : 'itens'} · ${inProgressCount} em andamento · ${completedCount} concluídos`}
        className="border-0 pb-0"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Modo de visualização"
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-surface-subtle p-1"
            >
              <Button
                ref={savedButtonRef}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={viewMode === 'saved'}
                onClick={() => switchView('saved')}
                className={cn(
                  'min-h-8 gap-1.5 rounded-md border px-3 text-xs font-medium',
                  viewMode === 'saved'
                    ? 'border-border bg-card text-foreground hover:bg-card hover:text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Bookmark aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Minha Lista</span>
                <span className="font-metric text-[11px] text-muted-foreground">{totalCount}</span>
              </Button>
              <Button
                ref={exploreButtonRef}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={viewMode === 'explore'}
                onClick={() => switchView('explore')}
                className={cn(
                  'min-h-8 gap-1.5 rounded-md border px-3 text-xs font-medium',
                  viewMode === 'explore'
                    ? 'border-border bg-card text-foreground hover:bg-card hover:text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                <Compass aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Explorar</span>
              </Button>
            </div>

            {!focusedItem ? (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (viewMode !== 'saved') {
                    switchView('saved');
                  }
                  setShowManualForm(true);
                }}
              >
                <Plus aria-hidden="true" className="h-4 w-4" />
                Adicionar
              </Button>
            ) : null}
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

      {viewMode === 'saved' && !focusedItem && watchingNowSeries.length > 0 ? (
        <WatchingNowHero
          seriesList={watchingNowSeries}
          advancingId={advancingId}
          onAdvanceEpisode={handleAdvanceEpisode}
        />
      ) : null}

      <Dialog
        open={showManualForm}
        onOpenChange={(next) => {
          if (manualPending && !next) return;
          setShowManualForm(next);
        }}
      >
        <DialogContent
          className="max-w-lg"
          closeDisabled={manualPending}
          onInteractOutside={(event) => {
            if (manualPending) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (manualPending) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Adicionar mídia</DialogTitle>
            <DialogDescription>
              Cadastre um filme, série ou álbum manualmente na sua lista pessoal.
            </DialogDescription>
          </DialogHeader>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={handleCreateManualMedia}>
            <Field>
              <Label htmlFor="new-media-title">Título</Label>
              <Input
                id="new-media-title"
                name="title"
                placeholder="Ex: Duna: Parte Dois"
                value={manualTitle}
                onChange={(e) => setManualTitle(e.target.value)}
                required
                maxLength={200}
              />
            </Field>
            <Field>
              <Label htmlFor="new-media-type">Tipo</Label>
              <Select
                name="type"
                value={manualType}
                onValueChange={(value) => setManualType(value as CatalogMediaType)}
              >
                <SelectTrigger id="new-media-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="movie">Filme</SelectItem>
                  <SelectItem value="series">Série</SelectItem>
                  <SelectItem value="music">Música / Álbum</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <Label htmlFor="new-media-creator">
                {manualType === 'music' ? 'Artista / Banda' : 'Diretor / Criador'}
              </Label>
              <Input
                id="new-media-creator"
                placeholder={manualType === 'music' ? 'Ex: Miles Davis' : 'Ex: Denis Villeneuve'}
                value={manualCreator}
                onChange={(e) => setManualCreator(e.target.value)}
                maxLength={200}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field>
                <Label htmlFor="new-media-year">Ano</Label>
                <Input
                  id="new-media-year"
                  type="number"
                  min={1000}
                  max={2100}
                  placeholder="2024"
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                />
              </Field>
              {manualType === 'series' ? (
                <Field>
                  <Label htmlFor="new-media-total-episodes">Episódios</Label>
                  <Input
                    id="new-media-total-episodes"
                    type="number"
                    min={1}
                    max={5000}
                    placeholder="10"
                    value={manualTotalEpisodes}
                    onChange={(e) => setManualTotalEpisodes(e.target.value)}
                  />
                </Field>
              ) : null}
            </div>
            <DialogFooter className="sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                disabled={manualPending}
                onClick={() => setShowManualForm(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={manualPending}>
                {manualPending ? 'Salvando…' : 'Adicionar mídia'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {!focusedItem ? (
        <div className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-md">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                ref={unifiedSearchRef}
                type="search"
                autoComplete="off"
                aria-label={
                  viewMode === 'saved'
                    ? 'Buscar na minha lista'
                    : SEARCH_PLACEHOLDER_BY_TYPE[exploreType]
                }
                placeholder={
                  viewMode === 'saved'
                    ? 'Buscar na minha lista por título, diretor ou álbum'
                    : SEARCH_PLACEHOLDER_BY_TYPE[exploreType]
                }
                maxLength={200}
                value={searchValue}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  if (viewMode === 'saved') {
                    setSavedSearchInput(nextValue);
                  } else {
                    stopPreview();
                    setExploreQuery(nextValue);
                  }
                }}
                className="h-10 pl-9 pr-11 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {searchValue ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Limpar busca"
                  onClick={() => {
                    unifiedSearchRef.current?.focus();
                    if (viewMode === 'saved') {
                      setSavedSearchInput('');
                    } else {
                      stopPreview();
                      setExploreQuery('');
                    }
                  }}
                  className="absolute right-0.5 top-0.5 h-9 w-9"
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </Button>
              ) : null}
            </div>

            {viewMode === 'saved' ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:w-auto">
                <Select
                  value={mediaFilter.status}
                  onValueChange={(value) =>
                    setMediaFilter({ status: value as typeof mediaFilter.status })
                  }
                >
                  <SelectTrigger
                    aria-label="Filtrar minha lista por status"
                    className="sm:min-w-[180px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos os status</SelectItem>
                    {Object.entries(STATUS_LABELS).map(([status, label]) => (
                      <SelectItem key={status} value={status}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={mediaFilter.collectionId || '__all__'}
                  onValueChange={(value) =>
                    setMediaFilter({ collectionId: value === '__all__' ? '' : value })
                  }
                >
                  <SelectTrigger
                    aria-label="Filtrar mídias por coleção"
                    className="sm:min-w-[180px]"
                  >
                    <SelectValue placeholder="Todas as coleções" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">Todas as coleções</SelectItem>
                    {collections
                      .filter(
                        (col) =>
                          col.allowedTypes.length === 0 ||
                          col.allowedTypes.some((t) => t !== 'book'),
                      )
                      .map((col) => (
                        <SelectItem key={col.id} value={col.id}>
                          {col.name}
                          {col.status === 'archived' ? ' (Arquivada)' : ''} ({col.itemCount})
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Atualizar catálogo"
                  disabled={
                    queryLength === 1 || !currentResult || currentResult.pendingTypes.length > 0
                  }
                  onClick={reloadCatalog}
                >
                  <RefreshCw
                    aria-hidden="true"
                    className={cn(
                      'h-3.5 w-3.5',
                      queryLength !== 1 &&
                        (!currentResult || currentResult.pendingTypes.length > 0) &&
                        'animate-spin',
                    )}
                  />
                  Atualizar catálogo
                </Button>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label="Filtrar por tipo de mídia"
            className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3"
          >
            {EXPLORE_TYPE_CHIPS.map((chip) => {
              const active = activeTypeFilter === chip.value;
              const count = activeTypeCounts[chip.value];
              return (
                <Button
                  key={chip.value}
                  type="button"
                  size="sm"
                  variant={active ? 'secondary' : 'ghost'}
                  aria-pressed={active}
                  onClick={() => {
                    if (viewMode === 'saved') {
                      setMediaFilter({ type: chip.value });
                    } else {
                      stopPreview();
                      setExploreType(chip.value);
                    }
                  }}
                  className={cn(
                    'font-metric min-h-9 gap-1.5',
                    active && 'font-medium text-foreground',
                  )}
                >
                  <TypeIcon type={chip.value} className="h-3.5 w-3.5" />
                  <span>{chip.label}</span>
                  {count !== null ? (
                    <span className="text-[11px] text-muted-foreground">{count}</span>
                  ) : null}
                </Button>
              );
            })}
          </div>
        </div>
      ) : null}

      {viewMode === 'explore' ? (
        <section aria-labelledby="catalog-heading" className={MEDIA_PANEL}>
          <h2 id="catalog-heading" className="sr-only">
            Catálogo de mídias
          </h2>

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
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span>{MEDIA_CATALOG_UNAVAILABLE}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={() => {
                    unifiedSearchRef.current?.focus({ preventScroll: true });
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
                    type="button"
                    variant="outline"
                    onClick={() => {
                      unifiedSearchRef.current?.focus();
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
              {currentResult.items.map((item, index) => {
                const saved = savedLookup.get(getExternalMediaKey(item.type, item.source, item.id));
                const isPlaying = playingId === item.id;
                const isSaving = savingLiveId === item.id;
                const tone = saved ? getStatusTone(saved.status) : null;

                return (
                  <Card key={item.id} interactive className={MEDIA_CARD}>
                    <MediaCardHeader
                      type={item.type}
                      title={item.title}
                      creator={item.creator}
                      coverUrl={item.coverUrl}
                      priority={index < 4}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-muted-foreground">
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                          {TYPE_LABELS[item.type]}
                        </Badge>
                        {item.kind === 'album' ? (
                          <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                            Álbum
                          </Badge>
                        ) : item.kind === 'song' ? (
                          <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                            Faixa
                          </Badge>
                        ) : null}
                        <span className="font-metric">
                          {MEDIA_SEARCH_SOURCE_LABELS[item.source]}
                        </span>
                        {item.releaseYear ? (
                          <span className="font-metric">{item.releaseYear}</span>
                        ) : null}
                        {item.runtimeMinutes ? (
                          <span className="font-metric">{item.runtimeMinutes} min</span>
                        ) : null}
                        {item.totalTracks ? (
                          <span className="font-metric">{item.totalTracks} faixas</span>
                        ) : null}
                        {item.externalRating ? (
                          <span className="font-metric inline-flex items-center gap-0.5 font-semibold text-warning">
                            <Star
                              aria-hidden="true"
                              className="h-3 w-3 fill-warning text-warning"
                            />
                            {item.externalRating.toFixed(1)}
                          </span>
                        ) : null}
                      </div>

                      {saved && tone ? (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                            {STATUS_LABELS[saved.status]}
                          </Badge>
                          <ItemSyncBadge state={getItemSyncState('media', saved.id)} />
                        </div>
                      ) : null}
                    </MediaCardHeader>

                    <CardContent className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
                      {item.genres.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {item.genres.map((genre) => (
                            <span
                              key={genre}
                              className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                            >
                              {genre}
                            </span>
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

                      {saved ? (
                        <ItemCollectionsPicker
                          itemId={saved.id}
                          itemTitle={saved.title}
                          itemType={saved.type}
                          collectionIds={saved.collectionIds}
                          triggerLabel="Coleção"
                          onFeedback={setFeedback}
                        />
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
                                <Pause aria-hidden="true" className="h-3.5 w-3.5" />
                                Pausar prévia
                              </>
                            ) : (
                              <>
                                <Play aria-hidden="true" className="h-3.5 w-3.5" />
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
                                variant="default"
                                disabled={isSaving}
                                onClick={() => void saveOrUpdateFromLive(item, 'planned')}
                              >
                                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                                {isSaving ? 'Salvando…' : 'Salvar na lista'}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                className="min-h-10"
                                variant="soft"
                                disabled={isSaving}
                                onClick={() => void saveOrUpdateFromLive(item, 'completed')}
                              >
                                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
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
                                  <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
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
              {currentResult.pendingTypes.length > 0 ? (
                <p
                  role="status"
                  aria-live="polite"
                  className="text-xs text-muted-foreground md:col-span-2"
                >
                  Carregando{' '}
                  {currentResult.pendingTypes
                    .map((t) => (t === 'movie' ? 'filmes' : t === 'series' ? 'séries' : 'músicas'))
                    .join(', ')}
                  …
                </p>
              ) : null}
            </div>
          )}
        </section>
      ) : (
        <section aria-labelledby="saved-media-heading" className={MEDIA_PANEL}>
          <h2 id="saved-media-heading" className="sr-only">
            Minha lista de mídias
          </h2>

          {focusedItem ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/media?saved=1">Ver lista completa</Link>
            </Button>
          ) : null}

          {mediaError && (mediaItems.length > 0 || focusedItem) ? (
            <Alert tone="error">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span>{mediaError}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="w-full shrink-0 sm:w-auto"
                  onClick={focusedItem ? resume.retry : retryMedia}
                >
                  Tentar novamente
                </Button>
              </div>
            </Alert>
          ) : null}

          <div className={MEDIA_GRID}>
            {focusedItem && (removedTarget || mediaError) ? null : mediaLoading &&
              mediaItems.length === 0 ? (
              <MediaGridSkeleton label="Carregando minha lista" type={mediaFilter.type} />
            ) : mediaError && mediaItems.length === 0 ? (
              <EmptyState
                icon={Clapperboard}
                title="Não foi possível carregar sua lista"
                description={mediaError}
                className="md:col-span-2"
                action={
                  <Button type="button" size="sm" variant="outline" onClick={retryMedia}>
                    <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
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
                        type="button"
                        size="sm"
                        disabled={mediaLoadingMore}
                        onClick={() => void loadMoreMedia()}
                      >
                        {mediaLoadingMore ? 'Buscando...' : 'Continuar busca'}
                      </Button>
                      <Button
                        type="button"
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
                  description="Salve sugestões das Descobertas recomendadas abaixo ou explore o catálogo completo."
                  className="md:col-span-2"
                  action={
                    <Button
                      type="button"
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
                  description="Ajuste a busca, o tipo ou explore o catálogo ao vivo com o mesmo termo."
                  className="md:col-span-2"
                  action={
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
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
                      {mediaFilter.query.trim().length >= 2 ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setExploreQuery(mediaFilter.query.trim());
                            setExploreType(mediaFilter.type);
                            switchView('explore');
                          }}
                        >
                          <Compass aria-hidden="true" className="h-3.5 w-3.5" />
                          Buscar &ldquo;{mediaFilter.query.trim()}&rdquo; em Explorar
                        </Button>
                      ) : null}
                    </div>
                  }
                />
              )
            ) : (
              mediaItems.map((item, index) => {
                const position = formatSeriesPosition(item.details);
                const nextEpisode = computeNextEpisodeUpdate(item);
                const tone = getStatusTone(item.status);
                const isEditingPos = editingPositionId === item.id;
                const isAdvancing = advancingId === item.id;

                return (
                  <Card key={item.id} interactive className={MEDIA_CARD}>
                    <MediaCardHeader
                      type={item.type}
                      title={item.title}
                      creator={item.details.creator}
                      coverUrl={item.coverUrl}
                      priority={index < 4}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <Badge variant={BADGE_VARIANT_BY_TONE[tone]}>
                          {STATUS_LABELS[item.status]}
                        </Badge>
                        <Badge variant="outline" className="text-[11px]">
                          {TYPE_LABELS[item.type]}
                        </Badge>
                        {item.type === 'series' && position.badge ? (
                          <Badge variant="secondary" className="font-metric text-[11px]">
                            {position.badge}
                          </Badge>
                        ) : null}
                        <ItemSyncBadge state={getItemSyncState('media', item.id)} />
                      </div>
                      <div className="font-metric flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        {item.details.releaseYear ? <span>{item.details.releaseYear}</span> : null}
                        {item.type === 'movie' && item.details.runtimeMinutes ? (
                          <span>{item.details.runtimeMinutes} min</span>
                        ) : null}
                        {item.type === 'music' && item.details.totalTracks ? (
                          <span>{item.details.totalTracks} faixas</span>
                        ) : null}
                      </div>
                    </MediaCardHeader>

                    <CardContent className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
                      {focusedItem ? (
                        <form
                          className="space-y-3 rounded-xl border border-border bg-surface-subtle/50 p-3.5"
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
                            <Select name="status" defaultValue={item.status}>
                              <SelectTrigger id={`media-status-${item.id}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {(Object.keys(STATUS_LABELS) as MediaStatus[]).map((status) => (
                                  <SelectItem key={status} value={status}>
                                    {STATUS_LABELS[status]}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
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
                      ) : null}

                      {item.type === 'series' &&
                      position.progressLabel !== null &&
                      position.percentage !== null ? (
                        <div className="space-y-1.5">
                          <div className="font-metric flex justify-between text-xs text-muted-foreground">
                            <span>{position.progressLabel}</span>
                            <span className="font-semibold text-foreground">
                              {position.percentage}%
                            </span>
                          </div>
                          <Progress
                            value={position.percentage}
                            label={`Progresso em ${item.title}`}
                            valueText={`${position.progressLabel} (${position.percentage}%)`}
                            size="sm"
                            tone="success"
                          />
                        </div>
                      ) : null}

                      {item.type === 'series' && isEditingPos && !focusedItem ? (
                        <form
                          className="space-y-2.5 rounded-xl border border-border bg-surface-subtle p-3"
                          onSubmit={(event) => {
                            event.preventDefault();
                            if (positionSeason.trim() === '' && positionEpisode.trim() === '') {
                              void runQuickMediaUpdate(
                                item,
                                { seriesProgress: null },
                                'Posição limpa',
                              );
                              setEditingPositionId(null);
                              return;
                            }
                            const season = Number(positionSeason);
                            const episode = Number(positionEpisode);
                            if (
                              !Number.isInteger(season) ||
                              season < 0 ||
                              season > 5000 ||
                              !Number.isInteger(episode) ||
                              episode < 1 ||
                              episode > 5000
                            ) {
                              setFeedback({
                                tone: 'error',
                                message: 'Informe temporada (0+) e episódio (1+) válidos.',
                              });
                              return;
                            }
                            void runQuickMediaUpdate(
                              item,
                              {
                                seriesProgress: { season, episode },
                                status: item.status === 'planned' ? 'in_progress' : item.status,
                              },
                              `Posição T${season} · E${episode}`,
                            );
                            setEditingPositionId(null);
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-foreground">
                              Atualizar temporada e episódio
                            </span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              aria-label={`Fechar editor de posição de ${item.title}`}
                              onClick={() => setEditingPositionId(null)}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <Field>
                              <Label htmlFor={`quick-season-${item.id}`}>Temporada</Label>
                              <Input
                                id={`quick-season-${item.id}`}
                                type="number"
                                min={0}
                                max={5000}
                                value={positionSeason}
                                onChange={(e) => setPositionSeason(e.target.value)}
                                className="h-9 bg-card text-xs"
                              />
                            </Field>
                            <Field>
                              <Label htmlFor={`quick-episode-${item.id}`}>Episódio</Label>
                              <Input
                                id={`quick-episode-${item.id}`}
                                type="number"
                                min={1}
                                max={5000}
                                value={positionEpisode}
                                onChange={(e) => setPositionEpisode(e.target.value)}
                                className="h-9 bg-card text-xs"
                              />
                            </Field>
                          </div>
                          <div className="flex justify-end gap-2">
                            <Button type="submit" size="sm" className="h-8 text-xs">
                              Salvar posição
                            </Button>
                          </div>
                        </form>
                      ) : null}

                      {item.type === 'music' && (item.details.album || item.details.totalTracks) ? (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Disc3 className="h-3.5 w-3.5 shrink-0 text-success" />
                          {item.details.album ? <span>Álbum: {item.details.album}</span> : null}
                          {!item.details.album && item.details.totalTracks ? (
                            <span className="font-metric">{item.details.totalTracks} faixas</span>
                          ) : null}
                        </div>
                      ) : null}

                      {item.tags.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {item.tags.slice(0, 4).map((tag) => (
                            <span
                              key={tag}
                              className="rounded-md bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                            >
                              {tag}
                            </span>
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
                        triggerLabel="Coleção"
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
                          {item.type === 'series' && item.status !== 'completed' && nextEpisode ? (
                            <Button
                              ref={focusedItem ? resumeEpisodeRef : undefined}
                              type="button"
                              size="sm"
                              variant="soft"
                              disabled={isAdvancing}
                              aria-label={`Avançar +1 episódio em ${item.title} (${nextEpisode.displayLabel})`}
                              onClick={() => void handleAdvanceEpisode(item)}
                            >
                              {isAdvancing
                                ? 'Salvando…'
                                : focusedItem &&
                                    (position.totalEpisodes === 0 ||
                                      position.currentEpisode < position.totalEpisodes)
                                  ? `Marcar ${nextEpisode.displayLabel}`
                                  : '+1 ep'}
                            </Button>
                          ) : null}

                          {item.type === 'series' && !focusedItem ? (
                            <Button
                              type="button"
                              size="sm"
                              variant={isEditingPos ? 'secondary' : 'outline'}
                              aria-expanded={isEditingPos}
                              onClick={() => {
                                if (isEditingPos) {
                                  setEditingPositionId(null);
                                } else {
                                  setPositionSeason(
                                    String(item.details.seriesProgress?.season ?? 1),
                                  );
                                  setPositionEpisode(
                                    String(
                                      item.details.seriesProgress?.episode ??
                                        Math.max(1, item.details.currentEpisode ?? 1),
                                    ),
                                  );
                                  setEditingPositionId(item.id);
                                }
                              }}
                            >
                              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                              Posição
                            </Button>
                          ) : null}

                          {item.status !== 'completed' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                void runQuickMediaUpdate(
                                  item,
                                  {
                                    status: 'completed',
                                    ...(position.totalEpisodes > 0
                                      ? { currentEpisode: position.totalEpisodes }
                                      : {}),
                                  },
                                  'Conclusão',
                                )
                              }
                            >
                              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
                              Concluir
                            </Button>
                          ) : null}

                          {!focusedItem ? (
                            <Button asChild variant="ghost" size="sm">
                              <Link href={'/media?item=' + encodeURIComponent(item.id)}>
                                Detalhes
                              </Link>
                            </Button>
                          ) : null}

                          <Button
                            type="button"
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
                <p className="font-metric text-xs text-muted-foreground">
                  Fim da lista • {mediaItems.length}{' '}
                  {mediaItems.length === 1 ? 'item carregado' : 'itens carregados'}
                </p>
              )}
            </div>
          ) : null}

          {!focusedItem ? (
            <RecommendedDiscoveriesStrip
              context={discoverContext}
              activeType={activeDiscoveryType}
              onSelectType={(type) => setDiscoveryOverride(type)}
              suggestions={cachedDiscoveries}
              loading={discoveryLoading && cachedDiscoveries === null}
              error={discoveryError && cachedDiscoveries === null}
              savedLookup={savedLookup}
              savingId={savingLiveId}
              onRetry={() => setDiscoveryNonce((value) => value + 1)}
              onSave={(suggestion) => saveOrUpdateFromLive(suggestion, 'planned')}
              onOpenExplore={(type) => {
                setExploreType(type);
                switchView('explore');
              }}
            />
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
