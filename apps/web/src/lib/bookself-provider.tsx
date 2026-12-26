'use client';

import {
  type components,
  discoverMediaCatalog,
  type MediaCatalogOptions,
  searchMediaCatalog,
} from '@bookself/api-client';
import {
  applyBookPatchLocally,
  applyMediaPatchLocally,
  applyPendingChaptersToMap,
  applyReadingSessionToBookLocally,
  BIBLE_BOOKS,
  BIBLE_TOGGLE_DEBOUNCE_MS,
  type BiblePlanSchedule,
  type BookFormat,
  type BooksFilter,
  buildChapterToggleChunks,
  buildLocalBook,
  buildLocalMediaItem,
  buildReadingSummaryFromSessions,
  calculateBibleProgress,
  calculateBooksSummaryFromItems,
  calculateMediaSummaryFromItems,
  type CatalogMediaType,
  type ChapterToggleBatchChunk,
  chunkToPendingMap,
  classifyHttpError,
  classifyThrownError,
  type ConnectivityState,
  countPendingChapters,
  type CreateBibleNoteInput,
  type CreateBiblePlanInput,
  type CreateBookInput,
  type CreateBookQuoteInput,
  type CreateCollectionInput,
  createInitialQueriesState,
  type CreateMediaItemInput,
  createPendingEntityId,
  type CreateReadingSessionInput,
  DASHBOARD_RECENT_BOOKS_LIMIT,
  type DashboardSummaryData,
  DEFAULT_BOOKS_FILTER,
  DEFAULT_LIBRARY_PAGE_SIZE,
  DEFAULT_MEDIA_FILTER,
  deriveOverallSyncStatus,
  enqueueOfflineOperation,
  flushOfflineQueue,
  generateIdempotencyKey,
  getDefaultReadingFilter,
  getInvalidatedDomainsForMutation,
  getItemSyncState as computeItemSyncState,
  type GoogleBookSuggestion,
  isBooksFilterActive,
  isMediaFilterActive,
  isPendingEntityId,
  type ItemSyncState,
  matchesBookFilter,
  matchesMediaFilter,
  matchesReadingFilter,
  type MediaFilter,
  type MediaSearchSuggestion,
  type MediaStatus,
  type MediaType,
  mergePendingChapterMaps,
  mergeServerItemsWithPending,
  mergeUniqueById,
  type MutationInvalidationKind,
  type MutationOutcome,
  type OfflineOperationPayload,
  type OfflineQueueOperation,
  type OverallSyncSummary,
  paginateAccumulatedLocal,
  type PendingChapterMap,
  prepareOperationForRetry,
  type QueriesState,
  type QueryDomain,
  type ReadingFilter,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  type ReadingSessionKind,
  type ReadingSessionSource,
  recordChapterToggles,
  removeQueueOperation,
  resolveActiveBiblePlanId,
  selectFallbackActiveBiblePlan,
  type SessionAuthState,
  shiftCivilDateIso,
  shouldLoadDashboardRecentBooks,
  shouldQueueOfflineError,
  sortReadingSessionsDesc,
  type SyncEntityKind,
  type SyncMode,
  SyncMutationError,
  sortLibraryItemsDesc,
  toCivilDateIso as todayIso,
  TOTAL_BIBLE_CHAPTERS,
  type UpdateBookInput,
  type UpdateCollectionInput,
  type UpdateMediaItemInput,
  type UpsertReadingGoalInput,
} from '@bookself/shared';
import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppShellSkeleton, resolvePageSkeletonVariant } from '@/components/ui/page-skeleton';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { searchGoogleBooks } from '@/lib/google-books';
import {
  getWebStorageKeys,
  readPersistedLibrary,
  readPersistedQueue,
  writePersistedLibrary,
  writePersistedQueue,
} from '@/lib/sync-storage';

type BibleActivity = components['schemas']['BibleActivityResponse'];

export type BiblePlan = components['schemas']['BiblePlan'];
export type BibleNote = components['schemas']['BibleNote'];
export type BookItem = components['schemas']['BookItem'];
export type BookQuote = components['schemas']['BookQuote'];
export type MediaItem = components['schemas']['MediaItem'];
export type Collection = components['schemas']['Collection'];
export type CollectionPreviewItem = components['schemas']['CollectionPreviewItem'];
export type CollectionShareResponse = components['schemas']['CollectionShareResponse'];
export type CollectionStatus = components['schemas']['CollectionStatus'];
export type CollectionMemberItem = components['schemas']['CollectionMemberItem'];
export type SharedCollectionShowcase = components['schemas']['SharedCollectionShowcase'];
export type BooksSummary = components['schemas']['DashboardBooksSummary'];
export type MediaSummary = components['schemas']['DashboardMediaSummary'];
export type BibleSummary = components['schemas']['DashboardBibleSummary'];
export type DashboardSummary = components['schemas']['DashboardSummary'];
export type ReadingSession = components['schemas']['ReadingSession'];
export type ReadingGoal = components['schemas']['ReadingGoal'];
export type ReadingSummary = components['schemas']['ReadingSummaryResponse'];
export type CreateReadingSessionResult = components['schemas']['CreateReadingSessionResponse'];
export type { ReadingGoalMetric, ReadingGoalPeriod, ReadingSessionKind, ReadingSessionSource };

export type { BooksFilter, MediaFilter, ReadingFilter };

interface PersistedState {
  plans: BiblePlan[];
  activePlanId: string | null;
  activity: BibleActivity | null;
  books: BookItem[];
  mediaItems: MediaItem[];
  collections: Collection[];
  readingSessions: ReadingSession[];
  readingGoal: ReadingGoal | null;
  dashboardSummary: DashboardSummary | null;
  recentBooks: BookItem[];
}

const EMPTY_LIBRARY: PersistedState = {
  plans: [],
  activePlanId: null,
  activity: null,
  books: [],
  mediaItems: [],
  collections: [],
  readingSessions: [],
  readingGoal: null,
  dashboardSummary: null,
  recentBooks: [],
};

interface BookselfContextValue {
  apiOnline: boolean | null;
  syncMode: SyncMode;
  connectivity: ConnectivityState;
  authState: SessionAuthState;
  queries: QueriesState;
  syncSummary: OverallSyncSummary;
  pendingOperations: OfflineQueueOperation[];
  syncingQueue: boolean;
  syncNow: () => Promise<void>;
  retryOperation: (opId: string, options?: { regenerateIdempotencyKey?: boolean }) => Promise<void>;
  discardOperation: (opId: string) => Promise<void>;
  ensureDashboardLoaded: () => Promise<void>;
  ensureBooksLoaded: () => Promise<void>;
  ensureMediaLoaded: () => Promise<void>;
  ensureCollectionsLoaded: () => Promise<void>;
  ensureReadingLoaded: () => Promise<void>;
  ensurePlansLoaded: () => Promise<void>;
  ensureActivityLoaded: (planId?: string) => Promise<void>;
  retryDashboard: () => Promise<void>;
  retryRecentBooks: () => Promise<void>;
  retryPlans: () => Promise<void>;
  getItemSyncState: (entityKind: SyncEntityKind, entityId: string) => ItemSyncState;
  plans: BiblePlan[];
  activePlan: BiblePlan | null;
  activePlanId: string | null;
  activity: BibleActivity | null;
  dashboardSummary: DashboardSummary | null;
  books: BookItem[];
  recentBooks: BookItem[];
  booksSummary: BooksSummary | null;
  cachedSeries: MediaItem | null;
  findCachedBook: (id: string) => BookItem | undefined;
  findCachedMedia: (id: string) => MediaItem | undefined;
  mediaSummary: MediaSummary | null;
  bibleSummary: BibleSummary | null;
  booksFilter: BooksFilter;
  booksHasMore: boolean;
  booksLoading: boolean;
  booksLoadingMore: boolean;
  booksError: string | null;
  setBooksFilter: (next: Partial<BooksFilter>) => void;
  loadMoreBooks: () => Promise<void>;
  retryBooks: () => void;
  mediaItems: MediaItem[];
  mediaFilter: MediaFilter;
  mediaHasMore: boolean;
  mediaLoading: boolean;
  mediaLoadingMore: boolean;
  mediaError: string | null;
  setMediaFilter: (next: Partial<MediaFilter>) => void;
  loadMoreMedia: () => Promise<void>;
  retryMedia: () => void;
  collections: Collection[];
  collectionsHasMore: boolean;
  collectionsLoading: boolean;
  collectionsLoadingMore: boolean;
  collectionsError: string | null;
  loadMoreCollections: () => Promise<void>;
  retryCollections: () => void;
  createCollection: (input: CreateCollectionInput) => Promise<Collection | null>;
  updateCollection: (
    collectionId: string,
    patch: UpdateCollectionInput,
  ) => Promise<Collection | null>;
  deleteCollection: (collectionId: string) => Promise<void>;
  fetchCollectionItems: (
    collectionId: string,
    params?: { type?: MediaType; status?: MediaStatus; limit?: number; cursor?: string | null },
  ) => Promise<{
    collection: Collection;
    items: CollectionMemberItem[];
    nextCursor: string | null;
  }>;
  addItemToCollection: (
    collectionId: string,
    itemId: string,
  ) => Promise<{ collection: Collection; collectionIds: string[] } | null>;
  removeItemFromCollection: (
    collectionId: string,
    itemId: string,
  ) => Promise<{ collection: Collection; collectionIds: string[] } | null>;
  publishCollectionShare: (collectionId: string) => Promise<CollectionShareResponse | null>;
  revokeCollectionShare: (collectionId: string) => Promise<Collection | null>;
  setActivePlan: (planId: string) => Promise<void>;
  createPlan: (input: CreateBiblePlanInput) => Promise<BiblePlan | null>;
  updatePlanSchedule: (planId: string, schedule: BiblePlanSchedule) => Promise<BiblePlan | null>;
  archivePlan: (planId: string) => Promise<void>;
  unarchivePlan: (planId: string) => Promise<void>;
  deletePlan: (planId: string) => Promise<void>;
  toggleChapters: (
    bookCode: string,
    chapters: number[],
    completed: boolean,
    planId?: string,
  ) => Promise<MutationOutcome>;
  toggleChaptersBatch: (
    items: Array<{ bookCode: string; chapters: number[] }>,
    completed: boolean,
    planId?: string,
  ) => Promise<MutationOutcome>;
  toggleWholeBook: (
    bookCode: string,
    completed: boolean,
    planId?: string,
  ) => Promise<MutationOutcome>;
  chapterSyncError: {
    planId: string;
    message: string;
    recoverable: boolean;
  } | null;
  retryChapterSync: () => Promise<void>;
  dismissChapterSyncError: () => void;
  fetchBibleNotes: (params?: {
    bookCode?: string;
    chapter?: number;
    limit?: number;
    cursor?: string | null;
  }) => Promise<{
    items: BibleNote[];
    nextCursor: string | null;
  }>;
  createBibleNote: (input: CreateBibleNoteInput) => Promise<BibleNote | null>;
  deleteBibleNote: (noteId: string) => Promise<void>;
  addBook: (input: CreateBookInput, importKey?: string) => Promise<MutationOutcome<BookItem>>;
  readBooksForImport: () => Promise<{ books: BookItem[]; signal: AbortSignal } | undefined>;
  updateBook: (
    bookId: string,
    patch: {
      title?: string;
      author?: string;
      coverUrl?: string | null;
      totalPages?: number;
      currentPage?: number;
      status?: MediaStatus;
      format?: BookFormat;
      isbn?: string | null;
      publisher?: string | null;
      rating?: number | null;
      tags?: string[];
      notes?: string;
    },
  ) => Promise<MutationOutcome<BookItem>>;
  deleteBook: (bookId: string) => Promise<MutationOutcome>;
  listBookQuotes: (
    bookId: string,
    params?: { limit?: number; cursor?: string | null },
  ) => Promise<{ items: BookQuote[]; nextCursor: string | null }>;
  listBookReadingSessions: (
    bookId: string,
    params?: { limit?: number; cursor?: string | null },
  ) => Promise<{ items: ReadingSession[]; nextCursor: string | null }>;
  createBookQuote: (bookId: string, input: CreateBookQuoteInput) => Promise<BookQuote | null>;
  deleteBookQuote: (bookId: string, quoteId: string) => Promise<void>;
  searchExternalBooks: (
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<GoogleBookSuggestion[]>;
  discoverExternalMedia: (
    type: CatalogMediaType,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<MediaSearchSuggestion[]>;
  searchExternalMedia: (
    type: CatalogMediaType,
    query: string,
    options?: { limit?: number; signal?: AbortSignal },
  ) => Promise<MediaSearchSuggestion[]>;
  addMediaItem: (
    input: CreateMediaItemInput,
    importKey?: string,
  ) => Promise<MutationOutcome<MediaItem>>;
  readMediaForImport: () => Promise<{ items: MediaItem[]; signal: AbortSignal } | undefined>;
  updateMediaItem: (
    itemId: string,
    patch: UpdateMediaItemInput,
  ) => Promise<MutationOutcome<MediaItem>>;
  deleteMediaItem: (itemId: string) => Promise<MutationOutcome>;
  readingSessions: ReadingSession[];
  readingFilter: ReadingFilter;
  readingSessionsHasMore: boolean;
  readingSessionsLoading: boolean;
  readingSessionsLoadingMore: boolean;
  readingSessionsError: string | null;
  readingSummary: ReadingSummary | null;
  readingSummaryLoading: boolean;
  readingSummaryError: string | null;
  readingHeatmapSummary: ReadingSummary | null;
  readingHeatmapLoading: boolean;
  readingGoal: ReadingGoal | null;
  setReadingFilter: (next: Partial<ReadingFilter>) => void;
  loadMoreReadingSessions: () => Promise<void>;
  retryReading: () => void;
  logReadingSession: (
    input: CreateReadingSessionInput,
  ) => Promise<MutationOutcome<CreateReadingSessionResult>>;
  deleteReadingSession: (sessionId: string, revertProgress?: boolean) => Promise<MutationOutcome>;
  saveReadingGoal: (input: UpsertReadingGoalInput) => Promise<ReadingGoal | null>;
}

const BookselfContext = createContext<BookselfContextValue | null>(null);

export type SyncContextValue = Pick<
  BookselfContextValue,
  | 'apiOnline'
  | 'syncMode'
  | 'connectivity'
  | 'authState'
  | 'queries'
  | 'syncSummary'
  | 'pendingOperations'
  | 'syncingQueue'
  | 'syncNow'
  | 'retryOperation'
  | 'discardOperation'
  | 'getItemSyncState'
>;
export type DashboardContextValue = Pick<
  BookselfContextValue,
  | 'dashboardSummary'
  | 'booksSummary'
  | 'mediaSummary'
  | 'bibleSummary'
  | 'recentBooks'
  | 'ensureDashboardLoaded'
  | 'retryDashboard'
  | 'retryRecentBooks'
>;
export type BooksContextValue = Pick<
  BookselfContextValue,
  | 'books'
  | 'booksFilter'
  | 'booksHasMore'
  | 'booksLoading'
  | 'booksLoadingMore'
  | 'booksError'
  | 'ensureBooksLoaded'
  | 'setBooksFilter'
  | 'loadMoreBooks'
  | 'retryBooks'
  | 'findCachedBook'
  | 'addBook'
  | 'readBooksForImport'
  | 'updateBook'
  | 'deleteBook'
  | 'listBookQuotes'
  | 'listBookReadingSessions'
  | 'createBookQuote'
  | 'deleteBookQuote'
  | 'searchExternalBooks'
>;
export type MediaContextValue = Pick<
  BookselfContextValue,
  | 'mediaItems'
  | 'cachedSeries'
  | 'mediaFilter'
  | 'mediaHasMore'
  | 'mediaLoading'
  | 'mediaLoadingMore'
  | 'mediaError'
  | 'ensureMediaLoaded'
  | 'setMediaFilter'
  | 'loadMoreMedia'
  | 'retryMedia'
  | 'findCachedMedia'
  | 'discoverExternalMedia'
  | 'searchExternalMedia'
  | 'addMediaItem'
  | 'readMediaForImport'
  | 'updateMediaItem'
  | 'deleteMediaItem'
>;
export type BibleContextValue = Pick<
  BookselfContextValue,
  | 'plans'
  | 'activePlan'
  | 'activePlanId'
  | 'activity'
  | 'ensurePlansLoaded'
  | 'ensureActivityLoaded'
  | 'retryPlans'
  | 'setActivePlan'
  | 'createPlan'
  | 'updatePlanSchedule'
  | 'archivePlan'
  | 'unarchivePlan'
  | 'deletePlan'
  | 'toggleChapters'
  | 'toggleChaptersBatch'
  | 'toggleWholeBook'
  | 'chapterSyncError'
  | 'retryChapterSync'
  | 'dismissChapterSyncError'
  | 'fetchBibleNotes'
  | 'createBibleNote'
  | 'deleteBibleNote'
>;
export type CollectionsContextValue = Pick<
  BookselfContextValue,
  | 'collections'
  | 'collectionsHasMore'
  | 'collectionsLoading'
  | 'collectionsLoadingMore'
  | 'collectionsError'
  | 'ensureCollectionsLoaded'
  | 'loadMoreCollections'
  | 'retryCollections'
  | 'createCollection'
  | 'updateCollection'
  | 'deleteCollection'
  | 'fetchCollectionItems'
  | 'addItemToCollection'
  | 'removeItemFromCollection'
  | 'publishCollectionShare'
  | 'revokeCollectionShare'
>;
export type ReadingContextValue = Pick<
  BookselfContextValue,
  | 'readingSessions'
  | 'readingFilter'
  | 'readingSessionsHasMore'
  | 'readingSessionsLoading'
  | 'readingSessionsLoadingMore'
  | 'readingSessionsError'
  | 'readingSummary'
  | 'readingSummaryLoading'
  | 'readingSummaryError'
  | 'readingHeatmapSummary'
  | 'readingHeatmapLoading'
  | 'readingGoal'
  | 'ensureReadingLoaded'
  | 'setReadingFilter'
  | 'loadMoreReadingSessions'
  | 'retryReading'
  | 'logReadingSession'
  | 'deleteReadingSession'
  | 'saveReadingGoal'
>;

const SyncContext = createContext<SyncContextValue | null>(null);
const DashboardContext = createContext<DashboardContextValue | null>(null);
const BooksContext = createContext<BooksContextValue | null>(null);
const MediaContext = createContext<MediaContextValue | null>(null);
const BibleContext = createContext<BibleContextValue | null>(null);
const CollectionsContext = createContext<CollectionsContextValue | null>(null);
const ReadingContext = createContext<ReadingContextValue | null>(null);

const bookChapterCountMap = new Map(BIBLE_BOOKS.map((book) => [book.code, book.chapters]));

export function BookselfProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { loading, authMode, user, devUid, getToken } = useAuth();
  if (loading) {
    return <LibraryLoading>Identificando a sessão…</LibraryLoading>;
  }
  if (authMode === 'unauthenticated') {
    return null;
  }

  const identity = authMode === 'firebase' ? (user?.uid ?? '') : devUid;
  const { libraryKey, queueKey } = getWebStorageKeys(authMode, identity);

  return (
    <SessionLibrary
      key={libraryKey}
      libraryKey={libraryKey}
      queueKey={queueKey}
      getToken={getToken}
    >
      {children}
    </SessionLibrary>
  );
}

function LibraryLoading({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const variant = resolvePageSkeletonVariant(pathname);
  return (
    <AppShellSkeleton
      variant={variant}
      label={typeof children === 'string' ? children : 'Carregando a biblioteca…'}
    />
  );
}

function loadInitialSessionSnapshot(
  libraryKey: string,
  queueKey: string,
): { state: PersistedState; queue: OfflineQueueOperation[]; hydrated: boolean } {
  if (typeof window === 'undefined') {
    return { state: EMPTY_LIBRARY, queue: [], hydrated: false };
  }
  const storage = window.localStorage;
  const loaded = readPersistedLibrary<
    BiblePlan,
    BibleActivity,
    BookItem,
    MediaItem,
    DashboardSummary,
    Collection,
    ReadingSession,
    ReadingGoal
  >(storage, libraryKey, EMPTY_LIBRARY, (plan) => ({
    ...plan,
    translation: plan.translation ?? 'ARC',
  }));
  const nextState: PersistedState = {
    ...loaded,
    collections: loaded.collections ?? [],
    readingSessions: loaded.readingSessions ?? [],
    readingGoal: loaded.readingGoal !== undefined ? loaded.readingGoal : null,
    dashboardSummary: loaded.dashboardSummary ?? null,
    recentBooks: loaded.recentBooks ?? [],
  };
  const nextQueue = readPersistedQueue(storage, queueKey);
  return { state: nextState, queue: nextQueue, hydrated: true };
}

function SessionLibrary({
  children,
  libraryKey,
  queueKey,
  getToken,
}: Readonly<{
  children: React.ReactNode;
  libraryKey: string;
  queueKey: string;
  getToken: () => Promise<string | null>;
}>) {
  const syncMode: SyncMode = 'remote';

  const initialSnapshotRef = useRef<{
    libraryKey: string;
    queueKey: string;
    snapshot: { state: PersistedState; queue: OfflineQueueOperation[]; hydrated: boolean };
  } | null>(null);
  if (initialSnapshotRef.current === null) {
    initialSnapshotRef.current = {
      libraryKey,
      queueKey,
      snapshot: loadInitialSessionSnapshot(libraryKey, queueKey),
    };
  }
  const loadedKeysRef = useRef<string | null>(
    initialSnapshotRef.current.snapshot.hydrated ? `${libraryKey}::${queueKey}` : null,
  );

  const [state, setState] = useState<PersistedState>(
    () => initialSnapshotRef.current!.snapshot.state,
  );
  const [queue, setQueue] = useState<OfflineQueueOperation[]>(
    () => initialSnapshotRef.current!.snapshot.queue,
  );
  const [hydrated, setHydrated] = useState(() => initialSnapshotRef.current!.snapshot.hydrated);

  const [connectivity, setConnectivity] = useState<ConnectivityState>('checking');
  const [authState, setAuthState] = useState<SessionAuthState>('checking');
  const [queries, setQueries] = useState<QueriesState>(() => createInitialQueriesState());
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [savingKeys, setSavingKeys] = useState<Set<string>>(() => new Set());

  const session = useRef<AbortController | null>(null);
  const stateRef = useRef(state);
  const queueRef = useRef(queue);
  const connectivityRef = useRef(connectivity);
  const authStateRef = useRef(authState);
  const syncingQueueRef = useRef(syncingQueue);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const requestedDomainsRef = useRef<Set<QueryDomain>>(new Set());
  const invalidatedDomainsRef = useRef<Set<QueryDomain>>(new Set());
  const summaryInFlightRef = useRef<Promise<DashboardSummary | null> | null>(null);
  const recentBooksInFlightRef = useRef<Promise<void> | null>(null);
  const plansInFlightRef = useRef<Promise<void> | null>(null);
  const activityInFlightRef = useRef<Promise<void> | null>(null);
  const activityLoadedPlanIdRef = useRef<string | null>(null);
  const booksLoadedOnceRef = useRef(false);
  const mediaLoadedOnceRef = useRef(false);
  const collectionsLoadedOnceRef = useRef(false);
  const readingLoadedOnceRef = useRef(false);

  const chapterPendingByPlanRef = useRef<Map<string, PendingChapterMap>>(new Map());
  const chapterInFlightByPlanRef = useRef<Map<string, PendingChapterMap>>(new Map());
  const chapterTimersByPlanRef = useRef<Map<string, number>>(new Map());
  const chapterFlushPromiseByPlanRef = useRef<Map<string, Promise<void>>>(new Map());
  const lastConfirmedPlansRef = useRef<Map<string, BiblePlan>>(new Map());
  const failedChapterChunksRef = useRef<{
    planId: string;
    chunks: ChapterToggleBatchChunk[];
  } | null>(null);
  const [chapterSyncError, setChapterSyncError] = useState<{
    planId: string;
    message: string;
    recoverable: boolean;
  } | null>(null);

  stateRef.current = state;
  queueRef.current = queue;
  connectivityRef.current = connectivity;
  authStateRef.current = authState;
  syncingQueueRef.current = syncingQueue;

  const [booksFilter, setBooksFilterState] = useState<BooksFilter>(DEFAULT_BOOKS_FILTER);
  const booksFilterRef = useRef<BooksFilter>(DEFAULT_BOOKS_FILTER);
  booksFilterRef.current = booksFilter;
  const [filteredBooks, setFilteredBooks] = useState<BookItem[] | null>(null);
  const [booksNextCursor, setBooksNextCursor] = useState<string | null>(null);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [booksLoading, setBooksLoading] = useState(false);
  const [booksLoadingMore, setBooksLoadingMore] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [booksReloadNonce, setBooksReloadNonce] = useState(0);
  const [localBooksPages, setLocalBooksPages] = useState(1);
  const booksSeqRef = useRef(0);
  const booksAbortRef = useRef<AbortController | null>(null);

  const [mediaFilter, setMediaFilterState] = useState<MediaFilter>(DEFAULT_MEDIA_FILTER);
  const mediaFilterRef = useRef<MediaFilter>(DEFAULT_MEDIA_FILTER);
  mediaFilterRef.current = mediaFilter;
  const [filteredMediaItems, setFilteredMediaItems] = useState<MediaItem[] | null>(null);
  const [mediaNextCursor, setMediaNextCursor] = useState<string | null>(null);
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoadingMore, setMediaLoadingMore] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaReloadNonce, setMediaReloadNonce] = useState(0);
  const [localMediaPages, setLocalMediaPages] = useState(1);
  const mediaSeqRef = useRef(0);
  const mediaAbortRef = useRef<AbortController | null>(null);

  const [collectionsNextCursor, setCollectionsNextCursor] = useState<string | null>(null);
  const [collectionsHasMore, setCollectionsHasMore] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsLoadingMore, setCollectionsLoadingMore] = useState(false);
  const [collectionsError, setCollectionsError] = useState<string | null>(null);
  const collectionsSeqRef = useRef(0);
  const collectionsAbortRef = useRef<AbortController | null>(null);

  const [readingFilter, setReadingFilterState] = useState<ReadingFilter>(getDefaultReadingFilter);
  const [readingNextCursor, setReadingNextCursor] = useState<string | null>(null);
  const [readingHasMore, setReadingHasMore] = useState(false);
  const [readingSessionsLoading, setReadingSessionsLoading] = useState(false);
  const [readingSessionsLoadingMore, setReadingSessionsLoadingMore] = useState(false);
  const [readingSessionsError, setReadingSessionsError] = useState<string | null>(null);
  const [readingSummaryRemote, setReadingSummaryRemote] = useState<ReadingSummary | null>(null);
  const [readingSummaryLoading, setReadingSummaryLoading] = useState(false);
  const [readingSummaryError, setReadingSummaryError] = useState<string | null>(null);
  const [readingHeatmapRemote, setReadingHeatmapRemote] = useState<ReadingSummary | null>(null);
  const [readingHeatmapLoading, setReadingHeatmapLoading] = useState(false);
  const [readingReloadNonce, setReadingReloadNonce] = useState(0);
  const [localReadingPages, setLocalReadingPages] = useState(1);
  const readingSeqRef = useRef(0);
  const readingSummarySeqRef = useRef(0);
  const readingHeatmapSeqRef = useRef(0);
  const readingAbortRef = useRef<AbortController | null>(null);

  const client = useMemo(() => createWebApiClient(getToken), [getToken]);

  const apiOnline: boolean | null = connectivity === 'checking' ? null : connectivity === 'online';

  const setQueryState = useCallback(
    (domain: QueryDomain, next: Partial<QueriesState[QueryDomain]>) => {
      setQueries((prev) => ({
        ...prev,
        [domain]: {
          ...prev[domain],
          ...next,
        },
      }));
    },
    [],
  );

  const beginSaving = useCallback((entityKind: SyncEntityKind, entityId: string) => {
    const key = `${entityKind}:${entityId}`;
    setSavingKeys((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    return () => {
      setSavingKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    };
  }, []);

  useLayoutEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    return () => {
      controller.abort();
      booksAbortRef.current?.abort();
      mediaAbortRef.current?.abort();
      collectionsAbortRef.current?.abort();
      readingAbortRef.current?.abort();
    };
  }, []);

  const requestForSession = useCallback(
    async <T,>(request: (signal: AbortSignal) => Promise<T>) => {
      const signal = session.current?.signal;
      if (!signal || signal.aborted) return;
      try {
        const result = await request(signal);
        return signal.aborted ? undefined : result;
      } catch (error) {
        if (!signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) {
          throw error;
        }
      }
    },
    [],
  );

  useEffect(() => {
    const cacheId = `${libraryKey}::${queueKey}`;
    if (loadedKeysRef.current === cacheId) return;
    const next = loadInitialSessionSnapshot(libraryKey, queueKey);
    loadedKeysRef.current = next.hydrated ? cacheId : null;
    stateRef.current = next.state;
    queueRef.current = next.queue;
    setState(next.state);
    setQueue(next.queue);
    setHydrated(next.hydrated);
  }, [libraryKey, queueKey]);

  const pendingPersistRef = useRef<{
    storage: Storage | null;
    key: string;
    state: PersistedState;
  } | null>(null);
  const persistTimeoutRef = useRef<number | null>(null);
  const persistIdleRef = useRef<number | null>(null);

  const flushPendingLibraryPersist = useCallback(() => {
    if (persistTimeoutRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(persistTimeoutRef.current);
      persistTimeoutRef.current = null;
    }
    if (
      persistIdleRef.current !== null &&
      typeof window !== 'undefined' &&
      'cancelIdleCallback' in window
    ) {
      window.cancelIdleCallback(persistIdleRef.current);
      persistIdleRef.current = null;
    }
    const pending = pendingPersistRef.current;
    if (!pending) return;
    pendingPersistRef.current = null;
    writePersistedLibrary(pending.storage, pending.key, pending.state);
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    pendingPersistRef.current = {
      storage: window.localStorage,
      key: libraryKey,
      state,
    };

    if (persistTimeoutRef.current !== null) {
      window.clearTimeout(persistTimeoutRef.current);
    }
    if (persistIdleRef.current !== null && 'cancelIdleCallback' in window) {
      window.cancelIdleCallback(persistIdleRef.current);
      persistIdleRef.current = null;
    }

    persistTimeoutRef.current = window.setTimeout(() => {
      persistTimeoutRef.current = null;
      if ('requestIdleCallback' in window) {
        persistIdleRef.current = window.requestIdleCallback(
          () => {
            persistIdleRef.current = null;
            flushPendingLibraryPersist();
          },
          { timeout: 500 },
        );
      } else {
        flushPendingLibraryPersist();
      }
    }, 250);
  }, [flushPendingLibraryPersist, hydrated, libraryKey, state]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePageHide = () => {
      flushPendingLibraryPersist();
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      flushPendingLibraryPersist();
    };
  }, [flushPendingLibraryPersist]);

  useEffect(() => {
    if (!hydrated) return;
    writePersistedQueue(
      typeof window !== 'undefined' ? window.localStorage : null,
      queueKey,
      queue,
    );
  }, [hydrated, queue, queueKey]);

  const executeRemoteOperation = useCallback(
    async (
      payload: OfflineOperationPayload,
      idempotencyKey: string,
      signal: AbortSignal,
    ): Promise<{
      book?: BookItem;
      media?: MediaItem;
      plan?: BiblePlan;
      readingSession?: ReadingSession;
      tempReadingSessionId?: string;
      remappedId?: { entityKind: 'book' | 'media'; tempId: string; serverId: string };
    }> => {
      switch (payload.type) {
        case 'book:create': {
          const res = await client.POST('/v1/books', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: payload.input,
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível criar o livro na API.',
            });
          }
          return {
            book: res.data,
            remappedId: {
              entityKind: 'book',
              tempId: payload.tempId,
              serverId: res.data.id,
            },
          };
        }
        case 'book:update': {
          const res = await client.PATCH('/v1/books/{bookId}', {
            params: {
              path: { bookId: payload.bookId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: payload.patch,
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível atualizar o livro na API.',
              isUpdateOrDelete: true,
            });
          }
          return { book: res.data };
        }
        case 'book:delete': {
          const res = await client.DELETE('/v1/books/{bookId}', {
            params: {
              path: { bookId: payload.bookId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          });
          if (res.error || !res.response.ok) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível excluir o livro na API.',
              isUpdateOrDelete: true,
            });
          }
          return {};
        }
        case 'bible:toggle_chapters': {
          const res = await client.PUT('/v1/bible/plans/{planId}/chapters', {
            params: {
              path: { planId: payload.planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: {
              bookCode: payload.bookCode,
              chapters: payload.chapters,
              completed: payload.completed,
            },
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível atualizar os capítulos na API.',
              isUpdateOrDelete: true,
            });
          }
          return { plan: res.data };
        }
        case 'bible:toggle_chapters_batch': {
          const res = await client.PUT('/v1/bible/plans/{planId}/chapters/batch', {
            params: {
              path: { planId: payload.planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: {
              items: payload.items,
              completed: payload.completed,
            },
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível atualizar os capítulos em lote na API.',
              isUpdateOrDelete: true,
            });
          }
          return { plan: res.data };
        }
        case 'media:create': {
          const res = await client.POST('/v1/media', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: payload.input,
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível salvar a mídia na API.',
            });
          }
          return {
            media: res.data,
            remappedId: {
              entityKind: 'media',
              tempId: payload.tempId,
              serverId: res.data.id,
            },
          };
        }
        case 'media:update': {
          const res = await client.PATCH('/v1/media/{itemId}', {
            params: {
              path: { itemId: payload.itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: payload.patch,
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível atualizar a mídia na API.',
              isUpdateOrDelete: true,
            });
          }
          return { media: res.data };
        }
        case 'media:delete': {
          const res = await client.DELETE('/v1/media/{itemId}', {
            params: {
              path: { itemId: payload.itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          });
          if (res.error || !res.response.ok) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível remover a mídia na API.',
              isUpdateOrDelete: true,
            });
          }
          return {};
        }
        case 'reading_session:create': {
          const res = await client.POST('/v1/reading/sessions', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: payload.input,
            signal,
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível registrar a sessão de leitura na API.',
            });
          }
          return {
            readingSession: res.data.session,
            book: res.data.book,
            tempReadingSessionId: payload.tempId,
          };
        }
      }
    },
    [client],
  );

  const fetchSummaryInternal = useCallback(
    async (signal: AbortSignal): Promise<DashboardSummary | null> => {
      if (summaryInFlightRef.current) {
        return summaryInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('summary', { status: 'loading', error: null, errorKind: null });
        try {
          const res = await client.GET('/v1/dashboard/summary', { signal });
          if (signal.aborted) return null;
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível carregar o resumo da biblioteca.',
            });
            if (err.kind === 'auth') {
              setConnectivity('online');
              setAuthState('expired');
            } else if (err.kind === 'network') {
              setConnectivity('offline');
            } else {
              setConnectivity('online');
            }
            setQueryState('summary', {
              status: 'error',
              error: err.message,
              errorKind: err.kind,
              fromCache: Boolean(stateRef.current.dashboardSummary),
            });
            return null;
          }

          const summary = res.data;
          invalidatedDomainsRef.current.delete('summary');
          setConnectivity('online');
          setAuthState('authenticated');
          setState((prev) => ({
            ...prev,
            dashboardSummary: summary,
            activePlanId: summary.bible.activePlanId ?? prev.activePlanId,
          }));
          setQueryState('summary', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: new Date().toISOString(),
          });
          return summary;
        } catch (err) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return null;
          }
          const classified = classifyThrownError(
            err,
            'Não foi possível carregar o resumo da biblioteca.',
          );
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setQueryState('summary', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: Boolean(stateRef.current.dashboardSummary),
          });
          return null;
        } finally {
          summaryInFlightRef.current = null;
        }
      })();

      summaryInFlightRef.current = run;
      return run;
    },
    [client, setQueryState],
  );

  const fetchRecentBooksInternal = useCallback(
    async (signal: AbortSignal, summaryData?: DashboardSummary | null) => {
      if (recentBooksInFlightRef.current) {
        return recentBooksInFlightRef.current;
      }

      const effectiveSummary = summaryData ?? stateRef.current.dashboardSummary;
      if (
        effectiveSummary &&
        !shouldLoadDashboardRecentBooks(effectiveSummary as DashboardSummaryData)
      ) {
        invalidatedDomainsRef.current.delete('recentBooks');
        setState((prev) => (prev.recentBooks.length === 0 ? prev : { ...prev, recentBooks: [] }));
        setQueryState('recentBooks', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
        return;
      }

      const run = (async () => {
        setQueryState('recentBooks', { status: 'loading', error: null, errorKind: null });
        try {
          const res = await client.GET('/v1/books', {
            params: { query: { status: 'in_progress', limit: DASHBOARD_RECENT_BOOKS_LIMIT } },
            signal,
          });
          if (signal.aborted) return;
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível carregar as leituras atuais.',
            });
            if (err.kind === 'auth') setAuthState('expired');
            else if (err.kind === 'network') setConnectivity('offline');
            setQueryState('recentBooks', {
              status: 'error',
              error: err.message,
              errorKind: err.kind,
              fromCache: stateRef.current.recentBooks.length > 0,
            });
            return;
          }

          const mergedRecent = mergeServerItemsWithPending(
            res.data.items,
            stateRef.current.recentBooks,
            'book',
            queueRef.current,
          ).filter((book) => book.status === 'in_progress');
          invalidatedDomainsRef.current.delete('recentBooks');
          setConnectivity('online');
          setAuthState('authenticated');
          setState((prev) => ({
            ...prev,
            recentBooks: mergedRecent.slice(0, DASHBOARD_RECENT_BOOKS_LIMIT),
          }));
          setQueryState('recentBooks', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          const classified = classifyThrownError(
            err,
            'Não foi possível carregar as leituras atuais.',
          );
          if (classified.kind === 'auth') setAuthState('expired');
          else if (classified.kind === 'network') setConnectivity('offline');
          setQueryState('recentBooks', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.recentBooks.length > 0,
          });
        } finally {
          recentBooksInFlightRef.current = null;
        }
      })();

      recentBooksInFlightRef.current = run;
      return run;
    },
    [client, setQueryState],
  );

  const fetchPlansInternal = useCallback(
    async (signal: AbortSignal) => {
      if (plansInFlightRef.current) {
        return plansInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('plans', { status: 'loading', error: null, errorKind: null });
        try {
          const plansRes = await client.GET('/v1/bible/plans', { signal });
          if (signal.aborted) return;
          if (plansRes.error || !plansRes.response.ok || !plansRes.data) {
            const err = classifyHttpError({
              status: plansRes.response.status,
              error: plansRes.error,
              responseHeaders: plansRes.response.headers,
              fallbackMessage: 'Não foi possível carregar os planos bíblicos.',
            });
            if (err.kind === 'auth') {
              setConnectivity('online');
              setAuthState('expired');
            } else if (err.kind === 'network') {
              setConnectivity('offline');
            }
            setQueryState('plans', {
              status: 'error',
              error: err.message,
              errorKind: err.kind,
              fromCache: stateRef.current.plans.length > 0,
            });
            return;
          }

          const loadedPlans = plansRes.data.items;
          for (const serverPlan of loadedPlans) {
            lastConfirmedPlansRef.current.set(serverPlan.id, serverPlan);
          }
          const resolvedActivePlanId = resolveActiveBiblePlanId(
            loadedPlans,
            plansRes.data.activePlanId,
          );
          const pendingBiblePlanIds = new Set(
            queueRef.current
              .filter((op) => op.entityKind === 'bible_plan')
              .map((op) => op.entityId),
          );

          invalidatedDomainsRef.current.delete('plans');
          setConnectivity('online');
          setAuthState('authenticated');
          setState((prev) => ({
            ...prev,
            plans: loadedPlans.map((serverPlan) => {
              if (pendingBiblePlanIds.has(serverPlan.id)) {
                return prev.plans.find((p) => p.id === serverPlan.id) ?? serverPlan;
              }
              const overlay = mergePendingChapterMaps(
                chapterInFlightByPlanRef.current.get(serverPlan.id) ?? {},
                chapterPendingByPlanRef.current.get(serverPlan.id) ?? {},
              );
              if (countPendingChapters(overlay) === 0) {
                return serverPlan;
              }
              const applied = applyPendingChaptersToMap(serverPlan.completedChapters, overlay);
              return {
                ...serverPlan,
                completedChapters: applied.completedChapters,
                completedCount: applied.completedCount,
                status:
                  serverPlan.status === 'archived'
                    ? 'archived'
                    : applied.completedCount >= TOTAL_BIBLE_CHAPTERS
                      ? 'completed'
                      : 'active',
              };
            }),
            activePlanId: resolvedActivePlanId,
          }));
          setQueryState('plans', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          const classified = classifyThrownError(
            err,
            'Não foi possível carregar os planos bíblicos.',
          );
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setQueryState('plans', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.plans.length > 0,
          });
        } finally {
          plansInFlightRef.current = null;
        }
      })();

      plansInFlightRef.current = run;
      return run;
    },
    [client, setQueryState],
  );

  const fetchActivityInternal = useCallback(
    async (signal: AbortSignal, planId: string) => {
      if (!planId) return;
      if (activityInFlightRef.current) {
        return activityInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('activity', { status: 'loading', error: null, errorKind: null });
        try {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
            signal,
          });
          if (signal.aborted) return;
          if (actRes.error || !actRes.response.ok || !actRes.data) {
            const err = classifyHttpError({
              status: actRes.response.status,
              error: actRes.error,
              responseHeaders: actRes.response.headers,
              fallbackMessage: 'Não foi possível carregar a atividade bíblica.',
            });
            if (err.kind === 'auth') setAuthState('expired');
            else if (err.kind === 'network') setConnectivity('offline');
            setQueryState('activity', {
              status: 'error',
              error: err.message,
              errorKind: err.kind,
              fromCache: Boolean(stateRef.current.activity),
            });
            return;
          }

          invalidatedDomainsRef.current.delete('activity');
          activityLoadedPlanIdRef.current = planId;
          setConnectivity('online');
          setAuthState('authenticated');
          setState((prev) => ({
            ...prev,
            activity: actRes.data,
          }));
          setQueryState('activity', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: new Date().toISOString(),
          });
        } catch (err) {
          if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            return;
          }
          const classified = classifyThrownError(
            err,
            'Não foi possível carregar a atividade bíblica.',
          );
          if (classified.kind === 'auth') setAuthState('expired');
          else if (classified.kind === 'network') setConnectivity('offline');
          setQueryState('activity', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: Boolean(stateRef.current.activity),
          });
        } finally {
          activityInFlightRef.current = null;
        }
      })();

      activityInFlightRef.current = run;
      return run;
    },
    [client, setQueryState],
  );

  const flushQueueInternal = useCallback(
    async (
      signal: AbortSignal,
    ): Promise<{ authExpired: boolean; offline: boolean; synced: boolean }> => {
      if (syncingQueueRef.current || queueRef.current.length === 0) {
        return { authExpired: false, offline: false, synced: false };
      }

      setSyncingQueue(true);
      const touchedDomains = new Set<QueryDomain>();
      try {
        const result = await flushOfflineQueue(
          queueRef.current,
          async (op) => {
            if (signal.aborted) {
              throw new DOMException('Aborted', 'AbortError');
            }
            const exec = await executeRemoteOperation(op.payload, op.idempotencyKey, signal);
            if (exec.book) {
              const serverBook = exec.book;
              const matchId = exec.remappedId?.tempId ?? serverBook.id;
              setState((prev) => ({
                ...prev,
                books: prev.books.some((b) => b.id === matchId)
                  ? prev.books.map((b) => (b.id === matchId ? serverBook : b))
                  : mergeUniqueById([serverBook], prev.books),
              }));
              for (const d of getInvalidatedDomainsForMutation('book:update')) {
                touchedDomains.add(d);
              }
            } else if (op.payload.type === 'book:delete') {
              for (const d of getInvalidatedDomainsForMutation('book:delete')) {
                touchedDomains.add(d);
              }
            }
            if (exec.media) {
              const serverMedia = exec.media;
              const matchId = exec.remappedId?.tempId ?? serverMedia.id;
              setState((prev) => ({
                ...prev,
                mediaItems: prev.mediaItems.some((m) => m.id === matchId)
                  ? prev.mediaItems.map((m) => (m.id === matchId ? serverMedia : m))
                  : mergeUniqueById([serverMedia], prev.mediaItems),
              }));
              for (const d of getInvalidatedDomainsForMutation('media:update')) {
                touchedDomains.add(d);
              }
            } else if (op.payload.type === 'media:delete') {
              for (const d of getInvalidatedDomainsForMutation('media:delete')) {
                touchedDomains.add(d);
              }
            }
            if (exec.plan) {
              const serverPlan = exec.plan;
              setState((prev) => ({
                ...prev,
                plans: prev.plans.map((p) => (p.id === serverPlan.id ? serverPlan : p)),
              }));
              for (const d of getInvalidatedDomainsForMutation('bible:toggle_chapters')) {
                touchedDomains.add(d);
              }
            }
            if (exec.readingSession) {
              const serverSession = exec.readingSession;
              const tempId = exec.tempReadingSessionId;
              setState((prev) => ({
                ...prev,
                readingSessions: sortReadingSessionsDesc(
                  tempId && prev.readingSessions.some((s) => s.id === tempId)
                    ? prev.readingSessions.map((s) => (s.id === tempId ? serverSession : s))
                    : mergeUniqueById([serverSession], prev.readingSessions),
                ),
              }));
              for (const d of getInvalidatedDomainsForMutation('reading:session_change')) {
                touchedDomains.add(d);
              }
            }
            return exec.remappedId ? { remappedId: exec.remappedId } : {};
          },
          {
            onProgress(updatedQueue) {
              queueRef.current = updatedQueue;
              setQueue(updatedQueue);
            },
          },
        );

        queueRef.current = result.queue;
        setQueue(result.queue);

        for (const d of touchedDomains) {
          invalidatedDomainsRef.current.add(d);
        }

        if (result.authExpired) {
          setAuthState('expired');
        } else if (result.offline) {
          setConnectivity('offline');
        } else if (result.syncedCount > 0) {
          setConnectivity('online');
          setAuthState('authenticated');
        }

        return {
          authExpired: result.authExpired,
          offline: result.offline,
          synced: result.syncedCount > 0,
        };
      } finally {
        setSyncingQueue(false);
      }
    },
    [executeRemoteOperation],
  );

  const fetchBooksPage = useCallback(
    async (filter: BooksFilter, cursor: string | null, append: boolean) => {
      const sessionSignal = session.current?.signal;
      if (!sessionSignal || sessionSignal.aborted) return;

      if (!append) {
        booksAbortRef.current?.abort();
      }
      const controller = new AbortController();
      booksAbortRef.current = controller;
      const onSessionAbort = () => controller.abort();
      sessionSignal.addEventListener('abort', onSessionAbort, { once: true });

      const seq = ++booksSeqRef.current;
      if (append) {
        setBooksLoadingMore(true);
      } else {
        setBooksLoading(true);
      }
      setBooksError(null);
      setQueryState('books', { status: 'loading', error: null, errorKind: null });

      try {
        const res = await client.GET('/v1/books', {
          params: {
            query: {
              limit: DEFAULT_LIBRARY_PAGE_SIZE,
              ...(filter.status !== 'all' ? { status: filter.status } : {}),
              ...(filter.query.trim() ? { q: filter.query.trim() } : {}),
              ...(filter.tag.trim() ? { tag: filter.tag.trim() } : {}),
              ...(filter.collectionId.trim() ? { collectionId: filter.collectionId.trim() } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== booksSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar os livros.',
          });
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setBooksError(classified.message);
          setQueryState('books', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.books.length > 0,
          });
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        invalidatedDomainsRef.current.delete('books');
        booksLoadedOnceRef.current = true;
        setConnectivity('online');
        setAuthState('authenticated');
        if (isBooksFilterActive(filter)) {
          setFilteredBooks((prev) =>
            append
              ? mergeUniqueById(prev ?? [], nextItems)
              : mergeServerItemsWithPending(
                  nextItems,
                  stateRef.current.books,
                  'book',
                  queueRef.current,
                ),
          );
        } else {
          setFilteredBooks(null);
          setState((prev) => ({
            ...prev,
            books: append
              ? mergeUniqueById(prev.books, nextItems)
              : mergeServerItemsWithPending(nextItems, prev.books, 'book', queueRef.current),
          }));
        }
        setBooksNextCursor(nextCur);
        setBooksHasMore(Boolean(nextCur));
        setQueryState('books', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (controller.signal.aborted || seq !== booksSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const classified = classifyThrownError(err, 'Não foi possível carregar os livros.');
        if (classified.kind === 'auth') {
          setConnectivity('online');
          setAuthState('expired');
        } else if (classified.kind === 'network') {
          setConnectivity('offline');
        }
        setBooksError(classified.message);
        setQueryState('books', {
          status: 'error',
          error: classified.message,
          errorKind: classified.kind,
          fromCache: stateRef.current.books.length > 0,
        });
      } finally {
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === booksSeqRef.current) {
          setBooksLoading(false);
          setBooksLoadingMore(false);
        }
      }
    },
    [client, setQueryState],
  );

  const fetchMediaPage = useCallback(
    async (filter: MediaFilter, cursor: string | null, append: boolean) => {
      const sessionSignal = session.current?.signal;
      if (!sessionSignal || sessionSignal.aborted) return;

      if (!append) {
        mediaAbortRef.current?.abort();
      }
      const controller = new AbortController();
      mediaAbortRef.current = controller;
      const onSessionAbort = () => controller.abort();
      sessionSignal.addEventListener('abort', onSessionAbort, { once: true });

      const seq = ++mediaSeqRef.current;
      if (append) {
        setMediaLoadingMore(true);
      } else {
        setMediaLoading(true);
      }
      setMediaError(null);
      setQueryState('media', { status: 'loading', error: null, errorKind: null });

      try {
        const res = await client.GET('/v1/media', {
          params: {
            query: {
              limit: DEFAULT_LIBRARY_PAGE_SIZE,
              ...(filter.type !== 'all' ? { type: filter.type } : {}),
              ...(filter.status !== 'all' ? { status: filter.status } : {}),
              ...(filter.query.trim() ? { q: filter.query.trim() } : {}),
              ...(filter.collectionId.trim() ? { collectionId: filter.collectionId.trim() } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== mediaSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar as mídias.',
          });
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setMediaError(classified.message);
          setQueryState('media', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.mediaItems.length > 0,
          });
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        invalidatedDomainsRef.current.delete('media');
        mediaLoadedOnceRef.current = true;
        setConnectivity('online');
        setAuthState('authenticated');
        if (isMediaFilterActive(filter)) {
          setFilteredMediaItems((prev) =>
            append
              ? mergeUniqueById(prev ?? [], nextItems)
              : mergeServerItemsWithPending(
                  nextItems,
                  stateRef.current.mediaItems,
                  'media',
                  queueRef.current,
                ),
          );
        } else {
          setFilteredMediaItems(null);
          setState((prev) => ({
            ...prev,
            mediaItems: append
              ? mergeUniqueById(prev.mediaItems, nextItems)
              : mergeServerItemsWithPending(nextItems, prev.mediaItems, 'media', queueRef.current),
          }));
        }
        setMediaNextCursor(nextCur);
        setMediaHasMore(Boolean(nextCur));
        setQueryState('media', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (controller.signal.aborted || seq !== mediaSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const classified = classifyThrownError(err, 'Não foi possível carregar as mídias.');
        if (classified.kind === 'auth') {
          setConnectivity('online');
          setAuthState('expired');
        } else if (classified.kind === 'network') {
          setConnectivity('offline');
        }
        setMediaError(classified.message);
        setQueryState('media', {
          status: 'error',
          error: classified.message,
          errorKind: classified.kind,
          fromCache: stateRef.current.mediaItems.length > 0,
        });
      } finally {
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === mediaSeqRef.current) {
          setMediaLoading(false);
          setMediaLoadingMore(false);
        }
      }
    },
    [client, setQueryState],
  );

  const fetchCollectionsPage = useCallback(
    async (cursor: string | null, append: boolean) => {
      const sessionSignal = session.current?.signal;
      if (!sessionSignal || sessionSignal.aborted) return;

      if (!append) {
        collectionsAbortRef.current?.abort();
      }
      const controller = new AbortController();
      collectionsAbortRef.current = controller;
      const onSessionAbort = () => controller.abort();
      sessionSignal.addEventListener('abort', onSessionAbort, { once: true });

      const seq = ++collectionsSeqRef.current;
      if (append) {
        setCollectionsLoadingMore(true);
      } else {
        setCollectionsLoading(true);
      }
      setCollectionsError(null);
      setQueryState('collections', { status: 'loading', error: null, errorKind: null });

      try {
        const res = await client.GET('/v1/collections', {
          params: {
            query: {
              status: 'all',
              limit: 50,
              ...(cursor ? { cursor } : {}),
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== collectionsSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar as estantes personalizadas.',
          });
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setCollectionsError(classified.message);
          setQueryState('collections', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.collections.length > 0,
          });
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        invalidatedDomainsRef.current.delete('collections');
        collectionsLoadedOnceRef.current = true;
        setConnectivity('online');
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          collections: append ? mergeUniqueById(prev.collections, nextItems) : nextItems,
        }));
        setCollectionsNextCursor(nextCur);
        setCollectionsHasMore(Boolean(nextCur));
        setQueryState('collections', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (controller.signal.aborted || seq !== collectionsSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const classified = classifyThrownError(
          err,
          'Não foi possível carregar as estantes personalizadas.',
        );
        if (classified.kind === 'auth') {
          setConnectivity('online');
          setAuthState('expired');
        } else if (classified.kind === 'network') {
          setConnectivity('offline');
        }
        setCollectionsError(classified.message);
        setQueryState('collections', {
          status: 'error',
          error: classified.message,
          errorKind: classified.kind,
          fromCache: stateRef.current.collections.length > 0,
        });
      } finally {
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === collectionsSeqRef.current) {
          setCollectionsLoading(false);
          setCollectionsLoadingMore(false);
        }
      }
    },
    [client, setQueryState],
  );

  const fetchReadingSummaryInternal = useCallback(
    async (filter: ReadingFilter, signal: AbortSignal) => {
      const seq = ++readingSummarySeqRef.current;
      setReadingSummaryLoading(true);
      setReadingSummaryError(null);
      try {
        const res = await client.GET('/v1/reading/summary', {
          params: {
            query: {
              ...(filter.from ? { from: filter.from } : {}),
              ...(filter.to ? { to: filter.to } : {}),
              ...(filter.bookId ? { bookId: filter.bookId } : {}),
              compare: true,
            },
          },
          signal,
        });
        if (signal.aborted || seq !== readingSummarySeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar o resumo de leituras.',
          });
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setReadingSummaryError(classified.message);
          return;
        }
        const summary = res.data;
        setConnectivity('online');
        setAuthState('authenticated');
        setReadingSummaryRemote(summary);
        setState((prev) => ({
          ...prev,
          readingGoal: summary.goal?.goal ?? null,
        }));
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        const classified = classifyThrownError(
          err,
          'Não foi possível carregar o resumo de leituras.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        else if (classified.kind === 'network') setConnectivity('offline');
        setReadingSummaryError(classified.message);
      } finally {
        if (seq === readingSummarySeqRef.current) {
          setReadingSummaryLoading(false);
        }
      }
    },
    [client],
  );

  const fetchReadingHeatmapInternal = useCallback(
    async (signal: AbortSignal) => {
      const seq = ++readingHeatmapSeqRef.current;
      setReadingHeatmapLoading(true);
      try {
        const to = todayIso();
        const from = shiftCivilDateIso(to, -364);
        const res = await client.GET('/v1/reading/summary', {
          params: {
            query: {
              from,
              to,
              compare: false,
            },
          },
          signal,
        });
        if (signal.aborted || seq !== readingHeatmapSeqRef.current) return;
        if (!res.error && res.response.ok && res.data) {
          setReadingHeatmapRemote(res.data);
        }
      } catch {
        // Heatmap gracefully falls back to cached/local sessions when unavailable.
      } finally {
        if (seq === readingHeatmapSeqRef.current) {
          setReadingHeatmapLoading(false);
        }
      }
    },
    [client],
  );

  const fetchReadingSessionsPage = useCallback(
    async (filter: ReadingFilter, cursor: string | null, append: boolean) => {
      const sessionSignal = session.current?.signal;
      if (!sessionSignal || sessionSignal.aborted) return;

      if (!append) {
        readingAbortRef.current?.abort();
      }
      const controller = new AbortController();
      readingAbortRef.current = controller;
      const onSessionAbort = () => controller.abort();
      sessionSignal.addEventListener('abort', onSessionAbort, { once: true });

      const seq = ++readingSeqRef.current;
      if (append) {
        setReadingSessionsLoadingMore(true);
      } else {
        setReadingSessionsLoading(true);
      }
      setReadingSessionsError(null);
      setQueryState('reading', { status: 'loading', error: null, errorKind: null });

      try {
        const res = await client.GET('/v1/reading/sessions', {
          params: {
            query: {
              limit: DEFAULT_LIBRARY_PAGE_SIZE,
              ...(filter.bookId ? { bookId: filter.bookId } : {}),
              ...(filter.kind !== 'all' ? { kind: filter.kind } : {}),
              ...(filter.from ? { from: filter.from } : {}),
              ...(filter.to ? { to: filter.to } : {}),
              ...(cursor ? { cursor } : {}),
            },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || seq !== readingSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar o histórico de leitura.',
          });
          if (classified.kind === 'auth') {
            setConnectivity('online');
            setAuthState('expired');
          } else if (classified.kind === 'network') {
            setConnectivity('offline');
          }
          setReadingSessionsError(classified.message);
          setQueryState('reading', {
            status: 'error',
            error: classified.message,
            errorKind: classified.kind,
            fromCache: stateRef.current.readingSessions.length > 0,
          });
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        invalidatedDomainsRef.current.delete('reading');
        readingLoadedOnceRef.current = true;
        setConnectivity('online');
        setAuthState('authenticated');
        setState((prev) => {
          const pendingLocal = prev.readingSessions.filter(
            (s) =>
              isPendingEntityId(s.id) &&
              queueRef.current.some(
                (op) => op.entityKind === 'reading_session' && op.entityId === s.id,
              ),
          );
          const merged = append
            ? mergeUniqueById(prev.readingSessions, nextItems)
            : mergeUniqueById(pendingLocal, nextItems);
          return {
            ...prev,
            readingSessions: sortReadingSessionsDesc(merged),
          };
        });
        setReadingNextCursor(nextCur);
        setReadingHasMore(Boolean(nextCur));
        setQueryState('reading', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (controller.signal.aborted || seq !== readingSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const classified = classifyThrownError(
          err,
          'Não foi possível carregar o histórico de leitura.',
        );
        if (classified.kind === 'auth') {
          setConnectivity('online');
          setAuthState('expired');
        } else if (classified.kind === 'network') {
          setConnectivity('offline');
        }
        setReadingSessionsError(classified.message);
        setQueryState('reading', {
          status: 'error',
          error: classified.message,
          errorKind: classified.kind,
          fromCache: stateRef.current.readingSessions.length > 0,
        });
      } finally {
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === readingSeqRef.current) {
          setReadingSessionsLoading(false);
          setReadingSessionsLoadingMore(false);
        }
      }
    },
    [client, setQueryState],
  );

  const flushIfNeeded = useCallback(
    async (signal: AbortSignal): Promise<boolean> => {
      if (queueRef.current.length === 0) return true;
      const flushRes = await flushQueueInternal(signal);
      if (signal.aborted || flushRes.offline || flushRes.authExpired) {
        return false;
      }
      return true;
    },
    [flushQueueInternal],
  );

  const refreshActiveDomains = useCallback(
    async (domainsToRefresh: Iterable<QueryDomain>, force = false) => {
      const requestSignal = session.current?.signal;
      if (!hydrated || !requestSignal || requestSignal.aborted) return;

      const set = new Set(domainsToRefresh);
      const tasks: Promise<unknown>[] = [];

      if (set.has('summary') && (force || requestedDomainsRef.current.has('summary'))) {
        tasks.push(
          fetchSummaryInternal(requestSignal).then(async (summary) => {
            if (
              summary &&
              (requestedDomainsRef.current.has('recentBooks') || set.has('recentBooks'))
            ) {
              await fetchRecentBooksInternal(requestSignal, summary);
            }
          }),
        );
      } else if (
        set.has('recentBooks') &&
        (force || requestedDomainsRef.current.has('recentBooks'))
      ) {
        tasks.push(fetchRecentBooksInternal(requestSignal));
      }

      if (set.has('plans') && (force || requestedDomainsRef.current.has('plans'))) {
        tasks.push(fetchPlansInternal(requestSignal));
      }
      if (set.has('books') && (force || requestedDomainsRef.current.has('books'))) {
        tasks.push(fetchBooksPage(booksFilter, null, false));
      }
      if (set.has('media') && (force || requestedDomainsRef.current.has('media'))) {
        tasks.push(fetchMediaPage(mediaFilter, null, false));
      }
      if (set.has('collections') && (force || requestedDomainsRef.current.has('collections'))) {
        tasks.push(fetchCollectionsPage(null, false));
      }
      if (set.has('reading') && (force || requestedDomainsRef.current.has('reading'))) {
        tasks.push(fetchReadingSessionsPage(readingFilter, null, false));
        tasks.push(fetchReadingSummaryInternal(readingFilter, requestSignal));
        tasks.push(fetchReadingHeatmapInternal(requestSignal));
      }
      if (set.has('activity') && (force || requestedDomainsRef.current.has('activity'))) {
        const targetPlanId = stateRef.current.activePlanId ?? activityLoadedPlanIdRef.current;
        if (targetPlanId) {
          tasks.push(fetchActivityInternal(requestSignal, targetPlanId));
        }
      }

      await Promise.all(tasks);
    },
    [
      booksFilter,
      fetchActivityInternal,
      fetchBooksPage,
      fetchCollectionsPage,
      fetchMediaPage,
      fetchPlansInternal,
      fetchReadingHeatmapInternal,
      fetchReadingSessionsPage,
      fetchReadingSummaryInternal,
      fetchRecentBooksInternal,
      fetchSummaryInternal,
      hydrated,
      mediaFilter,
      readingFilter,
    ],
  );

  const invalidateDomains = useCallback(
    async (kind: MutationInvalidationKind) => {
      const targets = getInvalidatedDomainsForMutation(kind);
      for (const domain of targets) {
        invalidatedDomainsRef.current.add(domain);
      }

      const immediate: QueryDomain[] = [];
      for (const domain of targets) {
        if (domain === 'summary') {
          immediate.push('summary');
        } else if (domain === 'recentBooks' && requestedDomainsRef.current.has('recentBooks')) {
          immediate.push('recentBooks');
        }
      }
      if (immediate.length > 0) {
        await refreshActiveDomains(immediate, true);
      }
    },
    [refreshActiveDomains],
  );

  const ensureDashboardLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest =
      !requestedDomainsRef.current.has('summary') ||
      !requestedDomainsRef.current.has('recentBooks');
    requestedDomainsRef.current.add('summary');
    requestedDomainsRef.current.add('recentBooks');

    const needSummary =
      firstRequest ||
      invalidatedDomainsRef.current.has('summary') ||
      !stateRef.current.dashboardSummary;
    const needRecent = firstRequest || invalidatedDomainsRef.current.has('recentBooks');
    if (!needSummary && !needRecent) return;

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;

    const cachedSummary = stateRef.current.dashboardSummary;
    const canParallelizeRecent =
      needSummary &&
      Boolean(cachedSummary) &&
      (shouldLoadDashboardRecentBooks(cachedSummary as DashboardSummaryData) ||
        stateRef.current.recentBooks.length > 0);

    if (canParallelizeRecent) {
      const [summary] = await Promise.all([
        fetchSummaryInternal(requestSignal),
        fetchRecentBooksInternal(requestSignal, cachedSummary),
      ]);
      if (requestSignal.aborted) return;
      if (summary && !shouldLoadDashboardRecentBooks(summary as DashboardSummaryData)) {
        setState((prev) => (prev.recentBooks.length === 0 ? prev : { ...prev, recentBooks: [] }));
      }
      return;
    }

    const summary = needSummary
      ? await fetchSummaryInternal(requestSignal)
      : stateRef.current.dashboardSummary;
    if (requestSignal.aborted) return;

    if (summary) {
      await fetchRecentBooksInternal(requestSignal, summary);
    } else if (needRecent && stateRef.current.dashboardSummary) {
      await fetchRecentBooksInternal(requestSignal, stateRef.current.dashboardSummary);
    }
  }, [fetchRecentBooksInternal, fetchSummaryInternal, flushIfNeeded, hydrated]);

  const ensureBooksLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest = !requestedDomainsRef.current.has('books');
    requestedDomainsRef.current.add('books');
    const needSummary =
      !stateRef.current.dashboardSummary || invalidatedDomainsRef.current.has('summary');
    const needBooks =
      firstRequest || !booksLoadedOnceRef.current || invalidatedDomainsRef.current.has('books');
    if (!needSummary && !needBooks) {
      return;
    }

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;

    await Promise.all([
      needSummary ? fetchSummaryInternal(requestSignal) : Promise.resolve(null),
      needBooks ? fetchBooksPage(booksFilter, null, false) : Promise.resolve(),
    ]);
  }, [booksFilter, fetchBooksPage, fetchSummaryInternal, flushIfNeeded, hydrated]);

  const ensureMediaLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest = !requestedDomainsRef.current.has('media');
    requestedDomainsRef.current.add('media');
    const needSummary =
      !stateRef.current.dashboardSummary || invalidatedDomainsRef.current.has('summary');
    const needMedia =
      firstRequest || !mediaLoadedOnceRef.current || invalidatedDomainsRef.current.has('media');
    if (!needSummary && !needMedia) return;

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;

    await Promise.all([
      needSummary ? fetchSummaryInternal(requestSignal) : Promise.resolve(null),
      needMedia ? fetchMediaPage(mediaFilter, null, false) : Promise.resolve(),
    ]);
  }, [fetchMediaPage, fetchSummaryInternal, flushIfNeeded, hydrated, mediaFilter]);

  const ensureCollectionsLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest = !requestedDomainsRef.current.has('collections');
    requestedDomainsRef.current.add('collections');
    if (
      !firstRequest &&
      collectionsLoadedOnceRef.current &&
      !invalidatedDomainsRef.current.has('collections')
    ) {
      return;
    }

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;
    await fetchCollectionsPage(null, false);
  }, [fetchCollectionsPage, flushIfNeeded, hydrated]);

  const ensureReadingLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest = !requestedDomainsRef.current.has('reading');
    requestedDomainsRef.current.add('reading');
    if (
      !firstRequest &&
      readingLoadedOnceRef.current &&
      !invalidatedDomainsRef.current.has('reading')
    ) {
      return;
    }

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;

    await Promise.all([
      fetchReadingSessionsPage(readingFilter, null, false),
      fetchReadingSummaryInternal(readingFilter, requestSignal),
      fetchReadingHeatmapInternal(requestSignal),
    ]);
  }, [
    fetchReadingHeatmapInternal,
    fetchReadingSessionsPage,
    fetchReadingSummaryInternal,
    flushIfNeeded,
    hydrated,
    readingFilter,
  ]);

  const ensurePlansLoaded = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;

    const firstRequest = !requestedDomainsRef.current.has('plans');
    requestedDomainsRef.current.add('plans');
    if (
      !firstRequest &&
      stateRef.current.plans.length > 0 &&
      !invalidatedDomainsRef.current.has('plans')
    ) {
      return;
    }

    const ok = await flushIfNeeded(requestSignal);
    if (!ok || requestSignal.aborted) return;
    await fetchPlansInternal(requestSignal);
  }, [fetchPlansInternal, flushIfNeeded, hydrated]);

  const ensureActivityLoaded = useCallback(
    async (planId?: string) => {
      const requestSignal = session.current?.signal;
      if (!hydrated || !requestSignal || requestSignal.aborted) return;

      const targetPlanId = planId ?? stateRef.current.activePlanId;
      if (!targetPlanId) return;

      requestedDomainsRef.current.add('activity');
      if (
        activityLoadedPlanIdRef.current === targetPlanId &&
        stateRef.current.activity?.planId === targetPlanId &&
        !invalidatedDomainsRef.current.has('activity')
      ) {
        return;
      }

      const ok = await flushIfNeeded(requestSignal);
      if (!ok || requestSignal.aborted) return;
      await fetchActivityInternal(requestSignal, targetPlanId);
    },
    [fetchActivityInternal, flushIfNeeded, hydrated],
  );

  const syncFromApi = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const run = (async () => {
      try {
        if (queueRef.current.length > 0) {
          setConnectivity('checking');
          const flushRes = await flushQueueInternal(requestSignal);
          if (requestSignal.aborted || flushRes.offline || flushRes.authExpired) {
            return;
          }
        }
        const activeDomains = Array.from(requestedDomainsRef.current);
        if (activeDomains.length > 0) {
          await refreshActiveDomains(activeDomains, true);
        }
      } finally {
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = run;
    return run;
  }, [flushQueueInternal, hydrated, refreshActiveDomains]);

  useEffect(() => {
    if (!hydrated) return;
    if (queueRef.current.length > 0) {
      void syncFromApi();
    }
  }, [hydrated, syncFromApi]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleOffline = () => {
      setConnectivity('offline');
    };
    const handleOnline = () => {
      if (queueRef.current.length > 0 || requestedDomainsRef.current.size > 0) {
        void syncFromApi();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [syncFromApi]);

  const syncNow = useCallback(async () => {
    await syncFromApi();
  }, [syncFromApi]);

  const retryDashboard = useCallback(async () => {
    invalidatedDomainsRef.current.add('summary');
    invalidatedDomainsRef.current.add('recentBooks');
    await ensureDashboardLoaded();
  }, [ensureDashboardLoaded]);

  const retryRecentBooks = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (!requestSignal || requestSignal.aborted) return;
    requestedDomainsRef.current.add('recentBooks');
    invalidatedDomainsRef.current.add('recentBooks');
    await fetchRecentBooksInternal(requestSignal);
  }, [fetchRecentBooksInternal]);

  const retryPlans = useCallback(async () => {
    invalidatedDomainsRef.current.add('plans');
    await ensurePlansLoaded();
  }, [ensurePlansLoaded]);

  const retryOperation = useCallback(
    async (opId: string, options?: { regenerateIdempotencyKey?: boolean }) => {
      const nextQueue = prepareOperationForRetry(queueRef.current, opId, options);
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      await syncFromApi();
    },
    [syncFromApi],
  );

  const discardOperation = useCallback(
    async (opId: string) => {
      const target = queueRef.current.find((op) => op.id === opId);
      const nextQueue = removeQueueOperation(queueRef.current, opId);
      queueRef.current = nextQueue;
      setQueue(nextQueue);

      if (target?.payload.type === 'book:create') {
        const tempId = target.payload.tempId;
        setState((prev) => ({
          ...prev,
          books: prev.books.filter((book) => book.id !== tempId),
          recentBooks: prev.recentBooks.filter((book) => book.id !== tempId),
        }));
        return;
      }
      if (target?.payload.type === 'media:create') {
        const tempId = target.payload.tempId;
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((item) => item.id !== tempId),
        }));
        return;
      }
      if (target?.payload.type === 'reading_session:create') {
        const tempId = target.payload.tempId;
        setState((prev) => ({
          ...prev,
          readingSessions: prev.readingSessions.filter((item) => item.id !== tempId),
        }));
        return;
      }

      await syncFromApi();
    },
    [syncFromApi],
  );

  useEffect(() => {
    if (!hydrated) return;
    if (!requestedDomainsRef.current.has('books')) return;
    if (!booksLoadedOnceRef.current && booksReloadNonce === 0) return;
    void fetchBooksPage(booksFilter, null, false);
  }, [booksFilter, booksReloadNonce, fetchBooksPage, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    if (!requestedDomainsRef.current.has('media')) return;
    if (!mediaLoadedOnceRef.current && mediaReloadNonce === 0) return;
    void fetchMediaPage(mediaFilter, null, false);
  }, [fetchMediaPage, hydrated, mediaFilter, mediaReloadNonce]);

  useEffect(() => {
    const requestSignal = session.current?.signal;
    if (!hydrated || !requestSignal || requestSignal.aborted) return;
    if (!requestedDomainsRef.current.has('reading')) return;
    if (!readingLoadedOnceRef.current && readingReloadNonce === 0) return;
    void fetchReadingSessionsPage(readingFilter, null, false);
    void fetchReadingSummaryInternal(readingFilter, requestSignal);
  }, [
    fetchReadingSessionsPage,
    fetchReadingSummaryInternal,
    hydrated,
    readingFilter,
    readingReloadNonce,
  ]);

  const setBooksFilter = useCallback((next: Partial<BooksFilter>) => {
    const prev = booksFilterRef.current;
    const merged: BooksFilter = {
      status: next.status ?? prev.status,
      query: next.query ?? prev.query,
      tag: next.tag ?? prev.tag,
      collectionId: next.collectionId ?? prev.collectionId,
    };
    if (
      merged.status === prev.status &&
      merged.query === prev.query &&
      merged.tag === prev.tag &&
      merged.collectionId === prev.collectionId
    ) {
      return;
    }
    booksFilterRef.current = merged;
    setBooksFilterState(merged);
    if (!isBooksFilterActive(merged)) {
      setFilteredBooks(null);
    }
    setLocalBooksPages(1);
    setBooksNextCursor(null);
    setBooksError(null);
  }, []);

  const setMediaFilter = useCallback((next: Partial<MediaFilter>) => {
    const prev = mediaFilterRef.current;
    const merged: MediaFilter = {
      type: next.type ?? prev.type,
      status: next.status ?? prev.status,
      query: next.query ?? prev.query,
      collectionId: next.collectionId ?? prev.collectionId,
    };
    if (
      merged.type === prev.type &&
      merged.status === prev.status &&
      merged.query === prev.query &&
      merged.collectionId === prev.collectionId
    ) {
      return;
    }
    mediaFilterRef.current = merged;
    setMediaFilterState(merged);
    if (!isMediaFilterActive(merged)) {
      setFilteredMediaItems(null);
    }
    setLocalMediaPages(1);
    setMediaNextCursor(null);
    setMediaError(null);
  }, []);

  const loadMoreBooks = useCallback(async () => {
    if (connectivity !== 'offline') {
      if (!booksNextCursor || booksLoading || booksLoadingMore) return;
      await fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setLocalBooksPages((prev) => prev + 1);
  }, [booksFilter, booksLoading, booksLoadingMore, booksNextCursor, connectivity, fetchBooksPage]);

  const loadMoreMedia = useCallback(async () => {
    if (connectivity !== 'offline') {
      if (!mediaNextCursor || mediaLoading || mediaLoadingMore) return;
      await fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setLocalMediaPages((prev) => prev + 1);
  }, [connectivity, fetchMediaPage, mediaFilter, mediaLoading, mediaLoadingMore, mediaNextCursor]);

  const retryBooks = useCallback(() => {
    requestedDomainsRef.current.add('books');
    invalidatedDomainsRef.current.add('books');
    if (booksNextCursor && state.books.length > 0) {
      void fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setBooksReloadNonce((n) => n + 1);
  }, [booksFilter, booksNextCursor, fetchBooksPage, state.books.length]);

  const retryMedia = useCallback(() => {
    requestedDomainsRef.current.add('media');
    invalidatedDomainsRef.current.add('media');
    if (mediaNextCursor && state.mediaItems.length > 0) {
      void fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setMediaReloadNonce((n) => n + 1);
  }, [fetchMediaPage, mediaFilter, mediaNextCursor, state.mediaItems.length]);

  const loadMoreCollections = useCallback(async () => {
    if (connectivity === 'offline') return;
    if (!collectionsNextCursor || collectionsLoading || collectionsLoadingMore) return;
    await fetchCollectionsPage(collectionsNextCursor, true);
  }, [
    collectionsLoading,
    collectionsLoadingMore,
    collectionsNextCursor,
    connectivity,
    fetchCollectionsPage,
  ]);

  const retryCollections = useCallback(() => {
    requestedDomainsRef.current.add('collections');
    invalidatedDomainsRef.current.add('collections');
    if (collectionsNextCursor && state.collections.length > 0) {
      void fetchCollectionsPage(collectionsNextCursor, true);
      return;
    }
    void fetchCollectionsPage(null, false);
  }, [collectionsNextCursor, fetchCollectionsPage, state.collections.length]);

  const setReadingFilter = useCallback((next: Partial<ReadingFilter>) => {
    setReadingFilterState((prev) => {
      const merged: ReadingFilter = {
        bookId: next.bookId ?? prev.bookId,
        kind: next.kind ?? prev.kind,
        from: next.from ?? prev.from,
        to: next.to ?? prev.to,
      };
      if (
        merged.bookId === prev.bookId &&
        merged.kind === prev.kind &&
        merged.from === prev.from &&
        merged.to === prev.to
      ) {
        return prev;
      }
      setLocalReadingPages(1);
      setReadingNextCursor(null);
      setReadingSessionsError(null);
      setReadingSummaryError(null);
      return merged;
    });
  }, []);

  const loadMoreReadingSessions = useCallback(async () => {
    if (connectivity !== 'offline') {
      if (!readingNextCursor || readingSessionsLoading || readingSessionsLoadingMore) return;
      await fetchReadingSessionsPage(readingFilter, readingNextCursor, true);
      return;
    }
    setLocalReadingPages((prev) => prev + 1);
  }, [
    connectivity,
    fetchReadingSessionsPage,
    readingFilter,
    readingNextCursor,
    readingSessionsLoading,
    readingSessionsLoadingMore,
  ]);

  const retryReading = useCallback(() => {
    requestedDomainsRef.current.add('reading');
    invalidatedDomainsRef.current.add('reading');
    if (readingNextCursor && state.readingSessions.length > 0) {
      void fetchReadingSessionsPage(readingFilter, readingNextCursor, true);
      return;
    }
    const signal = session.current?.signal;
    if (signal && !signal.aborted) {
      void fetchReadingHeatmapInternal(signal);
    }
    setReadingReloadNonce((n) => n + 1);
  }, [
    fetchReadingHeatmapInternal,
    fetchReadingSessionsPage,
    readingFilter,
    readingNextCursor,
    state.readingSessions.length,
  ]);

  const activePlan = useMemo(
    () =>
      state.plans.find((plan) => plan.id === state.activePlanId && plan.status !== 'archived') ??
      null,
    [state.activePlanId, state.plans],
  );

  const requireRemoteOnline = useCallback((actionLabel: string) => {
    if (authStateRef.current === 'expired') {
      throw new SyncMutationError(
        'Sessão expirada. Entre novamente antes de realizar esta alteração.',
        { kind: 'auth', status: 401, recoverable: true },
      );
    }
    if (
      connectivityRef.current === 'offline' ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      throw new SyncMutationError(
        `Sem conexão com a API para ${actionLabel}. Conecte-se e tente novamente.`,
        { kind: 'network', recoverable: true },
      );
    }
  }, []);

  const setActivePlan = useCallback(
    async (planId: string) => {
      const target = stateRef.current.plans.find((plan) => plan.id === planId);
      if (!target) {
        throw new Error('Plano de leitura não encontrado.');
      }
      if (target.status === 'archived') {
        throw new Error('Planos arquivados não podem ser definidos como ativos.');
      }

      requireRemoteOnline('definir o plano ativo');
      const idempotencyKey = generateIdempotencyKey('active-plan');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const result = await requestForSession((signal) =>
          client.PUT('/v1/bible/active-plan', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: { planId },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível definir o plano ativo na API.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        activityLoadedPlanIdRef.current = null;
        setState((prev) => ({
          ...prev,
          activePlanId: planId,
          activity: null,
        }));
        if (requestedDomainsRef.current.has('activity')) {
          await requestForSession((signal) => fetchActivityInternal(signal, planId));
        }
        void invalidateDomains('bible:plan_change');
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível definir o plano ativo na API.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }
    },
    [
      beginSaving,
      client,
      fetchActivityInternal,
      invalidateDomains,
      requestForSession,
      requireRemoteOnline,
    ],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      requireRemoteOnline('criar o plano de leitura');
      const idempotencyKey = generateIdempotencyKey('plan-create');
      try {
        const result = await requestForSession((signal) =>
          client.POST('/v1/bible/plans', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: input,
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível criar o plano de leitura.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const created = result.data;
        setAuthState('authenticated');
        activityLoadedPlanIdRef.current = null;
        setState((prev) => ({
          ...prev,
          plans: [created, ...prev.plans],
          activePlanId: created.id,
          activity: null,
        }));
        void invalidateDomains('bible:plan_change');
        return created;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível criar o plano de leitura.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const updatePlanSchedule = useCallback(
    async (planId: string, schedule: BiblePlanSchedule): Promise<BiblePlan | null> => {
      requireRemoteOnline('atualizar o calendário do plano');
      const idempotencyKey = generateIdempotencyKey('plan-schedule');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/bible/plans/{planId}', {
            params: {
              path: { planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: { schedule },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível atualizar o calendário do plano.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const updatedPlan = result.data;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)),
        }));
        void invalidateDomains('bible:plan_change');
        return updatedPlan;
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível atualizar o calendário do plano.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const archivePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;
      let updatedPlan: BiblePlan | undefined;

      requireRemoteOnline('arquivar o plano de leitura');
      const idempotencyKey = generateIdempotencyKey('plan-archive');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/bible/plans/{planId}', {
            params: {
              path: { planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: { status: 'archived' },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível arquivar o plano de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        updatedPlan = result.data;
        setAuthState('authenticated');
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível arquivar o plano de leitura.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            stateRef.current.plans.map((p) => (p.id === planId && updatedPlan ? updatedPlan : p)),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (fallback && requestedDomainsRef.current.has('activity')) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        fallbackActivity = actRes?.data ?? null;
        activityLoadedPlanIdRef.current = fallbackActivity ? fallback.id : null;
      } else if (wasActive) {
        activityLoadedPlanIdRef.current = null;
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const nextPlans: BiblePlan[] = prev.plans.map((p) => {
          if (p.id !== planId) return p;
          if (updatedPlan) return updatedPlan;
          return { ...p, status: 'archived' as const, updatedAt: now };
        });
        const nextActiveId =
          prev.activePlanId === planId
            ? (selectFallbackActiveBiblePlan(nextPlans, planId)?.id ?? null)
            : prev.activePlanId;
        return {
          ...prev,
          plans: nextPlans,
          activePlanId: nextActiveId,
          activity: prev.activePlanId === planId ? fallbackActivity : prev.activity,
        };
      });
      void invalidateDomains('bible:plan_change');
    },
    [
      activePlan?.id,
      beginSaving,
      client,
      invalidateDomains,
      requestForSession,
      requireRemoteOnline,
    ],
  );

  const unarchivePlan = useCallback(
    async (planId: string) => {
      const willPromote = activePlan === null;
      let updatedPlan: BiblePlan | undefined;

      requireRemoteOnline('restaurar o plano de leitura');
      const idempotencyKey = generateIdempotencyKey('plan-restore');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/bible/plans/{planId}', {
            params: {
              path: { planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: { status: 'active' },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível restaurar o plano de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        updatedPlan = result.data;
        setAuthState('authenticated');
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível restaurar o plano de leitura.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }

      let promotedActivity: BibleActivity | null = null;
      if (willPromote && requestedDomainsRef.current.has('activity')) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
            signal,
          }),
        );
        promotedActivity = actRes?.data ?? null;
        activityLoadedPlanIdRef.current = promotedActivity ? planId : null;
      }

      const now = new Date().toISOString();
      setState((prev) => {
        const nextPlans: BiblePlan[] = prev.plans.map((p) => {
          if (p.id !== planId) return p;
          if (updatedPlan) return updatedPlan;
          const restoredStatus: BiblePlan['status'] =
            p.completedCount >= TOTAL_BIBLE_CHAPTERS ? 'completed' : 'active';
          return {
            ...p,
            status: restoredStatus,
            finishedAt: restoredStatus === 'completed' ? (p.finishedAt ?? now) : null,
            updatedAt: now,
          };
        });
        const nextActiveId = prev.activePlanId ?? planId;
        return {
          ...prev,
          plans: nextPlans,
          activePlanId: nextActiveId,
          activity: prev.activePlanId === null ? promotedActivity : prev.activity,
        };
      });
      void invalidateDomains('bible:plan_change');
    },
    [activePlan, beginSaving, client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;

      requireRemoteOnline('excluir o plano de leitura');
      const idempotencyKey = generateIdempotencyKey('plan-delete');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/bible/plans/{planId}', {
            params: {
              path: { planId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível excluir o plano de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível excluir o plano de leitura.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            stateRef.current.plans.filter((p) => p.id !== planId),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (fallback && requestedDomainsRef.current.has('activity')) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        fallbackActivity = actRes?.data ?? null;
        activityLoadedPlanIdRef.current = fallbackActivity ? fallback.id : null;
      } else if (wasActive) {
        activityLoadedPlanIdRef.current = null;
      }

      const pendingTimer = chapterTimersByPlanRef.current.get(planId);
      if (pendingTimer !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(pendingTimer);
        chapterTimersByPlanRef.current.delete(planId);
      }
      chapterPendingByPlanRef.current.delete(planId);
      chapterInFlightByPlanRef.current.delete(planId);
      lastConfirmedPlansRef.current.delete(planId);
      if (failedChapterChunksRef.current?.planId === planId) {
        failedChapterChunksRef.current = null;
        setChapterSyncError(null);
      }

      const nextQueue = queueRef.current.filter(
        (op) => !(op.entityKind === 'bible_plan' && op.entityId === planId),
      );
      queueRef.current = nextQueue;
      setQueue(nextQueue);

      setState((prev) => {
        const remaining = prev.plans.filter((p) => p.id !== planId);
        const nextActive =
          prev.activePlanId === planId
            ? (selectFallbackActiveBiblePlan(remaining)?.id ?? null)
            : prev.activePlanId;
        return {
          ...prev,
          plans: remaining,
          activePlanId: nextActive,
          activity: prev.activePlanId === planId ? fallbackActivity : prev.activity,
        };
      });
      void invalidateDomains('bible:plan_change');
    },
    [
      activePlan?.id,
      beginSaving,
      client,
      invalidateDomains,
      requestForSession,
      requireRemoteOnline,
    ],
  );

  const applyOverlayToServerPlan = useCallback(
    (serverPlan: BiblePlan, overlay: PendingChapterMap): BiblePlan => {
      if (countPendingChapters(overlay) === 0) {
        return serverPlan;
      }
      const applied = applyPendingChaptersToMap(serverPlan.completedChapters, overlay);
      const now = new Date().toISOString();
      const { lastRead, ...otherFields } = serverPlan;
      let position = lastRead;
      if (applied.lastAdded) {
        position = {
          bookCode: applied.lastAdded.bookCode,
          chapter: applied.lastAdded.chapter,
          readAt: now,
        };
      } else if (lastRead && applied.modifiedBooks.includes(lastRead.bookCode)) {
        if (!(applied.completedChapters[lastRead.bookCode] ?? []).includes(lastRead.chapter)) {
          position = undefined;
        }
      }
      const nextStatus: BiblePlan['status'] =
        serverPlan.status === 'archived'
          ? 'archived'
          : applied.completedCount >= TOTAL_BIBLE_CHAPTERS
            ? 'completed'
            : 'active';
      return {
        ...otherFields,
        ...(position ? { lastRead: position } : {}),
        completedChapters: applied.completedChapters,
        completedCount: applied.completedCount,
        status: nextStatus,
        finishedAt:
          applied.completedCount >= TOTAL_BIBLE_CHAPTERS ? (serverPlan.finishedAt ?? now) : null,
        updatedAt: serverPlan.updatedAt,
      };
    },
    [],
  );

  const applyLocalChapterItems = useCallback(
    (
      targetPlanId: string,
      items: ReadonlyArray<{ bookCode: string; chapters: readonly number[] }>,
      completed: boolean,
    ) => {
      const pendingOverlay = recordChapterToggles({}, items, completed);
      setState((prev) => {
        let addedDelta = 0;
        let nextCompletedMap: Record<string, number[]> | null = null;
        let updatedTargetPlan = false;

        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== targetPlanId) return plan;
          updatedTargetPlan = true;
          if (!lastConfirmedPlansRef.current.has(plan.id)) {
            lastConfirmedPlansRef.current.set(plan.id, plan);
          }

          const applied = applyPendingChaptersToMap(plan.completedChapters, pendingOverlay);
          addedDelta = applied.addedDelta;
          nextCompletedMap = applied.completedChapters;

          const now = new Date().toISOString();
          const { lastRead, ...otherFields } = plan;
          let position = lastRead;
          if (applied.lastAdded) {
            position = {
              bookCode: applied.lastAdded.bookCode,
              chapter: applied.lastAdded.chapter,
              readAt: now,
            };
          } else if (lastRead && applied.modifiedBooks.includes(lastRead.bookCode)) {
            if (!(applied.completedChapters[lastRead.bookCode] ?? []).includes(lastRead.chapter)) {
              position = undefined;
            }
          }
          const nextStatus: BiblePlan['status'] =
            plan.status === 'archived'
              ? 'archived'
              : applied.completedCount >= TOTAL_BIBLE_CHAPTERS
                ? 'completed'
                : 'active';

          return {
            ...otherFields,
            ...(position ? { lastRead: position } : {}),
            completedChapters: applied.completedChapters,
            completedCount: applied.completedCount,
            status: nextStatus,
            finishedAt:
              applied.completedCount >= TOTAL_BIBLE_CHAPTERS ? (plan.finishedAt ?? now) : null,
            updatedAt: now,
          };
        });

        if (!updatedTargetPlan) return prev;

        let nextDashboardSummary = prev.dashboardSummary;
        if (
          nextCompletedMap &&
          prev.dashboardSummary &&
          prev.activePlanId === targetPlanId &&
          prev.dashboardSummary.bible.activePlanId === targetPlanId
        ) {
          const progress = calculateBibleProgress(nextCompletedMap);
          const bookChapterCounts: Record<string, number> = {};
          for (const [code, list] of Object.entries(nextCompletedMap as Record<string, number[]>)) {
            if (list.length > 0) {
              bookChapterCounts[code] = list.length;
            }
          }
          const todayKey = prev.dashboardSummary.bible.today;
          const prevRecentDays = prev.dashboardSummary.bible.recentDays;
          const nextRecentDays =
            addedDelta > 0 && todayKey && prevRecentDays
              ? {
                  ...prevRecentDays,
                  [todayKey]: (prevRecentDays[todayKey] ?? 0) + addedDelta,
                }
              : prevRecentDays;
          nextDashboardSummary = {
            ...prev.dashboardSummary,
            bible: {
              ...prev.dashboardSummary.bible,
              chaptersRead: progress.completedChapters,
              completedBooks: progress.completedBooks,
              oldTestamentChaptersRead: progress.oldTestament.completed,
              newTestamentChaptersRead: progress.newTestament.completed,
              bookChapterCounts,
              recentDays: nextRecentDays,
            },
          };
        }

        let nextActivity = prev.activity;
        if (addedDelta > 0 && prev.activity && prev.activity.planId === targetPlanId) {
          const dayKey = prev.activity.today;
          if (dayKey && dayKey.startsWith(prev.activity.month)) {
            nextActivity = {
              ...prev.activity,
              days: {
                ...prev.activity.days,
                [dayKey]: (prev.activity.days[dayKey] ?? 0) + addedDelta,
              },
              totalChaptersInMonth: prev.activity.totalChaptersInMonth + addedDelta,
            };
          }
        }

        return {
          ...prev,
          plans: nextPlans,
          dashboardSummary: nextDashboardSummary,
          activity: nextActivity,
        };
      });
    },
    [],
  );

  const enqueueChunkOffline = useCallback(
    (targetPlanId: string, chunk: ChapterToggleBatchChunk, idempotencyKey: string) => {
      let payload: OfflineOperationPayload;
      let opLabel: string;
      if (chunk.kind === 'single') {
        const bookLabel =
          BIBLE_BOOKS.find((b) => b.code === chunk.bookCode)?.namePt ?? chunk.bookCode;
        opLabel = `${chunk.completed ? 'Marcar' : 'Desmarcar'} ${chunk.chapters.length} cap. em ${bookLabel}`;
        payload = {
          type: 'bible:toggle_chapters',
          planId: targetPlanId,
          bookCode: chunk.bookCode,
          chapters: [...chunk.chapters],
          completed: chunk.completed,
        };
      } else {
        const totalChapters = chunk.items.reduce((sum, item) => sum + item.chapters.length, 0);
        opLabel = `${chunk.completed ? 'Concluir' : 'Desmarcar'} leitura em lote (${totalChapters} cap.)`;
        payload = {
          type: 'bible:toggle_chapters_batch',
          planId: targetPlanId,
          items: chunk.items.map((item) => ({
            bookCode: item.bookCode,
            chapters: [...item.chapters],
          })),
          completed: chunk.completed,
        };
      }

      const enq = enqueueOfflineOperation(queueRef.current, {
        idempotencyKey,
        entityKind: 'bible_plan',
        entityId: targetPlanId,
        label: opLabel,
        payload,
      });
      queueRef.current = enq.queue;
      setQueue(enq.queue);
      return enq;
    },
    [],
  );

  const flushChapterTogglesForPlan = useCallback(
    (targetPlanId: string, throwOnError = false): Promise<void> => {
      const existingTimer = chapterTimersByPlanRef.current.get(targetPlanId);
      if (existingTimer !== undefined && typeof window !== 'undefined') {
        window.clearTimeout(existingTimer);
        chapterTimersByPlanRef.current.delete(targetPlanId);
      }

      const activeFlush = chapterFlushPromiseByPlanRef.current.get(targetPlanId);
      if (activeFlush) {
        if (!throwOnError) {
          return activeFlush;
        }
        return activeFlush.then(() => {
          if (countPendingChapters(chapterPendingByPlanRef.current.get(targetPlanId)) > 0) {
            return flushChapterTogglesForPlan(targetPlanId, true);
          }
        });
      }

      const initialPending = chapterPendingByPlanRef.current.get(targetPlanId);
      if (!initialPending || countPendingChapters(initialPending) === 0) {
        return Promise.resolve();
      }

      const run = (async () => {
        const endSaving = beginSaving('bible_plan', targetPlanId);
        try {
          while (true) {
            const pendingSnapshot = chapterPendingByPlanRef.current.get(targetPlanId);
            if (!pendingSnapshot || countPendingChapters(pendingSnapshot) === 0) {
              break;
            }
            chapterPendingByPlanRef.current.delete(targetPlanId);
            chapterInFlightByPlanRef.current.set(targetPlanId, pendingSnapshot);

            const chunks = buildChapterToggleChunks(pendingSnapshot);
            let queuedOffline = false;

            for (let i = 0; i < chunks.length; i += 1) {
              const chunk = chunks[i]!;
              const remainingChunks = chunks.slice(i);
              const payload: OfflineOperationPayload =
                chunk.kind === 'single'
                  ? {
                      type: 'bible:toggle_chapters',
                      planId: targetPlanId,
                      bookCode: chunk.bookCode,
                      chapters: [...chunk.chapters],
                      completed: chunk.completed,
                    }
                  : {
                      type: 'bible:toggle_chapters_batch',
                      planId: targetPlanId,
                      items: chunk.items.map((item) => ({
                        bookCode: item.bookCode,
                        chapters: [...item.chapters],
                      })),
                      completed: chunk.completed,
                    };
              const idempotencyKey = generateIdempotencyKey(
                chunk.kind === 'single' ? 'bible-ch' : 'bible-batch',
              );

              const browserOffline =
                connectivityRef.current === 'offline' ||
                (typeof navigator !== 'undefined' && navigator.onLine === false);
              if (browserOffline) {
                for (const rem of remainingChunks) {
                  enqueueChunkOffline(targetPlanId, rem, generateIdempotencyKey('bible-ch'));
                }
                queuedOffline = true;
                break;
              }

              if (authStateRef.current === 'expired') {
                const authErr = new SyncMutationError(
                  'Sessão expirada. Entre novamente para salvar os capítulos lidos.',
                  { kind: 'auth', status: 401, recoverable: true },
                );
                failedChapterChunksRef.current = { planId: targetPlanId, chunks: remainingChunks };
                setChapterSyncError({
                  planId: targetPlanId,
                  message: authErr.message,
                  recoverable: true,
                });
                const confirmed = lastConfirmedPlansRef.current.get(targetPlanId);
                if (confirmed) {
                  const stillPending = chapterPendingByPlanRef.current.get(targetPlanId) ?? {};
                  const reverted = applyOverlayToServerPlan(confirmed, stillPending);
                  setState((prev) => ({
                    ...prev,
                    plans: prev.plans.map((p) => (p.id === reverted.id ? reverted : p)),
                  }));
                }
                if (throwOnError) throw authErr;
                return;
              }

              try {
                const result = await requestForSession((signal) =>
                  executeRemoteOperation(payload, idempotencyKey, signal),
                );
                if (!result?.plan) {
                  // Session aborted (logout/unmount)
                  return;
                }
                const updatedPlan = result.plan;
                lastConfirmedPlansRef.current.set(updatedPlan.id, updatedPlan);
                setAuthState('authenticated');
                setConnectivity('online');

                let overlay: PendingChapterMap = {};
                for (let j = i + 1; j < chunks.length; j += 1) {
                  overlay = mergePendingChapterMaps(overlay, chunkToPendingMap(chunks[j]!));
                }
                const newerPending = chapterPendingByPlanRef.current.get(targetPlanId);
                if (newerPending) {
                  overlay = mergePendingChapterMaps(overlay, newerPending);
                }

                // Update in-flight map so any concurrent fetchPlans overlays remaining chunks only.
                let stillInFlight: PendingChapterMap = {};
                for (let j = i + 1; j < chunks.length; j += 1) {
                  stillInFlight = mergePendingChapterMaps(
                    stillInFlight,
                    chunkToPendingMap(chunks[j]!),
                  );
                }
                if (countPendingChapters(stillInFlight) > 0) {
                  chapterInFlightByPlanRef.current.set(targetPlanId, stillInFlight);
                } else {
                  chapterInFlightByPlanRef.current.delete(targetPlanId);
                }

                const mergedPlan = applyOverlayToServerPlan(updatedPlan, overlay);
                setState((prev) => ({
                  ...prev,
                  plans: prev.plans.map((p) => (p.id === mergedPlan.id ? mergedPlan : p)),
                }));
                if (failedChapterChunksRef.current?.planId === targetPlanId) {
                  failedChapterChunksRef.current = null;
                  setChapterSyncError(null);
                }
                // Mark summary and activity stale without triggering eager refetch cascades.
                invalidatedDomainsRef.current.add('summary');
                invalidatedDomainsRef.current.add('activity');
              } catch (err) {
                const classified = classifyThrownError(
                  err,
                  'Não foi possível atualizar os capítulos na API.',
                );
                if (classified.kind === 'auth') {
                  setAuthState('expired');
                  failedChapterChunksRef.current = {
                    planId: targetPlanId,
                    chunks: remainingChunks,
                  };
                  setChapterSyncError({
                    planId: targetPlanId,
                    message: classified.message,
                    recoverable: true,
                  });
                  const confirmed = lastConfirmedPlansRef.current.get(targetPlanId);
                  if (confirmed) {
                    const stillPending = chapterPendingByPlanRef.current.get(targetPlanId) ?? {};
                    const reverted = applyOverlayToServerPlan(confirmed, stillPending);
                    setState((prev) => ({
                      ...prev,
                      plans: prev.plans.map((p) => (p.id === reverted.id ? reverted : p)),
                    }));
                  }
                  if (throwOnError) throw classified;
                  return;
                }
                if (shouldQueueOfflineError(classified)) {
                  setConnectivity('offline');
                  for (let r = 0; r < remainingChunks.length; r += 1) {
                    enqueueChunkOffline(
                      targetPlanId,
                      remainingChunks[r]!,
                      r === 0 ? idempotencyKey : generateIdempotencyKey('bible-ch'),
                    );
                  }
                  queuedOffline = true;
                  break;
                }

                failedChapterChunksRef.current = { planId: targetPlanId, chunks: remainingChunks };
                setChapterSyncError({
                  planId: targetPlanId,
                  message: classified.message,
                  recoverable: classified.recoverable,
                });
                const confirmed = lastConfirmedPlansRef.current.get(targetPlanId);
                if (confirmed) {
                  const stillPending = chapterPendingByPlanRef.current.get(targetPlanId) ?? {};
                  const reverted = applyOverlayToServerPlan(confirmed, stillPending);
                  setState((prev) => ({
                    ...prev,
                    plans: prev.plans.map((p) => (p.id === reverted.id ? reverted : p)),
                  }));
                }
                if (throwOnError) throw classified;
                return;
              }
            }

            chapterInFlightByPlanRef.current.delete(targetPlanId);
            if (queuedOffline) {
              break;
            }
          }
        } finally {
          chapterInFlightByPlanRef.current.delete(targetPlanId);
          chapterFlushPromiseByPlanRef.current.delete(targetPlanId);
          endSaving();
        }
      })();

      chapterFlushPromiseByPlanRef.current.set(targetPlanId, run);
      return run;
    },
    [
      applyOverlayToServerPlan,
      beginSaving,
      enqueueChunkOffline,
      executeRemoteOperation,
      requestForSession,
    ],
  );

  const scheduleChapterFlush = useCallback(
    (targetPlanId: string) => {
      if (typeof window === 'undefined') {
        void flushChapterTogglesForPlan(targetPlanId, false);
        return;
      }
      const existing = chapterTimersByPlanRef.current.get(targetPlanId);
      if (existing !== undefined) {
        window.clearTimeout(existing);
      }
      const timer = window.setTimeout(() => {
        chapterTimersByPlanRef.current.delete(targetPlanId);
        void flushChapterTogglesForPlan(targetPlanId, false);
      }, BIBLE_TOGGLE_DEBOUNCE_MS);
      chapterTimersByPlanRef.current.set(targetPlanId, timer);
    },
    [flushChapterTogglesForPlan],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const flushAll = () => {
      const planIds = new Set<string>([
        ...chapterTimersByPlanRef.current.keys(),
        ...chapterPendingByPlanRef.current.keys(),
      ]);
      for (const id of planIds) {
        void flushChapterTogglesForPlan(id, false);
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAll();
      }
    };
    window.addEventListener('pagehide', flushAll);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pagehide', flushAll);
      document.removeEventListener('visibilitychange', handleVisibility);
      flushAll();
    };
  }, [flushChapterTogglesForPlan]);

  const dismissChapterSyncError = useCallback(() => {
    failedChapterChunksRef.current = null;
    setChapterSyncError(null);
  }, []);

  const retryChapterSync = useCallback(async () => {
    const failed = failedChapterChunksRef.current;
    if (!failed || failed.chunks.length === 0) return;
    const { planId, chunks } = failed;
    failedChapterChunksRef.current = null;
    setChapterSyncError(null);

    let overlay: PendingChapterMap = chapterPendingByPlanRef.current.get(planId) ?? {};
    for (const chunk of chunks) {
      const chunkMap = chunkToPendingMap(chunk);
      overlay = mergePendingChapterMaps(overlay, chunkMap);
      const items =
        chunk.kind === 'single'
          ? [{ bookCode: chunk.bookCode, chapters: chunk.chapters }]
          : chunk.items;
      applyLocalChapterItems(planId, items, chunk.completed);
    }
    chapterPendingByPlanRef.current.set(planId, overlay);
    await flushChapterTogglesForPlan(planId, true);
  }, [applyLocalChapterItems, flushChapterTogglesForPlan]);

  const executeChapterMutation = useCallback(
    async (
      targetPlan: BiblePlan,
      items: Array<{ bookCode: string; chapters: number[] }>,
      completed: boolean,
      payload: OfflineOperationPayload,
      opLabel: string,
      idempotencyKey: string,
      options?: { coalesce?: boolean },
    ): Promise<MutationOutcome> => {
      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para salvar os capítulos lidos.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (browserOffline) {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'bible_plan',
          entityId: targetPlan.id,
          label: opLabel,
          payload,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        applyLocalChapterItems(targetPlan.id, items, completed);
        return {
          status: 'queued' as const,
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      }

      const shouldCoalesce = Boolean(options?.coalesce);
      const inFlight = chapterInFlightByPlanRef.current.has(targetPlan.id);
      const baselineMap =
        shouldCoalesce && !inFlight
          ? lastConfirmedPlansRef.current.get(targetPlan.id)?.completedChapters
          : undefined;

      // Apply optimistically immediately so chapter toggles feel instantaneous.
      applyLocalChapterItems(targetPlan.id, items, completed);

      const currentPending = chapterPendingByPlanRef.current.get(targetPlan.id) ?? {};
      const nextPending = recordChapterToggles(currentPending, items, completed, baselineMap);
      if (countPendingChapters(nextPending) === 0) {
        chapterPendingByPlanRef.current.delete(targetPlan.id);
        const timer = chapterTimersByPlanRef.current.get(targetPlan.id);
        if (timer !== undefined && typeof window !== 'undefined') {
          window.clearTimeout(timer);
          chapterTimersByPlanRef.current.delete(targetPlan.id);
        }
        return { status: 'saved' };
      }

      chapterPendingByPlanRef.current.set(targetPlan.id, nextPending);

      if (shouldCoalesce) {
        scheduleChapterFlush(targetPlan.id);
        return { status: 'saved' };
      }

      await flushChapterTogglesForPlan(targetPlan.id, true);
      const queuedAfterError = queueRef.current.some(
        (op) => op.entityKind === 'bible_plan' && op.entityId === targetPlan.id,
      );
      return { status: queuedAfterError ? 'queued' : 'saved' };
    },
    [applyLocalChapterItems, flushChapterTogglesForPlan, scheduleChapterFlush],
  );

  const toggleChapters = useCallback(
    async (
      bookCode: string,
      chapters: number[],
      completed: boolean,
      planId?: string,
    ): Promise<MutationOutcome> => {
      const targetPlan =
        (planId ? stateRef.current.plans.find((p) => p.id === planId) : activePlan) ?? null;
      if (!targetPlan || chapters.length === 0) {
        return { status: 'saved' };
      }
      const bookLabel = BIBLE_BOOKS.find((b) => b.code === bookCode)?.namePt ?? bookCode;
      const opLabel = `${completed ? 'Marcar' : 'Desmarcar'} ${chapters.length} cap. em ${bookLabel}`;
      return executeChapterMutation(
        targetPlan,
        [{ bookCode, chapters }],
        completed,
        {
          type: 'bible:toggle_chapters',
          planId: targetPlan.id,
          bookCode,
          chapters: [...chapters],
          completed,
        },
        opLabel,
        generateIdempotencyKey('bible-ch'),
        { coalesce: chapters.length === 1 },
      );
    },
    [activePlan, executeChapterMutation],
  );

  const toggleChaptersBatch = useCallback(
    async (
      items: Array<{ bookCode: string; chapters: number[] }>,
      completed: boolean,
      planId?: string,
    ): Promise<MutationOutcome> => {
      const targetPlan =
        (planId ? stateRef.current.plans.find((p) => p.id === planId) : activePlan) ?? null;
      const validItems = items.filter((item) => item.chapters.length > 0);
      if (!targetPlan || validItems.length === 0) {
        return { status: 'saved' };
      }
      const totalChapters = validItems.reduce((sum, item) => sum + item.chapters.length, 0);
      const opLabel = `${completed ? 'Concluir' : 'Desmarcar'} leitura em lote (${totalChapters} cap.)`;
      return executeChapterMutation(
        targetPlan,
        validItems.map((item) => ({ bookCode: item.bookCode, chapters: [...item.chapters] })),
        completed,
        {
          type: 'bible:toggle_chapters_batch',
          planId: targetPlan.id,
          items: validItems.map((item) => ({
            bookCode: item.bookCode,
            chapters: [...item.chapters],
          })),
          completed,
        },
        opLabel,
        generateIdempotencyKey('bible-batch'),
      );
    },
    [activePlan, executeChapterMutation],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean, planId?: string): Promise<MutationOutcome> => {
      const total = bookChapterCountMap.get(bookCode);
      if (!total) {
        return { status: 'saved' };
      }
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      return toggleChapters(bookCode, chapters, completed, planId);
    },
    [toggleChapters],
  );

  const readBooksForImport = useCallback(
    () =>
      requestForSession(async (signal) => {
        const books: BookItem[] = [];
        let cursor: string | undefined;
        do {
          const response = await client.GET('/v1/books', {
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            signal,
          });
          if (!response.response.ok || !response.data) {
            throw new Error('Não foi possível carregar a estante completa.');
          }
          books.push(...response.data.items);
          cursor = response.data.nextCursor ?? undefined;
        } while (cursor);
        return { books, signal };
      }),
    [requestForSession],
  );

  const addBook = useCallback(
    async (input: CreateBookInput, importKey?: string): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para salvar o livro.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = importKey ?? generateIdempotencyKey('book-create');
      const tempId = createPendingEntityId('book');
      const payload: OfflineOperationPayload = {
        type: 'book:create',
        tempId,
        input,
      };

      const queueOffline = () => {
        const localBook = buildLocalBook<BookItem>(tempId, input, now);
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'book',
          entityId: tempId,
          label: `Adicionar "${input.title}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        setState((prev) => ({
          ...prev,
          books: matchesBookFilter(localBook, booksFilter)
            ? [localBook, ...prev.books]
            : prev.books,
        }));
        return {
          status: 'queued' as const,
          data: localBook,
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('book', tempId);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.book) {
          return { status: 'saved' };
        }
        const savedBook = result.book;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: matchesBookFilter(savedBook, booksFilter)
            ? mergeUniqueById([savedBook], prev.books)
            : prev.books,
        }));
        void invalidateDomains('book:create');
        return { status: 'saved', data: savedBook };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível salvar o livro na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [
      beginSaving,
      booksFilter,
      executeRemoteOperation,
      invalidateDomains,
      requestForSession,
      syncMode,
    ],
  );

  const updateBook = useCallback(
    async (bookId: string, patch: UpdateBookInput): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para salvar as alterações do livro.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const existingBook = stateRef.current.books.find((book) => book.id === bookId);
      const idempotencyKey = generateIdempotencyKey('book-patch');
      const payload: OfflineOperationPayload = {
        type: 'book:update',
        bookId,
        patch,
      };

      const queueOffline = () => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'book',
          entityId: bookId,
          label: `Atualizar "${existingBook?.title ?? 'livro'}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        let updatedLocal: BookItem | undefined;
        setState((prev) => ({
          ...prev,
          books: prev.books.map((book) => {
            if (book.id !== bookId) return book;
            updatedLocal = applyBookPatchLocally(book, patch, now);
            return updatedLocal;
          }),
        }));
        return {
          status: 'queued' as const,
          ...(updatedLocal ? { data: updatedLocal } : {}),
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        isPendingEntityId(bookId);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('book', bookId);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.book) {
          return { status: 'saved' };
        }
        const savedBook = result.book;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: matchesBookFilter(savedBook, booksFilter)
            ? prev.books.some((book) => book.id === bookId)
              ? prev.books.map((book) => (book.id === bookId ? savedBook : book))
              : mergeUniqueById([savedBook], prev.books)
            : prev.books.filter((book) => book.id !== bookId),
        }));
        void invalidateDomains('book:update');
        return { status: 'saved', data: savedBook };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível atualizar o livro na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, booksFilter, executeRemoteOperation, invalidateDomains, requestForSession],
  );

  const deleteBook = useCallback(
    async (bookId: string): Promise<MutationOutcome> => {
      const existingBook = stateRef.current.books.find((book) => book.id === bookId);
      const removedCols = new Set(existingBook?.collectionIds ?? []);
      const applyBookDeletion = (prev: PersistedState): PersistedState => ({
        ...prev,
        books: prev.books.filter((book) => book.id !== bookId),
        recentBooks: prev.recentBooks.filter((book) => book.id !== bookId),
        collections:
          removedCols.size === 0
            ? prev.collections
            : prev.collections.map((col) =>
                removedCols.has(col.id)
                  ? { ...col, itemCount: Math.max(0, col.itemCount - 1) }
                  : col,
              ),
      });

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para excluir este livro.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = generateIdempotencyKey('book-del');
      const payload: OfflineOperationPayload = {
        type: 'book:delete',
        bookId,
      };

      const queueOffline = () => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'book',
          entityId: bookId,
          label: `Excluir "${existingBook?.title ?? 'livro'}"`,
          payload,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        setState(applyBookDeletion);
        return {
          status: enq.droppedPendingCreate ? ('saved' as const) : ('queued' as const),
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      if (
        isPendingEntityId(bookId) ||
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)
      ) {
        return queueOffline();
      }

      const endSaving = beginSaving('book', bookId);
      try {
        await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        setAuthState('authenticated');
        setState(applyBookDeletion);
        void invalidateDomains('book:delete');
        return { status: 'saved' };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível excluir o livro na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, executeRemoteOperation, invalidateDomains, requestForSession],
  );

  const listBookQuotes = useCallback(
    async (
      bookId: string,
      params?: { limit?: number; cursor?: string | null },
    ): Promise<{ items: BookQuote[]; nextCursor: string | null }> => {
      if (isPendingEntityId(bookId)) {
        return { items: [], nextCursor: null };
      }
      const limit = params?.limit ?? 10;
      const res = await requestForSession((signal) =>
        client.GET('/v1/books/{bookId}/quotes', {
          params: {
            path: { bookId },
            query: {
              limit,
              ...(params?.cursor ? { cursor: params.cursor } : {}),
            },
          },
          signal,
        }),
      );
      if (!res) {
        return { items: [], nextCursor: null };
      }
      if (res.error || !res.response.ok || !res.data) {
        const classified = classifyHttpError({
          status: res.response.status,
          error: res.error,
          responseHeaders: res.response.headers,
          fallbackMessage: 'Não foi possível carregar as citações do livro.',
        });
        if (classified.kind === 'auth') setAuthState('expired');
        throw classified;
      }
      setAuthState('authenticated');
      return {
        items: res.data.items,
        nextCursor: res.data.nextCursor ?? null,
      };
    },
    [client, requestForSession],
  );

  const listBookReadingSessions = useCallback(
    async (
      bookId: string,
      params?: { limit?: number; cursor?: string | null },
    ): Promise<{ items: ReadingSession[]; nextCursor: string | null }> => {
      if (isPendingEntityId(bookId)) {
        const local = sortReadingSessionsDesc(
          stateRef.current.readingSessions.filter((session) => session.bookId === bookId),
        );
        return { items: local, nextCursor: null };
      }
      const limit = params?.limit ?? 10;
      const res = await requestForSession((signal) =>
        client.GET('/v1/reading/sessions', {
          params: {
            query: {
              bookId,
              limit,
              ...(params?.cursor ? { cursor: params.cursor } : {}),
            },
          },
          signal,
        }),
      );
      if (!res) {
        return { items: [], nextCursor: null };
      }
      if (res.error || !res.response.ok || !res.data) {
        const classified = classifyHttpError({
          status: res.response.status,
          error: res.error,
          responseHeaders: res.response.headers,
          fallbackMessage: 'Não foi possível carregar as sessões de leitura deste livro.',
        });
        if (classified.kind === 'auth') setAuthState('expired');
        throw classified;
      }
      setAuthState('authenticated');
      return {
        items: res.data.items,
        nextCursor: res.data.nextCursor ?? null,
      };
    },
    [client, requestForSession],
  );

  const createBookQuote = useCallback(
    async (bookId: string, input: CreateBookQuoteInput): Promise<BookQuote | null> => {
      requireRemoteOnline('salvar a citação');
      if (isPendingEntityId(bookId)) {
        throw new SyncMutationError(
          'Sincronize este livro antes de salvar citações vinculadas a ele.',
          { kind: 'validation', status: 400, recoverable: false },
        );
      }
      const idempotencyKey = generateIdempotencyKey('book-quote-create');
      const endSaving = beginSaving('book', bookId);
      try {
        const result = await requestForSession((signal) =>
          client.POST('/v1/books/{bookId}/quotes', {
            params: {
              path: { bookId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: input,
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível salvar a citação.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const created = result.data;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: prev.books.map((book) =>
            book.id === bookId ? { ...book, quotesCount: book.quotesCount + 1 } : book,
          ),
          recentBooks: prev.recentBooks.map((book) =>
            book.id === bookId ? { ...book, quotesCount: book.quotesCount + 1 } : book,
          ),
        }));
        return created;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível salvar a citação.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, client, requestForSession, requireRemoteOnline],
  );

  const deleteBookQuote = useCallback(
    async (bookId: string, quoteId: string): Promise<void> => {
      requireRemoteOnline('remover a citação');
      const idempotencyKey = generateIdempotencyKey('book-quote-del');
      const endSaving = beginSaving('book', bookId);
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/books/{bookId}/quotes/{quoteId}', {
            params: {
              path: { bookId, quoteId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível remover a citação.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: prev.books.map((book) =>
            book.id === bookId ? { ...book, quotesCount: Math.max(0, book.quotesCount - 1) } : book,
          ),
          recentBooks: prev.recentBooks.map((book) =>
            book.id === bookId ? { ...book, quotesCount: Math.max(0, book.quotesCount - 1) } : book,
          ),
        }));
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível remover a citação.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, client, requestForSession, requireRemoteOnline],
  );

  const searchExternalBooks = useCallback(
    (query: string, options?: { limit?: number; signal?: AbortSignal }) =>
      searchGoogleBooks(query, {
        client,
        apiOnline,
        ...(options?.limit !== undefined ? { limit: options.limit } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      }),
    [apiOnline, client],
  );

  const discoverExternalMediaItems = useCallback(
    (type: CatalogMediaType, options?: MediaCatalogOptions) =>
      discoverMediaCatalog(client, type, options),
    [client],
  );

  const searchExternalMediaItems = useCallback(
    (type: CatalogMediaType, query: string, options?: MediaCatalogOptions) =>
      searchMediaCatalog(client, type, query, options),
    [client],
  );

  const readMediaForImport = useCallback(
    () =>
      requestForSession(async (signal) => {
        const items: MediaItem[] = [];
        let cursor: string | undefined;
        do {
          const response = await client.GET('/v1/media', {
            params: { query: { limit: 50, ...(cursor ? { cursor } : {}) } },
            signal,
          });
          if (!response.response.ok || !response.data) {
            throw new Error('Não foi possível carregar a lista completa de mídias.');
          }
          items.push(...response.data.items);
          cursor = response.data.nextCursor ?? undefined;
        } while (cursor);
        return { items, signal };
      }),
    [requestForSession],
  );

  const addMediaItem = useCallback(
    async (
      input: CreateMediaItemInput,
      importKey?: string,
    ): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para salvar a mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = importKey ?? generateIdempotencyKey('media-create');
      const tempId = createPendingEntityId('media');
      const payload: OfflineOperationPayload = {
        type: 'media:create',
        tempId,
        input,
      };

      const queueOffline = () => {
        const localItem = buildLocalMediaItem<MediaItem>(tempId, input, now);
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'media',
          entityId: tempId,
          label: `Adicionar "${input.title}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        setState((prev) => ({
          ...prev,
          mediaItems: matchesMediaFilter(localItem, mediaFilter)
            ? [localItem, ...prev.mediaItems]
            : prev.mediaItems,
        }));
        return {
          status: 'queued' as const,
          data: localItem,
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('media', tempId);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.media) {
          return { status: 'saved' };
        }
        const savedItem = result.media;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          mediaItems: matchesMediaFilter(savedItem, mediaFilter)
            ? mergeUniqueById([savedItem], prev.mediaItems)
            : prev.mediaItems,
        }));
        void invalidateDomains('media:create');
        return { status: 'saved', data: savedItem };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível salvar a mídia na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, executeRemoteOperation, invalidateDomains, mediaFilter, requestForSession],
  );

  const updateMediaItem = useCallback(
    async (itemId: string, patch: UpdateMediaItemInput): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para atualizar esta mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const existingItem = stateRef.current.mediaItems.find((item) => item.id === itemId);
      const idempotencyKey = generateIdempotencyKey('media-patch');
      const payload: OfflineOperationPayload = {
        type: 'media:update',
        itemId,
        patch,
      };

      const queueOffline = () => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'media',
          entityId: itemId,
          label: `Atualizar "${existingItem?.title ?? 'mídia'}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        let updatedLocal: MediaItem | undefined;
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.map((item) => {
            if (item.id !== itemId) return item;
            updatedLocal = applyMediaPatchLocally(item, patch, now);
            return updatedLocal;
          }),
        }));
        return {
          status: 'queued' as const,
          ...(updatedLocal ? { data: updatedLocal } : {}),
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        isPendingEntityId(itemId);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('media', itemId);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.media) {
          return { status: 'saved' };
        }
        const savedItem = result.media;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          mediaItems: matchesMediaFilter(savedItem, mediaFilter)
            ? prev.mediaItems.some((item) => item.id === itemId)
              ? prev.mediaItems.map((item) => (item.id === itemId ? savedItem : item))
              : mergeUniqueById([savedItem], prev.mediaItems)
            : prev.mediaItems.filter((item) => item.id !== itemId),
        }));
        void invalidateDomains('media:update');
        return { status: 'saved', data: savedItem };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível atualizar a mídia na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, executeRemoteOperation, invalidateDomains, mediaFilter, requestForSession],
  );

  const deleteMediaItem = useCallback(
    async (itemId: string): Promise<MutationOutcome> => {
      const existingItem = stateRef.current.mediaItems.find((item) => item.id === itemId);
      const removedCols = new Set(existingItem?.collectionIds ?? []);
      const applyMediaDeletion = (prev: PersistedState): PersistedState => ({
        ...prev,
        mediaItems: prev.mediaItems.filter((item) => item.id !== itemId),
        collections:
          removedCols.size === 0
            ? prev.collections
            : prev.collections.map((col) =>
                removedCols.has(col.id)
                  ? { ...col, itemCount: Math.max(0, col.itemCount - 1) }
                  : col,
              ),
      });

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para remover esta mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = generateIdempotencyKey('media-del');
      const payload: OfflineOperationPayload = {
        type: 'media:delete',
        itemId,
      };

      const queueOffline = () => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'media',
          entityId: itemId,
          label: `Remover "${existingItem?.title ?? 'mídia'}"`,
          payload,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        setState(applyMediaDeletion);
        return {
          status: enq.droppedPendingCreate ? ('saved' as const) : ('queued' as const),
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      if (
        isPendingEntityId(itemId) ||
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false)
      ) {
        return queueOffline();
      }

      const endSaving = beginSaving('media', itemId);
      try {
        await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        setAuthState('authenticated');
        setState(applyMediaDeletion);
        void invalidateDomains('media:delete');
        return { status: 'saved' };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível remover a mídia na API.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [beginSaving, executeRemoteOperation, invalidateDomains, requestForSession],
  );

  const createCollection = useCallback(
    async (input: CreateCollectionInput): Promise<Collection | null> => {
      requireRemoteOnline('criar a estante');
      const idempotencyKey = generateIdempotencyKey('col-create');
      try {
        const result = await requestForSession((signal) =>
          client.POST('/v1/collections', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: input,
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível criar a estante.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const created = result.data;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          collections: mergeUniqueById([created], prev.collections),
        }));
        void invalidateDomains('collection:change');
        return created;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível criar a estante.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const updateCollection = useCallback(
    async (collectionId: string, patch: UpdateCollectionInput): Promise<Collection | null> => {
      requireRemoteOnline('atualizar a estante');
      const idempotencyKey = generateIdempotencyKey('col-patch');
      try {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/collections/{collectionId}', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: patch,
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível atualizar a estante.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const updated = result.data;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          collections: prev.collections.map((c) => (c.id === collectionId ? updated : c)),
        }));
        void invalidateDomains('collection:change');
        return updated;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível atualizar a estante.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const deleteCollection = useCallback(
    async (collectionId: string): Promise<void> => {
      const stripCollection = (prev: PersistedState): PersistedState => ({
        ...prev,
        collections: prev.collections.filter((c) => c.id !== collectionId),
        books: prev.books.map((book) =>
          book.collectionIds.includes(collectionId)
            ? { ...book, collectionIds: book.collectionIds.filter((id) => id !== collectionId) }
            : book,
        ),
        recentBooks: prev.recentBooks.map((book) =>
          book.collectionIds.includes(collectionId)
            ? { ...book, collectionIds: book.collectionIds.filter((id) => id !== collectionId) }
            : book,
        ),
        mediaItems: prev.mediaItems.map((item) =>
          item.collectionIds.includes(collectionId)
            ? { ...item, collectionIds: item.collectionIds.filter((id) => id !== collectionId) }
            : item,
        ),
      });

      requireRemoteOnline('excluir a estante');
      const idempotencyKey = generateIdempotencyKey('col-del');
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/collections/{collectionId}', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível excluir a estante.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        setState(stripCollection);
        setBooksFilterState((prev) =>
          prev.collectionId === collectionId ? { ...prev, collectionId: '' } : prev,
        );
        setMediaFilterState((prev) =>
          prev.collectionId === collectionId ? { ...prev, collectionId: '' } : prev,
        );
        void invalidateDomains('collection:membership');
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível excluir a estante.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const fetchCollectionItems = useCallback(
    async (
      collectionId: string,
      params?: { type?: MediaType; status?: MediaStatus; limit?: number; cursor?: string | null },
    ): Promise<{
      collection: Collection;
      items: CollectionMemberItem[];
      nextCursor: string | null;
    }> => {
      const limit = params?.limit ?? DEFAULT_LIBRARY_PAGE_SIZE;
      const res = await requestForSession((signal) =>
        client.GET('/v1/collections/{collectionId}/items', {
          params: {
            path: { collectionId },
            query: {
              limit,
              ...(params?.type ? { type: params.type } : {}),
              ...(params?.status ? { status: params.status } : {}),
              ...(params?.cursor ? { cursor: params.cursor } : {}),
            },
          },
          signal,
        }),
      );
      if (!res) {
        const fallbackCol = stateRef.current.collections.find((c) => c.id === collectionId);
        if (!fallbackCol) {
          throw new Error('Estante não encontrada.');
        }
        return { collection: fallbackCol, items: [], nextCursor: null };
      }
      if (res.error || !res.response.ok || !res.data) {
        const classified = classifyHttpError({
          status: res.response.status,
          error: res.error,
          responseHeaders: res.response.headers,
          fallbackMessage: 'Não foi possível carregar os itens da estante.',
          isUpdateOrDelete: true,
        });
        if (classified.kind === 'auth') setAuthState('expired');
        throw classified;
      }
      setAuthState('authenticated');
      const freshCollection = res.data.collection;
      setState((prev) => ({
        ...prev,
        collections: prev.collections.map((c) =>
          c.id === freshCollection.id ? freshCollection : c,
        ),
      }));
      return {
        collection: freshCollection,
        items: res.data.items,
        nextCursor: res.data.nextCursor ?? null,
      };
    },
    [client, requestForSession],
  );

  const applyMembershipChange = useCallback(
    (updatedCollection: Collection, itemId: string, nextCollectionIds: string[]) => {
      setState((prev) => ({
        ...prev,
        collections: prev.collections.map((c) =>
          c.id === updatedCollection.id ? updatedCollection : c,
        ),
        books: prev.books.map((book) =>
          book.id === itemId ? { ...book, collectionIds: nextCollectionIds } : book,
        ),
        recentBooks: prev.recentBooks.map((book) =>
          book.id === itemId ? { ...book, collectionIds: nextCollectionIds } : book,
        ),
        mediaItems: prev.mediaItems.map((item) =>
          item.id === itemId ? { ...item, collectionIds: nextCollectionIds } : item,
        ),
      }));
    },
    [],
  );

  const addItemToCollection = useCallback(
    async (
      collectionId: string,
      itemId: string,
    ): Promise<{ collection: Collection; collectionIds: string[] } | null> => {
      requireRemoteOnline('adicionar item à estante');
      const idempotencyKey = generateIdempotencyKey('col-add-item');
      try {
        const result = await requestForSession((signal) =>
          client.PUT('/v1/collections/{collectionId}/items/{itemId}', {
            params: {
              path: { collectionId, itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível adicionar o item à estante.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        applyMembershipChange(
          result.data.collection,
          result.data.itemId,
          result.data.collectionIds,
        );
        void invalidateDomains('collection:membership');
        return {
          collection: result.data.collection,
          collectionIds: result.data.collectionIds,
        };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível adicionar o item à estante.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [applyMembershipChange, client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const removeItemFromCollection = useCallback(
    async (
      collectionId: string,
      itemId: string,
    ): Promise<{ collection: Collection; collectionIds: string[] } | null> => {
      requireRemoteOnline('remover item da estante');
      const idempotencyKey = generateIdempotencyKey('col-rem-item');
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/collections/{collectionId}/items/{itemId}', {
            params: {
              path: { collectionId, itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível remover o item da estante.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        applyMembershipChange(
          result.data.collection,
          result.data.itemId,
          result.data.collectionIds,
        );
        void invalidateDomains('collection:membership');
        return {
          collection: result.data.collection,
          collectionIds: result.data.collectionIds,
        };
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível remover o item da estante.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [applyMembershipChange, client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const publishCollectionShare = useCallback(
    async (collectionId: string): Promise<CollectionShareResponse | null> => {
      requireRemoteOnline('gerar vitrine compartilhável');
      const idempotencyKey = generateIdempotencyKey('col-share-pub');
      try {
        const result = await requestForSession((signal) =>
          client.POST('/v1/collections/{collectionId}/share', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível publicar a vitrine da coleção.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        const updatedCol = result.data.collection;
        setState((prev) => ({
          ...prev,
          collections: prev.collections.map((c) => (c.id === updatedCol.id ? updatedCol : c)),
        }));
        void invalidateDomains('collection:change');
        return result.data;
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível publicar a vitrine da coleção.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const revokeCollectionShare = useCallback(
    async (collectionId: string): Promise<Collection | null> => {
      requireRemoteOnline('revogar vitrine compartilhável');
      const idempotencyKey = generateIdempotencyKey('col-share-rev');
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/collections/{collectionId}/share', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível revogar o link da vitrine.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        const updatedCol = result.data;
        setState((prev) => ({
          ...prev,
          collections: prev.collections.map((c) => (c.id === updatedCol.id ? updatedCol : c)),
        }));
        void invalidateDomains('collection:change');
        return updatedCol;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível revogar o link da vitrine.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, invalidateDomains, requestForSession, requireRemoteOnline],
  );

  const fetchBibleNotes = useCallback(
    async (params?: {
      bookCode?: string;
      chapter?: number;
      limit?: number;
      cursor?: string | null;
    }): Promise<{ items: BibleNote[]; nextCursor: string | null }> => {
      const limit = params?.limit ?? DEFAULT_LIBRARY_PAGE_SIZE;
      const res = await requestForSession((signal) =>
        client.GET('/v1/bible/notes', {
          params: {
            query: {
              limit,
              ...(params?.bookCode ? { bookCode: params.bookCode } : {}),
              ...(params?.chapter && params.chapter > 0 ? { chapter: params.chapter } : {}),
              ...(params?.cursor ? { cursor: params.cursor } : {}),
            },
          },
          signal,
        }),
      );
      if (!res) {
        return { items: [], nextCursor: null };
      }
      if (res.error || !res.response.ok || !res.data) {
        const classified = classifyHttpError({
          status: res.response.status,
          error: res.error,
          responseHeaders: res.response.headers,
          fallbackMessage: 'Não foi possível carregar as anotações bíblicas.',
        });
        if (classified.kind === 'auth') setAuthState('expired');
        throw classified;
      }
      setAuthState('authenticated');
      return {
        items: res.data.items,
        nextCursor: res.data.nextCursor ?? null,
      };
    },
    [client, requestForSession],
  );

  const createBibleNote = useCallback(
    async (input: CreateBibleNoteInput): Promise<BibleNote | null> => {
      requireRemoteOnline('salvar anotação bíblica');
      const idempotencyKey = generateIdempotencyKey('bnote-create');
      try {
        const result = await requestForSession((signal) =>
          client.POST('/v1/bible/notes', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: {
              bookCode: input.bookCode,
              chapter: input.chapter,
              verse: input.verse ?? null,
              verseText: input.verseText ?? null,
              note: input.note,
            },
            signal,
          }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível salvar a anotação bíblica.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        return result.data;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível salvar a anotação bíblica.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, requestForSession, requireRemoteOnline],
  );

  const deleteBibleNote = useCallback(
    async (noteId: string): Promise<void> => {
      requireRemoteOnline('excluir anotação bíblica');
      const idempotencyKey = generateIdempotencyKey('bnote-del');
      try {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/bible/notes/{noteId}', {
            params: {
              path: { noteId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          const err = classifyHttpError({
            status: result.response.status,
            error: result.error,
            responseHeaders: result.response.headers,
            fallbackMessage: 'Não foi possível excluir a anotação bíblica.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível excluir a anotação bíblica.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, requestForSession, requireRemoteOnline],
  );

  const logReadingSession = useCallback(
    async (
      input: CreateReadingSessionInput,
    ): Promise<MutationOutcome<CreateReadingSessionResult>> => {
      const now = new Date().toISOString();
      const targetBook =
        stateRef.current.books.find((book) => book.id === input.bookId) ??
        stateRef.current.recentBooks.find((book) => book.id === input.bookId);

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para registrar a sessão de leitura.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const idempotencyKey = generateIdempotencyKey('rsess-create');
      const tempId = createPendingEntityId('reading_session');
      const payload: OfflineOperationPayload = {
        type: 'reading_session:create',
        tempId,
        input,
      };

      const queueOffline = (): MutationOutcome<CreateReadingSessionResult> => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'reading_session',
          entityId: tempId,
          label: `Sessão em "${targetBook?.title ?? 'livro'}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);

        if (targetBook) {
          const applied = applyReadingSessionToBookLocally(targetBook, input, tempId, now);
          setState((prev) => ({
            ...prev,
            books: prev.books.map((b) => (b.id === applied.book.id ? applied.book : b)),
            recentBooks: prev.recentBooks.map((b) => (b.id === applied.book.id ? applied.book : b)),
            readingSessions: sortReadingSessionsDesc([applied.session, ...prev.readingSessions]),
          }));
          return {
            status: 'queued',
            data: { session: applied.session, book: applied.book },
            ...(enq.operation ? { operationId: enq.operation.id } : {}),
          };
        }

        return {
          status: 'queued',
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        isPendingEntityId(input.bookId);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('reading_session', tempId);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.readingSession || !result.book) {
          return { status: 'saved' };
        }
        const savedSession = result.readingSession;
        const savedBook = result.book;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: prev.books.some((b) => b.id === savedBook.id)
            ? prev.books.map((b) => (b.id === savedBook.id ? savedBook : b))
            : prev.books,
          recentBooks: prev.recentBooks.some((b) => b.id === savedBook.id)
            ? prev.recentBooks.map((b) => (b.id === savedBook.id ? savedBook : b))
            : prev.recentBooks,
          readingSessions: sortReadingSessionsDesc(
            matchesReadingFilter(savedSession, readingFilter)
              ? mergeUniqueById([savedSession], prev.readingSessions)
              : prev.readingSessions,
          ),
        }));
        void invalidateDomains('reading:session_change');
        if (requestedDomainsRef.current.has('reading')) {
          const signal = session.current?.signal;
          if (signal && !signal.aborted) {
            void fetchReadingSummaryInternal(readingFilter, signal);
            void fetchReadingHeatmapInternal(signal);
          }
        }
        return {
          status: 'saved',
          data: { session: savedSession, book: savedBook },
        };
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível registrar a sessão de leitura na API.',
        );
        if (classified.kind === 'auth') {
          setAuthState('expired');
          throw classified;
        }
        if (shouldQueueOfflineError(classified)) {
          setConnectivity('offline');
          return queueOffline();
        }
        throw classified;
      } finally {
        endSaving();
      }
    },
    [
      beginSaving,
      executeRemoteOperation,
      fetchReadingHeatmapInternal,
      fetchReadingSummaryInternal,
      invalidateDomains,
      readingFilter,
      requestForSession,
    ],
  );

  const deleteReadingSession = useCallback(
    async (sessionId: string, revertProgress = false): Promise<MutationOutcome> => {
      if (isPendingEntityId(sessionId)) {
        const nextQueue = queueRef.current.filter((op) => op.entityId !== sessionId);
        queueRef.current = nextQueue;
        setQueue(nextQueue);
        setState((prev) => ({
          ...prev,
          readingSessions: prev.readingSessions.filter((s) => s.id !== sessionId),
        }));
        return { status: 'saved' };
      }

      requireRemoteOnline('remover registro de leitura');
      const idempotencyKey = generateIdempotencyKey('rsess-del');
      const endSaving = beginSaving('reading_session', sessionId);
      try {
        const res = await requestForSession((signal) =>
          client.DELETE('/v1/reading/sessions/{sessionId}', {
            params: {
              path: { sessionId },
              query: { revertProgress },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            signal,
          }),
        );
        if (!res) return { status: 'saved' };
        if (res.error || !res.response.ok) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível remover o registro de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          readingSessions: prev.readingSessions.filter((s) => s.id !== sessionId),
        }));
        void invalidateDomains('reading:session_change');
        if (revertProgress) {
          void fetchBooksPage(booksFilter, null, false);
        }
        if (requestedDomainsRef.current.has('reading')) {
          const signal = session.current?.signal;
          if (signal && !signal.aborted) {
            void fetchReadingSummaryInternal(readingFilter, signal);
            void fetchReadingHeatmapInternal(signal);
          }
        }
        return { status: 'saved' };
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível remover o registro de leitura.',
        );
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      } finally {
        endSaving();
      }
    },
    [
      beginSaving,
      booksFilter,
      client,
      fetchBooksPage,
      fetchReadingHeatmapInternal,
      fetchReadingSummaryInternal,
      invalidateDomains,
      readingFilter,
      requestForSession,
      requireRemoteOnline,
    ],
  );

  const saveReadingGoal = useCallback(
    async (input: UpsertReadingGoalInput): Promise<ReadingGoal | null> => {
      requireRemoteOnline('salvar a meta de leitura');
      const idempotencyKey = generateIdempotencyKey('rgoal-put');
      try {
        const res = await requestForSession((signal) =>
          client.PUT('/v1/reading/goal', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: input,
            signal,
          }),
        );
        if (!res) return null;
        if (res.error || !res.response.ok || !res.data) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível salvar a meta de leitura.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const saved = res.data.goal ?? null;
        setAuthState('authenticated');
        setState((prev) => ({ ...prev, readingGoal: saved }));
        void invalidateDomains('reading:goal_change');
        if (requestedDomainsRef.current.has('reading')) {
          const signal = session.current?.signal;
          if (signal && !signal.aborted) {
            void fetchReadingSummaryInternal(readingFilter, signal);
          }
        }
        return saved;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível salvar a meta de leitura.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [
      client,
      fetchReadingSummaryInternal,
      invalidateDomains,
      readingFilter,
      requestForSession,
      requireRemoteOnline,
    ],
  );

  const localBooksPage = useMemo(() => {
    if (connectivity === 'online') return null;
    const filtered = state.books.filter((book) => matchesBookFilter(book, booksFilter));
    return paginateAccumulatedLocal(filtered, localBooksPages);
  }, [booksFilter, connectivity, localBooksPages, state.books]);

  const localMediaPage = useMemo(() => {
    if (connectivity === 'online') return null;
    const filtered = state.mediaItems.filter((item) => matchesMediaFilter(item, mediaFilter));
    return paginateAccumulatedLocal(filtered, localMediaPages);
  }, [connectivity, localMediaPages, mediaFilter, state.mediaItems]);

  const localReadingPage = useMemo(() => {
    if (connectivity === 'online') return null;
    const filtered = sortReadingSessionsDesc(
      state.readingSessions.filter((s) => matchesReadingFilter(s, readingFilter)),
    );
    const totalShown = localReadingPages * DEFAULT_LIBRARY_PAGE_SIZE;
    return {
      items: filtered.slice(0, totalShown),
      hasMore: filtered.length > totalShown,
    };
  }, [connectivity, localReadingPages, readingFilter, state.readingSessions]);

  const effectiveReadingSummary = useMemo<ReadingSummary | null>(() => {
    if (connectivity === 'online' && readingSummaryRemote) {
      return readingSummaryRemote;
    }
    return buildReadingSummaryFromSessions({
      sessions: state.readingSessions,
      goal: state.readingGoal,
      today: todayIso(),
      from: readingFilter.from,
      to: readingFilter.to,
      bookId: readingFilter.bookId || null,
      compare: true,
    });
  }, [
    connectivity,
    readingFilter.bookId,
    readingFilter.from,
    readingFilter.to,
    readingSummaryRemote,
    state.readingGoal,
    state.readingSessions,
  ]);

  const effectiveReadingHeatmapSummary = useMemo<ReadingSummary | null>(() => {
    if (connectivity === 'online' && readingHeatmapRemote) {
      return readingHeatmapRemote;
    }
    const to = todayIso();
    const from = shiftCivilDateIso(to, -364);
    return buildReadingSummaryFromSessions({
      sessions: state.readingSessions,
      goal: state.readingGoal,
      today: to,
      from,
      to,
      bookId: null,
      compare: false,
    });
  }, [connectivity, readingHeatmapRemote, state.readingGoal, state.readingSessions]);

  const hasPendingBookQueue = useMemo(() => queue.some((op) => op.entityKind === 'book'), [queue]);
  const hasPendingMediaQueue = useMemo(
    () => queue.some((op) => op.entityKind === 'media'),
    [queue],
  );

  const effectiveBooksSummary = useMemo<BooksSummary | null>(() => {
    if (state.dashboardSummary?.books && !hasPendingBookQueue) {
      return state.dashboardSummary.books;
    }
    if (connectivity === 'checking' && !state.dashboardSummary && state.books.length === 0) {
      return null;
    }
    return calculateBooksSummaryFromItems(state.books);
  }, [connectivity, hasPendingBookQueue, state.books, state.dashboardSummary]);

  const effectiveMediaSummary = useMemo<MediaSummary | null>(() => {
    if (state.dashboardSummary?.media && !hasPendingMediaQueue) {
      return state.dashboardSummary.media;
    }
    if (connectivity === 'checking' && !state.dashboardSummary && state.mediaItems.length === 0) {
      return null;
    }
    return calculateMediaSummaryFromItems(state.mediaItems);
  }, [connectivity, hasPendingMediaQueue, state.dashboardSummary, state.mediaItems]);

  const effectiveBibleSummary = useMemo<BibleSummary | null>(() => {
    if (state.dashboardSummary?.bible) {
      return state.dashboardSummary.bible;
    }
    if (activePlan) {
      const counts: Record<string, number> = {};
      let ot = 0;
      let nt = 0;
      let completedBooks = 0;
      let chaptersRead = 0;
      for (const book of BIBLE_BOOKS) {
        const readCount = (activePlan?.completedChapters[book.code] ?? []).length;
        if (readCount > 0) {
          counts[book.code] = readCount;
          chaptersRead += readCount;
          if (readCount >= book.chapters) completedBooks += 1;
          if (book.testament === 'OT') ot += readCount;
          else nt += readCount;
        }
      }
      const today = state.activity?.today ?? todayIso();
      return {
        activePlanId: activePlan?.id ?? null,
        activePlanName: activePlan?.name ?? null,
        chaptersRead,
        totalChapters: TOTAL_BIBLE_CHAPTERS,
        completedBooks,
        oldTestamentChaptersRead: ot,
        newTestamentChaptersRead: nt,
        bookChapterCounts: counts,
        currentStreakDays: state.activity?.currentStreakDays ?? 0,
        longestStreakDays: state.activity?.longestStreakDays ?? 0,
        today,
        recentDays: state.activity?.recentDays ?? state.activity?.days ?? {},
      };
    }
    return null;
  }, [activePlan, state.activity, state.dashboardSummary]);

  const effectiveRecentBooks = useMemo<BookItem[]>(() => {
    const pendingIds = new Set(
      queue.filter((op) => op.entityKind === 'book').map((op) => op.entityId),
    );
    const candidates =
      connectivity === 'offline'
        ? mergeUniqueById(state.books, state.recentBooks)
        : mergeUniqueById(
            state.books.filter((book) => pendingIds.has(book.id)),
            state.recentBooks,
          );
    return sortLibraryItemsDesc(candidates.filter((book) => book.status === 'in_progress')).slice(
      0,
      DASHBOARD_RECENT_BOOKS_LIMIT,
    );
  }, [connectivity, queue, state.books, state.recentBooks]);

  const cachedSeries = useMemo(
    () =>
      sortLibraryItemsDesc(
        state.mediaItems.filter((item) => item.type === 'series' && item.status === 'in_progress'),
      )[0] ?? null,
    [state.mediaItems],
  );
  const findCachedBook = useCallback(
    (id: string) =>
      stateRef.current.books.find((book) => book.id === id) ??
      stateRef.current.recentBooks.find((book) => book.id === id),
    [],
  );
  const findCachedMedia = useCallback(
    (id: string) => stateRef.current.mediaItems.find((item) => item.id === id),
    [],
  );

  const effectiveDashboardSummary = useMemo<DashboardSummary | null>(
    () => state.dashboardSummary,
    [state.dashboardSummary],
  );

  const syncSummary = useMemo(
    () =>
      deriveOverallSyncStatus({
        mode: syncMode,
        connectivity,
        authState,
        queries,
        queue,
        syncingQueue,
      }),
    [authState, connectivity, queries, queue, syncMode, syncingQueue],
  );

  const getItemSyncState = useCallback(
    (entityKind: SyncEntityKind, entityId: string): ItemSyncState =>
      computeItemSyncState({
        mode: syncMode,
        entityKind,
        entityId,
        queue,
        savingKeys,
      }),
    [queue, savingKeys, syncMode],
  );

  const visibleBooks = localBooksPage
    ? localBooksPage.items
    : isBooksFilterActive(booksFilter) && filteredBooks !== null
      ? filteredBooks
      : state.books;
  const effectiveBooksHasMore = localBooksPage ? localBooksPage.hasMore : booksHasMore;
  const visibleMedia = localMediaPage
    ? localMediaPage.items
    : isMediaFilterActive(mediaFilter) && filteredMediaItems !== null
      ? filteredMediaItems
      : state.mediaItems;
  const effectiveMediaHasMore = localMediaPage ? localMediaPage.hasMore : mediaHasMore;
  const visibleReadingSessions = localReadingPage ? localReadingPage.items : state.readingSessions;
  const effectiveReadingHasMore = localReadingPage ? localReadingPage.hasMore : readingHasMore;

  const syncValue = useMemo<SyncContextValue>(
    () => ({
      apiOnline,
      syncMode,
      connectivity,
      authState,
      queries,
      syncSummary,
      pendingOperations: queue,
      syncingQueue,
      syncNow,
      retryOperation,
      discardOperation,
      getItemSyncState,
    }),
    [
      apiOnline,
      authState,
      connectivity,
      discardOperation,
      getItemSyncState,
      queries,
      queue,
      retryOperation,
      syncMode,
      syncNow,
      syncSummary,
      syncingQueue,
    ],
  );

  const dashboardValue = useMemo<DashboardContextValue>(
    () => ({
      dashboardSummary: effectiveDashboardSummary,
      booksSummary: effectiveBooksSummary,
      mediaSummary: effectiveMediaSummary,
      bibleSummary: effectiveBibleSummary,
      recentBooks: effectiveRecentBooks,
      ensureDashboardLoaded,
      retryDashboard,
      retryRecentBooks,
    }),
    [
      effectiveBibleSummary,
      effectiveBooksSummary,
      effectiveDashboardSummary,
      effectiveMediaSummary,
      effectiveRecentBooks,
      ensureDashboardLoaded,
      retryDashboard,
      retryRecentBooks,
    ],
  );

  const booksValue = useMemo<BooksContextValue>(
    () => ({
      books: visibleBooks,
      booksFilter,
      booksHasMore: effectiveBooksHasMore,
      booksLoading,
      booksLoadingMore,
      booksError,
      ensureBooksLoaded,
      setBooksFilter,
      loadMoreBooks,
      retryBooks,
      findCachedBook,
      addBook,
      readBooksForImport,
      updateBook,
      deleteBook,
      listBookQuotes,
      listBookReadingSessions,
      createBookQuote,
      deleteBookQuote,
      searchExternalBooks,
    }),
    [
      addBook,
      booksError,
      booksFilter,
      booksLoading,
      booksLoadingMore,
      createBookQuote,
      deleteBook,
      deleteBookQuote,
      effectiveBooksHasMore,
      ensureBooksLoaded,
      findCachedBook,
      listBookQuotes,
      listBookReadingSessions,
      loadMoreBooks,
      readBooksForImport,
      retryBooks,
      searchExternalBooks,
      setBooksFilter,
      updateBook,
      visibleBooks,
    ],
  );

  const mediaValue = useMemo<MediaContextValue>(
    () => ({
      mediaItems: visibleMedia,
      cachedSeries,
      mediaFilter,
      mediaHasMore: effectiveMediaHasMore,
      mediaLoading,
      mediaLoadingMore,
      mediaError,
      ensureMediaLoaded,
      setMediaFilter,
      loadMoreMedia,
      retryMedia,
      findCachedMedia,
      discoverExternalMedia: discoverExternalMediaItems,
      searchExternalMedia: searchExternalMediaItems,
      addMediaItem,
      readMediaForImport,
      updateMediaItem,
      deleteMediaItem,
    }),
    [
      addMediaItem,
      cachedSeries,
      deleteMediaItem,
      discoverExternalMediaItems,
      effectiveMediaHasMore,
      ensureMediaLoaded,
      findCachedMedia,
      loadMoreMedia,
      mediaError,
      mediaFilter,
      mediaLoading,
      mediaLoadingMore,
      readMediaForImport,
      retryMedia,
      searchExternalMediaItems,
      setMediaFilter,
      updateMediaItem,
      visibleMedia,
    ],
  );

  const activeActivity = state.activity?.planId === activePlan?.id ? state.activity : null;

  const bibleValue = useMemo<BibleContextValue>(
    () => ({
      plans: state.plans,
      activePlan,
      activePlanId: activePlan?.id ?? null,
      activity: activeActivity,
      ensurePlansLoaded,
      ensureActivityLoaded,
      retryPlans,
      setActivePlan,
      createPlan,
      updatePlanSchedule,
      archivePlan,
      unarchivePlan,
      deletePlan,
      toggleChapters,
      toggleChaptersBatch,
      toggleWholeBook,
      chapterSyncError,
      retryChapterSync,
      dismissChapterSyncError,
      fetchBibleNotes,
      createBibleNote,
      deleteBibleNote,
    }),
    [
      activeActivity,
      activePlan,
      archivePlan,
      chapterSyncError,
      createBibleNote,
      createPlan,
      deleteBibleNote,
      deletePlan,
      dismissChapterSyncError,
      ensureActivityLoaded,
      ensurePlansLoaded,
      fetchBibleNotes,
      retryChapterSync,
      retryPlans,
      setActivePlan,
      state.plans,
      toggleChapters,
      toggleChaptersBatch,
      toggleWholeBook,
      unarchivePlan,
      updatePlanSchedule,
    ],
  );

  const collectionsValue = useMemo<CollectionsContextValue>(
    () => ({
      collections: state.collections,
      collectionsHasMore,
      collectionsLoading,
      collectionsLoadingMore,
      collectionsError,
      ensureCollectionsLoaded,
      loadMoreCollections,
      retryCollections,
      createCollection,
      updateCollection,
      deleteCollection,
      fetchCollectionItems,
      addItemToCollection,
      removeItemFromCollection,
      publishCollectionShare,
      revokeCollectionShare,
    }),
    [
      addItemToCollection,
      collectionsError,
      collectionsHasMore,
      collectionsLoading,
      collectionsLoadingMore,
      createCollection,
      deleteCollection,
      ensureCollectionsLoaded,
      fetchCollectionItems,
      loadMoreCollections,
      publishCollectionShare,
      removeItemFromCollection,
      retryCollections,
      revokeCollectionShare,
      state.collections,
      updateCollection,
    ],
  );

  const readingValue = useMemo<ReadingContextValue>(
    () => ({
      readingSessions: visibleReadingSessions,
      readingFilter,
      readingSessionsHasMore: effectiveReadingHasMore,
      readingSessionsLoading,
      readingSessionsLoadingMore,
      readingSessionsError,
      readingSummary: effectiveReadingSummary,
      readingSummaryLoading,
      readingSummaryError,
      readingHeatmapSummary: effectiveReadingHeatmapSummary,
      readingHeatmapLoading,
      readingGoal: state.readingGoal,
      ensureReadingLoaded,
      setReadingFilter,
      loadMoreReadingSessions,
      retryReading,
      logReadingSession,
      deleteReadingSession,
      saveReadingGoal,
    }),
    [
      deleteReadingSession,
      effectiveReadingHasMore,
      effectiveReadingHeatmapSummary,
      effectiveReadingSummary,
      ensureReadingLoaded,
      loadMoreReadingSessions,
      logReadingSession,
      readingFilter,
      readingHeatmapLoading,
      readingSessionsError,
      readingSessionsLoading,
      readingSessionsLoadingMore,
      readingSummaryError,
      readingSummaryLoading,
      retryReading,
      saveReadingGoal,
      setReadingFilter,
      state.readingGoal,
      visibleReadingSessions,
    ],
  );

  const value = useMemo<BookselfContextValue>(
    () => ({
      ...syncValue,
      ...dashboardValue,
      ...booksValue,
      ...mediaValue,
      ...bibleValue,
      ...collectionsValue,
      ...readingValue,
    }),
    [bibleValue, booksValue, collectionsValue, dashboardValue, mediaValue, readingValue, syncValue],
  );

  if (!hydrated) {
    return <LibraryLoading>Carregando a biblioteca…</LibraryLoading>;
  }

  return (
    <SyncContext.Provider value={syncValue}>
      <DashboardContext.Provider value={dashboardValue}>
        <BooksContext.Provider value={booksValue}>
          <MediaContext.Provider value={mediaValue}>
            <BibleContext.Provider value={bibleValue}>
              <CollectionsContext.Provider value={collectionsValue}>
                <ReadingContext.Provider value={readingValue}>
                  <BookselfContext.Provider value={value}>{children}</BookselfContext.Provider>
                </ReadingContext.Provider>
              </CollectionsContext.Provider>
            </BibleContext.Provider>
          </MediaContext.Provider>
        </BooksContext.Provider>
      </DashboardContext.Provider>
    </SyncContext.Provider>
  );
}

export function useSync(): SyncContextValue {
  const ctx = useContext(SyncContext);
  if (!ctx) {
    throw new Error('useSync must be used inside BookselfProvider');
  }
  return ctx;
}

export function useDashboard(): DashboardContextValue {
  const ctx = useContext(DashboardContext);
  if (!ctx) {
    throw new Error('useDashboard must be used inside BookselfProvider');
  }
  return ctx;
}

export function useBooks(): BooksContextValue {
  const ctx = useContext(BooksContext);
  if (!ctx) {
    throw new Error('useBooks must be used inside BookselfProvider');
  }
  return ctx;
}

export function useMedia(): MediaContextValue {
  const ctx = useContext(MediaContext);
  if (!ctx) {
    throw new Error('useMedia must be used inside BookselfProvider');
  }
  return ctx;
}

export function useBible(): BibleContextValue {
  const ctx = useContext(BibleContext);
  if (!ctx) {
    throw new Error('useBible must be used inside BookselfProvider');
  }
  return ctx;
}

export function useCollections(): CollectionsContextValue {
  const ctx = useContext(CollectionsContext);
  if (!ctx) {
    throw new Error('useCollections must be used inside BookselfProvider');
  }
  return ctx;
}

export function useReading(): ReadingContextValue {
  const ctx = useContext(ReadingContext);
  if (!ctx) {
    throw new Error('useReading must be used inside BookselfProvider');
  }
  return ctx;
}

export function useBookself(): BookselfContextValue {
  const ctx = useContext(BookselfContext);
  if (!ctx) {
    throw new Error('useBookself must be used inside BookselfProvider');
  }
  return ctx;
}
