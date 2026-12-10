import {
  type components,
  discoverMediaCatalog,
  type MediaCatalogOptions,
  searchMediaCatalog,
} from '@bookself/api-client';
import {
  applyReadingSessionToBookLocally,
  BIBLE_BOOKS,
  type BiblePlanSchedule,
  buildReadingSummaryFromSessions,
  calculateBooksSummaryFromItems,
  calculateMediaSummaryFromItems,
  type CatalogMediaType,
  classifyHttpError,
  classifyThrownError,
  type ConnectivityState,
  type CreateBiblePlanInput,
  type CreateBookInput,
  type CreateCollectionInput,
  createInitialQueriesState,
  createInitialQueryState,
  type CreateMediaItemInput,
  createPendingEntityId,
  type CreateReadingSessionInput,
  DASHBOARD_RECENT_BOOKS_LIMIT,
  type DashboardSummaryData,
  DEFAULT_LIBRARY_PAGE_SIZE,
  deriveOverallSyncStatus,
  enqueueOfflineOperation,
  flushOfflineQueue,
  generateIdempotencyKey,
  getInvalidatedDomainsForMutation,
  getItemSyncState as computeItemSyncState,
  getReadingPeriodPreset,
  type GoogleBookSuggestion,
  isPendingEntityId,
  type ItemSyncState,
  localBibleActivity,
  matchesSearchTokens,
  type MediaSearchSuggestion,
  type MediaStatus,
  type MediaType,
  mergeUniqueById,
  type MutationInvalidationKind,
  type MutationOutcome,
  type OfflineOperationPayload,
  type OfflineQueueOperation,
  type OverallSyncSummary,
  paginateLocalSlice,
  prepareOperationForRetry,
  type QueriesState,
  type QueryDomain,
  type ReadingGoalMetric,
  type ReadingGoalPeriod,
  type ReadingSessionKind,
  type ReadingSessionSource,
  removeQueueOperation,
  resolveActiveBiblePlanId,
  selectFallbackActiveBiblePlan,
  type SessionAuthState,
  shouldLoadDashboardRecentBooks,
  shouldQueueOfflineError,
  sortLibraryItemsDesc,
  type SyncEntityKind,
  type SyncMode,
  SyncMutationError,
  tokenizeSearchQuery,
  TOTAL_BIBLE_CHAPTERS,
  type UpdateBookInput,
  type UpdateCollectionInput,
  type UpdateMediaItemInput,
  type UpsertReadingGoalInput,
} from '@bookself/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createMobileApiClient } from './api';
import { mobilePersistence } from './async-storage';
import { useMobileAuth } from './auth-context';
import type { MobileAuthMode } from './auth-helpers';
import { searchMobileGoogleBooks } from './google-books';
import { getMobileStorageKeys } from './storage';

type BibleActivity = components['schemas']['BibleActivityResponse'];

export type BiblePlan = components['schemas']['BiblePlan'];
export type BookItem = components['schemas']['BookItem'];
export type MediaItem = components['schemas']['MediaItem'];
export type Collection = components['schemas']['Collection'];
export type CollectionStatus = components['schemas']['CollectionStatus'];
export type CollectionMemberItem = components['schemas']['CollectionMemberItem'];
export type BooksSummary = components['schemas']['DashboardBooksSummary'];
export type MediaSummary = components['schemas']['DashboardMediaSummary'];
export type BibleSummary = components['schemas']['DashboardBibleSummary'];
export type DashboardSummary = components['schemas']['DashboardSummary'];
export type ReadingSession = components['schemas']['ReadingSession'];
export type ReadingGoal = components['schemas']['ReadingGoal'];
export type ReadingSummary = components['schemas']['ReadingSummaryResponse'];
export type CreateReadingSessionResult = components['schemas']['CreateReadingSessionResponse'];
export type { ReadingGoalMetric, ReadingGoalPeriod, ReadingSessionKind, ReadingSessionSource };

export interface MobileReadingFilter {
  bookId: string;
  kind: 'all' | ReadingSessionKind;
  from: string;
  to: string;
}

function getDefaultMobileReadingFilter(): MobileReadingFilter {
  const today = new Date().toISOString().slice(0, 10);
  const preset = getReadingPeriodPreset('28d', today);
  return {
    bookId: '',
    kind: 'all',
    from: preset.from,
    to: preset.to,
  };
}

function sortReadingSessionsDesc(sessions: readonly ReadingSession[]): ReadingSession[] {
  return [...sessions].sort((a, b) => {
    if (a.loggedDate !== b.loggedDate) {
      return b.loggedDate.localeCompare(a.loggedDate);
    }
    const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });
}

function matchesMobileReadingFilter(session: ReadingSession, filter: MobileReadingFilter): boolean {
  if (filter.bookId && session.bookId !== filter.bookId) return false;
  if (filter.kind !== 'all' && session.kind !== filter.kind) return false;
  if (filter.from && session.loggedDate < filter.from) return false;
  if (filter.to && session.loggedDate > filter.to) return false;
  return true;
}

export interface MobileBooksFilter {
  status: 'all' | MediaStatus;
  query: string;
  tag: string;
  collectionId: string;
}

export interface MobileMediaFilter {
  type: 'all' | CatalogMediaType;
  status: 'all' | MediaStatus;
  query: string;
  collectionId: string;
}

const DEFAULT_BOOKS_FILTER: MobileBooksFilter = {
  status: 'all',
  query: '',
  tag: '',
  collectionId: '',
};

const DEFAULT_MEDIA_FILTER: MobileMediaFilter = {
  type: 'all',
  status: 'all',
  query: '',
  collectionId: '',
};

function matchesBookFilter(book: BookItem, filter: MobileBooksFilter): boolean {
  if (filter.status !== 'all' && book.status !== filter.status) {
    return false;
  }
  const tag = filter.tag.trim();
  if (tag && !book.tags.includes(tag)) {
    return false;
  }
  const colId = filter.collectionId.trim();
  if (colId && !book.collectionIds.includes(colId)) {
    return false;
  }
  const tokens = tokenizeSearchQuery(filter.query);
  if (tokens.length > 0 && !matchesSearchTokens(tokens, [book.title, book.details.author])) {
    return false;
  }
  return true;
}

function matchesMediaFilter(item: MediaItem, filter: MobileMediaFilter): boolean {
  if (filter.type !== 'all' && item.type !== filter.type) {
    return false;
  }
  if (filter.status !== 'all' && item.status !== filter.status) {
    return false;
  }
  const colId = filter.collectionId.trim();
  if (colId && !item.collectionIds.includes(colId)) {
    return false;
  }
  const tokens = tokenizeSearchQuery(filter.query);
  if (
    tokens.length > 0 &&
    !matchesSearchTokens(tokens, [item.title, item.details.creator, item.details.album])
  ) {
    return false;
  }
  return true;
}

function paginateAccumulatedLocal<T extends { id: string; updatedAt: string }>(
  items: readonly T[],
  pageCount: number,
): { items: T[]; hasMore: boolean } {
  const accumulated: T[] = [];
  let cursor: string | null = null;
  let hasMore = false;

  for (let page = 0; page < pageCount; page += 1) {
    const res: { items: T[]; nextCursor: string | null } = paginateLocalSlice(
      items,
      DEFAULT_LIBRARY_PAGE_SIZE,
      cursor,
    );
    accumulated.push(...res.items);
    hasMore = res.nextCursor !== null;
    if (!res.nextCursor) {
      break;
    }
    cursor = res.nextCursor;
  }

  return { items: accumulated, hasMore };
}

interface MobileState {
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

const EMPTY_MOBILE_STATE: MobileState = {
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

function createInitialMobileState(): MobileState {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  return {
    plans: [
      {
        id: 'mobile-plan-1',
        name: 'Leitura Anual ARC',
        translation: 'ARC',
        planType: 'sequential',
        status: 'active',
        completedCount: 5,
        completedChapters: {
          GEN: [1, 2, 3],
          JHN: [1, 2],
        },
        lastRead: {
          bookCode: 'GEN',
          chapter: 3,
          readAt: now,
        },
        schedule: {
          startDate: today,
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
        startedAt: now,
        finishedAt: null,
        updatedAt: now,
      },
    ],
    activePlanId: 'mobile-plan-1',
    activity: localBibleActivity('mobile-plan-1', today, { [today]: 2 }),
    books: [
      {
        id: 'mobile-book-1',
        type: 'book',
        title: 'Confissões',
        coverUrl: null,
        status: 'in_progress',
        rating: null,
        tags: ['teologia'],
        collectionIds: ['mobile-col-1'],
        notes: 'Leitura diária.',
        details: {
          author: 'Agostinho de Hipona',
          isbn: null,
          publisher: null,
          totalPages: 416,
          currentPage: 120,
          format: 'physical',
        },
        startedAt: now,
        finishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    mediaItems: [],
    collections: [
      {
        id: 'mobile-col-1',
        name: 'Favoritos',
        description: 'Estante mista de livros e mídias.',
        status: 'active',
        allowedTypes: [],
        itemCount: 1,
        createdAt: now,
        updatedAt: now,
      },
    ],
    readingSessions: [
      {
        id: 'mobile-rsess-2',
        bookId: 'mobile-book-1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho de Hipona',
        mediaType: 'book',
        kind: 'reading',
        source: 'progress_advance',
        amount: 20,
        unit: 'pages',
        fromPage: 100,
        toPage: 120,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 25,
        completedBook: false,
        loggedDate: today,
        timezone: 'America/Sao_Paulo',
        note: 'Leitura do fim de tarde.',
        createdAt: `${today}T18:00:00.000Z`,
      },
      {
        id: 'mobile-rsess-1',
        bookId: 'mobile-book-1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho de Hipona',
        mediaType: 'book',
        kind: 'reading',
        source: 'manual',
        amount: 15,
        unit: 'pages',
        fromPage: 85,
        toPage: 100,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 20,
        completedBook: false,
        loggedDate: today,
        timezone: 'America/Sao_Paulo',
        note: 'Leitura da manhã.',
        createdAt: `${today}T08:00:00.000Z`,
      },
    ],
    readingGoal: {
      metric: 'pages',
      period: 'weekly',
      target: 100,
      active: true,
      updatedAt: now,
    },
    dashboardSummary: null,
    recentBooks: [],
  };
}

function buildLocalBook(id: string, input: CreateBookInput, now: string): BookItem {
  return {
    id,
    type: 'book',
    title: input.title,
    coverUrl: input.coverUrl ?? null,
    status: input.status,
    rating: null,
    tags: input.tags,
    collectionIds: [],
    notes: input.notes,
    details: {
      author: input.author,
      isbn: input.isbn ?? null,
      publisher: input.publisher ?? null,
      totalPages: input.totalPages,
      currentPage: input.currentPage,
      format: input.format,
    },
    startedAt: input.status === 'in_progress' || input.status === 'completed' ? now : null,
    finishedAt: input.status === 'completed' ? now : null,
    createdAt: now,
    updatedAt: now,
  };
}

function applyBookPatchLocally(book: BookItem, patch: UpdateBookInput, now: string): BookItem {
  const nextTotalPages = patch.totalPages ?? book.details.totalPages;
  const nextPage =
    patch.currentPage !== undefined
      ? Math.max(0, Math.min(nextTotalPages, patch.currentPage))
      : Math.min(nextTotalPages, book.details.currentPage);
  const nextStatus = patch.status ?? book.status;

  return {
    ...book,
    title: patch.title ?? book.title,
    coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : book.coverUrl,
    status: nextStatus,
    rating: patch.rating !== undefined ? patch.rating : book.rating,
    tags: patch.tags !== undefined ? patch.tags : book.tags,
    notes: patch.notes !== undefined ? patch.notes : book.notes,
    details: {
      ...book.details,
      author: patch.author ?? book.details.author,
      isbn: patch.isbn !== undefined ? patch.isbn : book.details.isbn,
      publisher: patch.publisher !== undefined ? patch.publisher : book.details.publisher,
      totalPages: nextTotalPages,
      currentPage: nextPage,
      format: patch.format ?? book.details.format,
    },
    startedAt:
      (nextStatus === 'in_progress' || nextStatus === 'completed') && !book.startedAt
        ? now
        : book.startedAt,
    finishedAt: nextStatus === 'completed' ? (book.finishedAt ?? now) : null,
    updatedAt: now,
  };
}

function buildLocalMediaItem(id: string, input: CreateMediaItemInput, now: string): MediaItem {
  return {
    id,
    type: input.type,
    title: input.title,
    ...(input.externalSource ? { externalSource: input.externalSource } : {}),
    coverUrl: input.coverUrl ?? null,
    status: input.status,
    rating: null,
    tags: input.tags,
    collectionIds: [],
    notes: input.notes,
    details: {
      creator: input.creator ?? null,
      releaseYear: input.releaseYear ?? null,
      runtimeMinutes: input.runtimeMinutes ?? null,
      totalEpisodes: input.totalEpisodes ?? null,
      currentEpisode: input.currentEpisode ?? null,
      album: input.album ?? null,
      totalTracks: input.totalTracks ?? null,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function applyMediaPatchLocally(
  item: MediaItem,
  patch: UpdateMediaItemInput,
  now: string,
): MediaItem {
  const totalEp =
    patch.totalEpisodes !== undefined ? patch.totalEpisodes : item.details.totalEpisodes;
  const nextEp =
    patch.currentEpisode !== undefined
      ? patch.currentEpisode !== null && totalEp !== null && totalEp !== undefined
        ? Math.max(0, Math.min(totalEp, patch.currentEpisode))
        : patch.currentEpisode
      : item.details.currentEpisode;

  return {
    ...item,
    title: patch.title ?? item.title,
    coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : item.coverUrl,
    status: patch.status ?? item.status,
    rating: patch.rating !== undefined ? patch.rating : item.rating,
    tags: patch.tags !== undefined ? patch.tags : item.tags,
    notes: patch.notes !== undefined ? patch.notes : item.notes,
    details: {
      ...item.details,
      creator: patch.creator !== undefined ? patch.creator : item.details.creator,
      releaseYear: patch.releaseYear !== undefined ? patch.releaseYear : item.details.releaseYear,
      runtimeMinutes:
        patch.runtimeMinutes !== undefined ? patch.runtimeMinutes : item.details.runtimeMinutes,
      totalEpisodes: totalEp,
      currentEpisode: nextEp,
      seriesProgress:
        patch.seriesProgress !== undefined
          ? patch.seriesProgress
          : patch.currentEpisode !== undefined
            ? null
            : (item.details.seriesProgress ?? null),
      album: patch.album !== undefined ? patch.album : item.details.album,
      totalTracks: patch.totalTracks !== undefined ? patch.totalTracks : item.details.totalTracks,
    },
    updatedAt: now,
  };
}

function mergeServerItemsWithPending<T extends { id: string }>(
  serverItems: readonly T[],
  prevItems: readonly T[],
  entityKind: 'book' | 'media',
  queue: readonly OfflineQueueOperation[],
): T[] {
  const queuedIds = new Set(
    queue.filter((op) => op.entityKind === entityKind).map((op) => op.entityId),
  );
  const deletedIds = new Set(
    queue
      .filter(
        (op) =>
          (op.payload.type === 'book:delete' || op.payload.type === 'media:delete') &&
          op.entityKind === entityKind,
      )
      .map((op) => op.entityId),
  );

  const pendingCreated = prevItems.filter(
    (item) => isPendingEntityId(item.id) && queuedIds.has(item.id),
  );
  const prevById = new Map(prevItems.map((item) => [item.id, item]));
  const mergedServer = serverItems
    .filter((item) => !deletedIds.has(item.id))
    .map((item) => (queuedIds.has(item.id) ? (prevById.get(item.id) ?? item) : item));

  return mergeUniqueById(pendingCreated, mergedServer);
}

const bookChapterMap = new Map(BIBLE_BOOKS.map((book) => [book.code, book.chapters]));

function recountPlan(completedChapters: Record<string, number[]>): number {
  let total = 0;
  for (const list of Object.values(completedChapters)) {
    total += list.length;
  }
  return total;
}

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
  ensurePlansLoaded: () => Promise<void>;
  ensureActivityLoaded: (planId?: string) => Promise<void>;
  retryDashboard: () => Promise<void>;
  retryRecentBooks: () => Promise<void>;
  retryPlans: () => Promise<void>;
  getItemSyncState: (entityKind: SyncEntityKind, entityId: string) => ItemSyncState;
  authMode: MobileAuthMode;
  authUid: string | null;
  authEmail: string | null;
  isDemoMode: boolean;
  plans: BiblePlan[];
  activePlan: BiblePlan | null;
  activePlanId: string | null;
  activity: BibleActivity | null;
  dashboardSummary: DashboardSummary | null;
  books: BookItem[];
  recentBooks: BookItem[];
  booksSummary: BooksSummary | null;
  mediaSummary: MediaSummary | null;
  bibleSummary: BibleSummary | null;
  booksFilter: MobileBooksFilter;
  booksHasMore: boolean;
  booksLoading: boolean;
  booksLoadingMore: boolean;
  booksError: string | null;
  setBooksFilter: (next: Partial<MobileBooksFilter>) => void;
  loadMoreBooks: () => Promise<void>;
  retryBooks: () => void;
  mediaItems: MediaItem[];
  mediaFilter: MobileMediaFilter;
  mediaHasMore: boolean;
  mediaLoading: boolean;
  mediaLoadingMore: boolean;
  mediaError: string | null;
  setMediaFilter: (next: Partial<MobileMediaFilter>) => void;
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
  addBook: (input: CreateBookInput) => Promise<MutationOutcome<BookItem>>;
  advancePages: (bookId: string, delta: number) => Promise<MutationOutcome<BookItem>>;
  markCompleted: (bookId: string) => Promise<MutationOutcome<BookItem>>;
  deleteBook: (bookId: string) => Promise<MutationOutcome>;
  searchExternalBooks: (query: string) => Promise<GoogleBookSuggestion[]>;
  discoverExternalMedia: (
    type: CatalogMediaType,
    options?: MediaCatalogOptions,
  ) => Promise<MediaSearchSuggestion[]>;
  searchExternalMedia: (
    type: CatalogMediaType,
    query: string,
    options?: MediaCatalogOptions,
  ) => Promise<MediaSearchSuggestion[]>;
  addMediaItem: (input: CreateMediaItemInput) => Promise<MutationOutcome<MediaItem>>;
  advanceEpisode: (itemId: string) => Promise<MutationOutcome<MediaItem>>;
  updateMediaPatch: (
    itemId: string,
    patch: UpdateMediaItemInput,
  ) => Promise<MutationOutcome<MediaItem>>;
  markMediaCompleted: (itemId: string) => Promise<MutationOutcome<MediaItem>>;
  deleteMediaItem: (itemId: string) => Promise<MutationOutcome>;
  ensureReadingLoaded: () => Promise<void>;
  readingSessions: ReadingSession[];
  readingFilter: MobileReadingFilter;
  readingSessionsHasMore: boolean;
  readingSessionsLoading: boolean;
  readingSessionsLoadingMore: boolean;
  readingSessionsError: string | null;
  readingSummary: ReadingSummary | null;
  readingSummaryLoading: boolean;
  readingSummaryError: string | null;
  readingGoal: ReadingGoal | null;
  setReadingFilter: (next: Partial<MobileReadingFilter>) => void;
  loadMoreReadingSessions: () => Promise<void>;
  retryReading: () => void;
  logReadingSession: (
    input: CreateReadingSessionInput,
  ) => Promise<MutationOutcome<CreateReadingSessionResult>>;
  deleteReadingSession: (sessionId: string, revertProgress?: boolean) => Promise<MutationOutcome>;
  saveReadingGoal: (input: UpsertReadingGoalInput) => Promise<ReadingGoal | null>;
}

const BookselfContext = createContext<BookselfContextValue | null>(null);

export function BookselfProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { authMode, user, getAuthToken } = useMobileAuth();
  const authIdentity =
    authMode === 'firebase' ? (user?.uid ?? '') : authMode === 'demo' ? 'local-demo' : 'anon';
  const authEmail = authMode === 'firebase' ? (user?.email ?? user?.uid ?? null) : null;
  const sessionKey = `${authMode}:${authIdentity || 'anon'}`;

  return (
    <SessionBookselfProvider
      key={sessionKey}
      authMode={authMode}
      authIdentity={authIdentity}
      authEmail={authEmail}
      getAuthToken={getAuthToken}
    >
      {children}
    </SessionBookselfProvider>
  );
}

function SessionBookselfProvider({
  children,
  authMode,
  authIdentity,
  authEmail,
  getAuthToken,
}: Readonly<{
  children: React.ReactNode;
  authMode: MobileAuthMode;
  authIdentity: string;
  authEmail: string | null;
  getAuthToken: (forceRefresh?: boolean) => Promise<string>;
}>) {
  const syncMode: SyncMode = authMode === 'firebase' ? 'remote' : 'demo';
  const isDemoMode = authMode === 'demo';
  const authUid = authMode === 'firebase' ? authIdentity : null;

  const [state, setState] = useState<MobileState>(EMPTY_MOBILE_STATE);
  const [queue, setQueue] = useState<OfflineQueueOperation[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [connectivity, setConnectivity] = useState<ConnectivityState>(
    authMode === 'firebase' ? 'checking' : 'offline',
  );
  const [authState, setAuthState] = useState<SessionAuthState>(
    authMode === 'firebase' ? 'checking' : 'local',
  );
  const [queries, setQueries] = useState<QueriesState>(() =>
    authMode === 'demo'
      ? {
          plans: createInitialQueryState({ status: 'ready', fromCache: true }),
          activity: createInitialQueryState({ status: 'ready', fromCache: true }),
          summary: createInitialQueryState({ status: 'ready', fromCache: true }),
          recentBooks: createInitialQueryState({ status: 'ready', fromCache: true }),
          books: createInitialQueryState({ status: 'ready', fromCache: true }),
          media: createInitialQueryState({ status: 'ready', fromCache: true }),
          collections: createInitialQueryState({ status: 'ready', fromCache: true }),
          reading: createInitialQueryState({ status: 'ready', fromCache: true }),
        }
      : createInitialQueriesState(),
  );
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [savingKeys, setSavingKeys] = useState<Set<string>>(() => new Set());

  const stateRef = useRef(state);
  const queueRef = useRef(queue);
  const connectivityRef = useRef(connectivity);
  const authStateRef = useRef(authState);
  const syncingQueueRef = useRef(syncingQueue);
  const syncInFlightRef = useRef<Promise<void> | null>(null);
  const sessionSeqRef = useRef(0);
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

  stateRef.current = state;
  queueRef.current = queue;
  connectivityRef.current = connectivity;
  authStateRef.current = authState;
  syncingQueueRef.current = syncingQueue;

  const [booksFilter, setBooksFilterState] = useState<MobileBooksFilter>(DEFAULT_BOOKS_FILTER);
  const [booksNextCursor, setBooksNextCursor] = useState<string | null>(null);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [booksLoading, setBooksLoading] = useState(false);
  const [booksLoadingMore, setBooksLoadingMore] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [booksReloadNonce, setBooksReloadNonce] = useState(0);
  const [localBooksPages, setLocalBooksPages] = useState(1);
  const booksSeqRef = useRef(0);

  const [mediaFilter, setMediaFilterState] = useState<MobileMediaFilter>(DEFAULT_MEDIA_FILTER);
  const [mediaNextCursor, setMediaNextCursor] = useState<string | null>(null);
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoadingMore, setMediaLoadingMore] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaReloadNonce, setMediaReloadNonce] = useState(0);
  const [localMediaPages, setLocalMediaPages] = useState(1);
  const mediaSeqRef = useRef(0);

  const [collectionsNextCursor, setCollectionsNextCursor] = useState<string | null>(null);
  const [collectionsHasMore, setCollectionsHasMore] = useState(false);
  const [collectionsLoading, setCollectionsLoading] = useState(false);
  const [collectionsLoadingMore, setCollectionsLoadingMore] = useState(false);
  const [collectionsError, setCollectionsError] = useState<string | null>(null);
  const collectionsSeqRef = useRef(0);

  const [readingFilter, setReadingFilterState] = useState<MobileReadingFilter>(
    getDefaultMobileReadingFilter,
  );
  const [readingNextCursor, setReadingNextCursor] = useState<string | null>(null);
  const [readingHasMore, setReadingHasMore] = useState(false);
  const [readingSessionsLoading, setReadingSessionsLoading] = useState(false);
  const [readingSessionsLoadingMore, setReadingSessionsLoadingMore] = useState(false);
  const [readingSessionsError, setReadingSessionsError] = useState<string | null>(null);
  const [readingSummaryRemote, setReadingSummaryRemote] = useState<ReadingSummary | null>(null);
  const [readingSummaryLoading, setReadingSummaryLoading] = useState(false);
  const [readingSummaryError, setReadingSummaryError] = useState<string | null>(null);
  const [readingReloadNonce, setReadingReloadNonce] = useState(0);
  const [localReadingPages, setLocalReadingPages] = useState(1);
  const readingSeqRef = useRef(0);
  const readingSummarySeqRef = useRef(0);

  const apiOnline: boolean | null =
    authMode !== 'firebase'
      ? false
      : connectivity === 'checking'
        ? null
        : connectivity === 'online';

  const { libraryKey, queueKey } = useMemo(
    () =>
      getMobileStorageKeys(
        authMode === 'firebase' ? 'firebase' : 'demo',
        authMode === 'firebase' ? authIdentity : 'local-demo',
      ),
    [authIdentity, authMode],
  );

  const client = useMemo(
    () =>
      createMobileApiClient(async () => {
        if (authMode !== 'firebase') {
          return null;
        }
        return getAuthToken();
      }),
    [authMode, getAuthToken],
  );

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

  useEffect(() => {
    if (authMode === 'unauthenticated') {
      return;
    }

    const seq = ++sessionSeqRef.current;
    let active = true;
    setHydrated(false);
    requestedDomainsRef.current = new Set();
    invalidatedDomainsRef.current = new Set();
    activityLoadedPlanIdRef.current = null;
    booksLoadedOnceRef.current = false;
    mediaLoadedOnceRef.current = false;
    collectionsLoadedOnceRef.current = false;
    readingLoadedOnceRef.current = false;
    setBooksNextCursor(null);
    setBooksHasMore(false);
    setBooksError(null);
    setMediaNextCursor(null);
    setMediaHasMore(false);
    setMediaError(null);
    setCollectionsNextCursor(null);
    setCollectionsHasMore(false);
    setCollectionsError(null);
    setReadingNextCursor(null);
    setReadingHasMore(false);
    setReadingSessionsError(null);
    setReadingSummaryRemote(null);
    setReadingSummaryError(null);

    async function hydrateSession() {
      const fallback = authMode === 'demo' ? createInitialMobileState() : EMPTY_MOBILE_STATE;
      const [libResult, persistedQueue] = await Promise.all([
        mobilePersistence.readLibrary<
          BiblePlan,
          BibleActivity,
          BookItem,
          MediaItem,
          DashboardSummary,
          Collection,
          ReadingSession,
          ReadingGoal
        >(libraryKey, fallback, (plan) => ({ ...plan, translation: plan.translation ?? 'ARC' })),
        authMode === 'demo' ? Promise.resolve([]) : mobilePersistence.readQueue(queueKey),
      ]);
      if (!active || seq !== sessionSeqRef.current) return;

      const normalizedSnapshot: MobileState = {
        ...libResult.snapshot,
        collections: libResult.snapshot.collections ?? fallback.collections ?? [],
        readingSessions: libResult.snapshot.readingSessions ?? fallback.readingSessions ?? [],
        readingGoal:
          libResult.snapshot.readingGoal !== undefined
            ? libResult.snapshot.readingGoal
            : (fallback.readingGoal ?? null),
        dashboardSummary: libResult.snapshot.dashboardSummary ?? null,
        recentBooks: libResult.snapshot.recentBooks ?? [],
      };
      stateRef.current = normalizedSnapshot;
      queueRef.current = persistedQueue;
      setState(normalizedSnapshot);
      setQueue(persistedQueue);
      setHydrated(true);
    }

    void hydrateSession();
    return () => {
      active = false;
    };
  }, [authMode, libraryKey, queueKey]);

  useEffect(() => {
    if (!hydrated || authMode === 'unauthenticated') return;
    void mobilePersistence.writeLibrary(libraryKey, state);
  }, [authMode, hydrated, libraryKey, state]);

  useEffect(() => {
    if (!hydrated || authMode !== 'firebase') return;
    void mobilePersistence.writeQueue(queueKey, queue);
  }, [authMode, hydrated, queue, queueKey]);

  const executeRemoteOperation = useCallback(
    async (
      payload: OfflineOperationPayload,
      idempotencyKey: string,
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
          });
          if (res.error || !res.response.ok || !res.data) {
            throw classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível salvar o livro na API.',
            });
          }
          return {
            book: res.data,
            remappedId: { entityKind: 'book', tempId: payload.tempId, serverId: res.data.id },
          };
        }
        case 'book:update': {
          const res = await client.PATCH('/v1/books/{bookId}', {
            params: {
              path: { bookId: payload.bookId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: payload.patch,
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
            remappedId: { entityKind: 'media', tempId: payload.tempId, serverId: res.data.id },
          };
        }
        case 'media:update': {
          const res = await client.PATCH('/v1/media/{itemId}', {
            params: {
              path: { itemId: payload.itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: payload.patch,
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
    async (sessionSeq: number): Promise<DashboardSummary | null> => {
      if (syncMode === 'demo') return null;
      if (summaryInFlightRef.current) {
        return summaryInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('summary', { status: 'loading', error: null, errorKind: null });
        try {
          const res = await client.GET('/v1/dashboard/summary');
          if (sessionSeq !== sessionSeqRef.current) return null;
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível carregar o resumo.',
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
          if (sessionSeq !== sessionSeqRef.current) return null;
          const classified = classifyThrownError(err, 'Não foi possível carregar o resumo.');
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
    [client, setQueryState, syncMode],
  );

  const fetchRecentBooksInternal = useCallback(
    async (sessionSeq: number, summaryData?: DashboardSummary | null) => {
      if (syncMode === 'demo') return;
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
          });
          if (sessionSeq !== sessionSeqRef.current) return;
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
          if (sessionSeq !== sessionSeqRef.current) return;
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
    [client, setQueryState, syncMode],
  );

  const fetchPlansInternal = useCallback(
    async (sessionSeq: number) => {
      if (syncMode === 'demo') return;
      if (plansInFlightRef.current) {
        return plansInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('plans', { status: 'loading', error: null, errorKind: null });
        try {
          const plansRes = await client.GET('/v1/bible/plans');
          if (sessionSeq !== sessionSeqRef.current) return;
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
            plans: loadedPlans.map((serverPlan) =>
              pendingBiblePlanIds.has(serverPlan.id)
                ? (prev.plans.find((p) => p.id === serverPlan.id) ?? serverPlan)
                : serverPlan,
            ),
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
          if (sessionSeq !== sessionSeqRef.current) return;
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
    [client, setQueryState, syncMode],
  );

  const fetchActivityInternal = useCallback(
    async (sessionSeq: number, planId: string) => {
      if (syncMode === 'demo' || !planId) return;
      if (activityInFlightRef.current) {
        return activityInFlightRef.current;
      }

      const run = (async () => {
        setQueryState('activity', { status: 'loading', error: null, errorKind: null });
        try {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
          });
          if (sessionSeq !== sessionSeqRef.current) return;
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
          if (sessionSeq !== sessionSeqRef.current) return;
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
    [client, setQueryState, syncMode],
  );

  const flushQueueInternal = useCallback(
    async (sessionSeq: number): Promise<{ authExpired: boolean; offline: boolean }> => {
      if (syncingQueueRef.current || queueRef.current.length === 0) {
        return { authExpired: false, offline: false };
      }

      setSyncingQueue(true);
      const touchedDomains = new Set<QueryDomain>();
      try {
        const result = await flushOfflineQueue(
          queueRef.current,
          async (op) => {
            if (sessionSeq !== sessionSeqRef.current) {
              throw new DOMException('Session changed', 'AbortError');
            }
            const exec = await executeRemoteOperation(op.payload, op.idempotencyKey);
            if (sessionSeq !== sessionSeqRef.current) return {};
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
              if (sessionSeq !== sessionSeqRef.current) return;
              queueRef.current = updatedQueue;
              setQueue(updatedQueue);
            },
          },
        );

        if (sessionSeq !== sessionSeqRef.current) {
          return { authExpired: false, offline: false };
        }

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

        return { authExpired: result.authExpired, offline: result.offline };
      } finally {
        setSyncingQueue(false);
      }
    },
    [executeRemoteOperation],
  );

  const fetchBooksPage = useCallback(
    async (filter: MobileBooksFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo') return;
      const seq = ++booksSeqRef.current;
      const sessionSeq = sessionSeqRef.current;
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
        });
        if (seq !== booksSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        setState((prev) => ({
          ...prev,
          books: append
            ? mergeUniqueById(prev.books, nextItems)
            : mergeServerItemsWithPending(nextItems, prev.books, 'book', queueRef.current),
        }));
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
        if (seq !== booksSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq === booksSeqRef.current) {
          setBooksLoading(false);
          setBooksLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  const fetchMediaPage = useCallback(
    async (filter: MobileMediaFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo') return;
      const seq = ++mediaSeqRef.current;
      const sessionSeq = sessionSeqRef.current;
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
        });
        if (seq !== mediaSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        setState((prev) => ({
          ...prev,
          mediaItems: append
            ? mergeUniqueById(prev.mediaItems, nextItems)
            : mergeServerItemsWithPending(nextItems, prev.mediaItems, 'media', queueRef.current),
        }));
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
        if (seq !== mediaSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq === mediaSeqRef.current) {
          setMediaLoading(false);
          setMediaLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  const fetchCollectionsPage = useCallback(
    async (cursor: string | null, append: boolean) => {
      if (syncMode === 'demo') return;
      const seq = ++collectionsSeqRef.current;
      const sessionSeq = sessionSeqRef.current;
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
        });
        if (seq !== collectionsSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq !== collectionsSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq === collectionsSeqRef.current) {
          setCollectionsLoading(false);
          setCollectionsLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  const fetchReadingSummaryInternal = useCallback(
    async (filter: MobileReadingFilter, sessionSeq: number) => {
      if (syncMode === 'demo') return;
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
        });
        if (seq !== readingSummarySeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq !== readingSummarySeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
    [client, syncMode],
  );

  const fetchReadingSessionsPage = useCallback(
    async (filter: MobileReadingFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo') return;
      const seq = ++readingSeqRef.current;
      const sessionSeq = sessionSeqRef.current;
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
        });
        if (seq !== readingSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq !== readingSeqRef.current || sessionSeq !== sessionSeqRef.current) return;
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
        if (seq === readingSeqRef.current) {
          setReadingSessionsLoading(false);
          setReadingSessionsLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  const flushIfNeeded = useCallback(
    async (sessionSeq: number): Promise<boolean> => {
      if (queueRef.current.length === 0) return true;
      const flushRes = await flushQueueInternal(sessionSeq);
      if (sessionSeq !== sessionSeqRef.current || flushRes.offline || flushRes.authExpired) {
        return false;
      }
      return true;
    },
    [flushQueueInternal],
  );

  const refreshActiveDomains = useCallback(
    async (domainsToRefresh: Iterable<QueryDomain>, force = false) => {
      if (!hydrated || authMode !== 'firebase') return;
      const sessionSeq = sessionSeqRef.current;
      const set = new Set(domainsToRefresh);
      const tasks: Promise<unknown>[] = [];

      if (set.has('summary') && (force || requestedDomainsRef.current.has('summary'))) {
        tasks.push(
          fetchSummaryInternal(sessionSeq).then(async (summary) => {
            if (
              summary &&
              (requestedDomainsRef.current.has('recentBooks') || set.has('recentBooks'))
            ) {
              await fetchRecentBooksInternal(sessionSeq, summary);
            }
          }),
        );
      } else if (
        set.has('recentBooks') &&
        (force || requestedDomainsRef.current.has('recentBooks'))
      ) {
        tasks.push(fetchRecentBooksInternal(sessionSeq));
      }

      if (set.has('plans') && (force || requestedDomainsRef.current.has('plans'))) {
        tasks.push(fetchPlansInternal(sessionSeq));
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
        tasks.push(fetchReadingSummaryInternal(readingFilter, sessionSeq));
      }
      if (set.has('activity') && (force || requestedDomainsRef.current.has('activity'))) {
        const targetPlanId = stateRef.current.activePlanId ?? activityLoadedPlanIdRef.current;
        if (targetPlanId) {
          tasks.push(fetchActivityInternal(sessionSeq, targetPlanId));
        }
      }

      await Promise.all(tasks);
    },
    [
      authMode,
      booksFilter,
      fetchActivityInternal,
      fetchBooksPage,
      fetchCollectionsPage,
      fetchMediaPage,
      fetchPlansInternal,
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
      if (syncMode === 'demo') return;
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
    [refreshActiveDomains, syncMode],
  );

  const ensureDashboardLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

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

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;

    const summary = needSummary
      ? await fetchSummaryInternal(sessionSeq)
      : stateRef.current.dashboardSummary;
    if (sessionSeq !== sessionSeqRef.current) return;

    if (summary) {
      await fetchRecentBooksInternal(sessionSeq, summary);
    } else if (needRecent && stateRef.current.dashboardSummary) {
      await fetchRecentBooksInternal(sessionSeq, stateRef.current.dashboardSummary);
    }
  }, [authMode, fetchRecentBooksInternal, fetchSummaryInternal, flushIfNeeded, hydrated]);

  const ensureBooksLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

    const firstRequest = !requestedDomainsRef.current.has('books');
    requestedDomainsRef.current.add('books');
    const needSummary =
      !stateRef.current.dashboardSummary || invalidatedDomainsRef.current.has('summary');
    const needBooks =
      firstRequest || !booksLoadedOnceRef.current || invalidatedDomainsRef.current.has('books');
    if (!needSummary && !needBooks) {
      return;
    }

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;

    await Promise.all([
      needSummary ? fetchSummaryInternal(sessionSeq) : Promise.resolve(null),
      needBooks ? fetchBooksPage(booksFilter, null, false) : Promise.resolve(),
    ]);
  }, [authMode, booksFilter, fetchBooksPage, fetchSummaryInternal, flushIfNeeded, hydrated]);

  const ensureMediaLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

    const firstRequest = !requestedDomainsRef.current.has('media');
    requestedDomainsRef.current.add('media');
    const needSummary =
      !stateRef.current.dashboardSummary || invalidatedDomainsRef.current.has('summary');
    const needMedia =
      firstRequest || !mediaLoadedOnceRef.current || invalidatedDomainsRef.current.has('media');
    if (!needSummary && !needMedia) return;

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;

    await Promise.all([
      needSummary ? fetchSummaryInternal(sessionSeq) : Promise.resolve(null),
      needMedia ? fetchMediaPage(mediaFilter, null, false) : Promise.resolve(),
    ]);
  }, [authMode, fetchMediaPage, fetchSummaryInternal, flushIfNeeded, hydrated, mediaFilter]);

  const ensureCollectionsLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

    const firstRequest = !requestedDomainsRef.current.has('collections');
    requestedDomainsRef.current.add('collections');
    if (
      !firstRequest &&
      collectionsLoadedOnceRef.current &&
      !invalidatedDomainsRef.current.has('collections')
    ) {
      return;
    }

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;
    await fetchCollectionsPage(null, false);
  }, [authMode, fetchCollectionsPage, flushIfNeeded, hydrated]);

  const ensureReadingLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

    const firstRequest = !requestedDomainsRef.current.has('reading');
    requestedDomainsRef.current.add('reading');
    if (
      !firstRequest &&
      readingLoadedOnceRef.current &&
      !invalidatedDomainsRef.current.has('reading')
    ) {
      return;
    }

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;

    await Promise.all([
      fetchReadingSessionsPage(readingFilter, null, false),
      fetchReadingSummaryInternal(readingFilter, sessionSeq),
    ]);
  }, [
    authMode,
    fetchReadingSessionsPage,
    fetchReadingSummaryInternal,
    flushIfNeeded,
    hydrated,
    readingFilter,
  ]);

  const ensurePlansLoaded = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    const sessionSeq = sessionSeqRef.current;

    const firstRequest = !requestedDomainsRef.current.has('plans');
    requestedDomainsRef.current.add('plans');
    if (
      !firstRequest &&
      stateRef.current.plans.length > 0 &&
      !invalidatedDomainsRef.current.has('plans')
    ) {
      return;
    }

    const ok = await flushIfNeeded(sessionSeq);
    if (!ok || sessionSeq !== sessionSeqRef.current) return;
    await fetchPlansInternal(sessionSeq);
  }, [authMode, fetchPlansInternal, flushIfNeeded, hydrated]);

  const ensureActivityLoaded = useCallback(
    async (planId?: string) => {
      if (!hydrated || authMode !== 'firebase') return;
      const sessionSeq = sessionSeqRef.current;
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

      const ok = await flushIfNeeded(sessionSeq);
      if (!ok || sessionSeq !== sessionSeqRef.current) return;
      await fetchActivityInternal(sessionSeq, targetPlanId);
    },
    [authMode, fetchActivityInternal, flushIfNeeded, hydrated],
  );

  const syncFromApi = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const seq = sessionSeqRef.current;
    const run = (async () => {
      try {
        if (queueRef.current.length > 0) {
          setConnectivity('checking');
          const flushRes = await flushQueueInternal(seq);
          if (seq !== sessionSeqRef.current || flushRes.offline || flushRes.authExpired) {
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
  }, [authMode, flushQueueInternal, hydrated, refreshActiveDomains]);

  useEffect(() => {
    if (!hydrated || authMode !== 'firebase') return;
    if (queueRef.current.length > 0) {
      void syncFromApi();
    }
  }, [authMode, hydrated, syncFromApi]);

  const syncNow = useCallback(async () => {
    if (authMode !== 'firebase') return;
    if (authStateRef.current === 'expired') {
      try {
        await getAuthToken(true);
      } catch (err) {
        const classified = classifyThrownError(err, 'Sessão expirada.');
        if (classified.kind === 'auth') {
          setAuthState('expired');
          return;
        }
      }
    }
    await syncFromApi();
  }, [authMode, getAuthToken, syncFromApi]);

  const retryDashboard = useCallback(async () => {
    if (authMode !== 'firebase') return;
    invalidatedDomainsRef.current.add('summary');
    invalidatedDomainsRef.current.add('recentBooks');
    await ensureDashboardLoaded();
  }, [authMode, ensureDashboardLoaded]);

  const retryRecentBooks = useCallback(async () => {
    if (authMode !== 'firebase') return;
    requestedDomainsRef.current.add('recentBooks');
    invalidatedDomainsRef.current.add('recentBooks');
    await fetchRecentBooksInternal(sessionSeqRef.current);
  }, [authMode, fetchRecentBooksInternal]);

  const retryPlans = useCallback(async () => {
    if (authMode !== 'firebase') return;
    invalidatedDomainsRef.current.add('plans');
    await ensurePlansLoaded();
  }, [authMode, ensurePlansLoaded]);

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
    if (!hydrated || authMode !== 'firebase') return;
    if (!requestedDomainsRef.current.has('books')) return;
    if (!booksLoadedOnceRef.current && booksReloadNonce === 0) return;
    void fetchBooksPage(booksFilter, null, false);
  }, [authMode, booksFilter, booksReloadNonce, fetchBooksPage, hydrated]);

  useEffect(() => {
    if (!hydrated || authMode !== 'firebase') return;
    if (!requestedDomainsRef.current.has('media')) return;
    if (!mediaLoadedOnceRef.current && mediaReloadNonce === 0) return;
    void fetchMediaPage(mediaFilter, null, false);
  }, [authMode, fetchMediaPage, hydrated, mediaFilter, mediaReloadNonce]);

  useEffect(() => {
    if (!hydrated || authMode !== 'firebase') return;
    if (!requestedDomainsRef.current.has('reading')) return;
    if (!readingLoadedOnceRef.current && readingReloadNonce === 0) return;
    void fetchReadingSessionsPage(readingFilter, null, false);
    void fetchReadingSummaryInternal(readingFilter, sessionSeqRef.current);
  }, [
    authMode,
    fetchReadingSessionsPage,
    fetchReadingSummaryInternal,
    hydrated,
    readingFilter,
    readingReloadNonce,
  ]);

  const setBooksFilter = useCallback((next: Partial<MobileBooksFilter>) => {
    setBooksFilterState((prev) => {
      const merged: MobileBooksFilter = {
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
        return prev;
      }
      setLocalBooksPages(1);
      setBooksNextCursor(null);
      setBooksError(null);
      return merged;
    });
  }, []);

  const setMediaFilter = useCallback((next: Partial<MobileMediaFilter>) => {
    setMediaFilterState((prev) => {
      const merged: MobileMediaFilter = {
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
        return prev;
      }
      setLocalMediaPages(1);
      setMediaNextCursor(null);
      setMediaError(null);
      return merged;
    });
  }, []);

  const loadMoreBooks = useCallback(async () => {
    if (syncMode === 'remote' && connectivity !== 'offline') {
      if (!booksNextCursor || booksLoading || booksLoadingMore) return;
      await fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setLocalBooksPages((prev) => prev + 1);
  }, [
    booksFilter,
    booksLoading,
    booksLoadingMore,
    booksNextCursor,
    connectivity,
    fetchBooksPage,
    syncMode,
  ]);

  const loadMoreMedia = useCallback(async () => {
    if (syncMode === 'remote' && connectivity !== 'offline') {
      if (!mediaNextCursor || mediaLoading || mediaLoadingMore) return;
      await fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setLocalMediaPages((prev) => prev + 1);
  }, [
    connectivity,
    fetchMediaPage,
    mediaFilter,
    mediaLoading,
    mediaLoadingMore,
    mediaNextCursor,
    syncMode,
  ]);

  const retryBooks = useCallback(() => {
    if (syncMode === 'demo') return;
    requestedDomainsRef.current.add('books');
    invalidatedDomainsRef.current.add('books');
    if (booksNextCursor && state.books.length > 0) {
      void fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setBooksReloadNonce((n) => n + 1);
  }, [booksFilter, booksNextCursor, fetchBooksPage, state.books.length, syncMode]);

  const retryMedia = useCallback(() => {
    if (syncMode === 'demo') return;
    requestedDomainsRef.current.add('media');
    invalidatedDomainsRef.current.add('media');
    if (mediaNextCursor && state.mediaItems.length > 0) {
      void fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setMediaReloadNonce((n) => n + 1);
  }, [fetchMediaPage, mediaFilter, mediaNextCursor, state.mediaItems.length, syncMode]);

  const loadMoreCollections = useCallback(async () => {
    if (syncMode === 'demo' || connectivity === 'offline') return;
    if (!collectionsNextCursor || collectionsLoading || collectionsLoadingMore) return;
    await fetchCollectionsPage(collectionsNextCursor, true);
  }, [
    collectionsLoading,
    collectionsLoadingMore,
    collectionsNextCursor,
    connectivity,
    fetchCollectionsPage,
    syncMode,
  ]);

  const retryCollections = useCallback(() => {
    if (syncMode === 'demo') return;
    requestedDomainsRef.current.add('collections');
    invalidatedDomainsRef.current.add('collections');
    if (collectionsNextCursor && state.collections.length > 0) {
      void fetchCollectionsPage(collectionsNextCursor, true);
      return;
    }
    void fetchCollectionsPage(null, false);
  }, [collectionsNextCursor, fetchCollectionsPage, state.collections.length, syncMode]);

  const setReadingFilter = useCallback((next: Partial<MobileReadingFilter>) => {
    setReadingFilterState((prev) => {
      const merged: MobileReadingFilter = {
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
    if (syncMode === 'remote' && connectivity !== 'offline') {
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
    syncMode,
  ]);

  const retryReading = useCallback(() => {
    if (syncMode === 'demo') return;
    requestedDomainsRef.current.add('reading');
    invalidatedDomainsRef.current.add('reading');
    if (readingNextCursor && state.readingSessions.length > 0) {
      void fetchReadingSessionsPage(readingFilter, readingNextCursor, true);
      return;
    }
    setReadingReloadNonce((n) => n + 1);
  }, [
    fetchReadingSessionsPage,
    readingFilter,
    readingNextCursor,
    state.readingSessions.length,
    syncMode,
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
    if (connectivityRef.current === 'offline') {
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

      if (syncMode === 'demo') {
        setState((prev) => ({
          ...prev,
          activePlanId: planId,
        }));
        return;
      }

      requireRemoteOnline('definir o plano ativo');
      const idempotencyKey = generateIdempotencyKey('active-plan');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const res = await client.PUT('/v1/bible/active-plan', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: { planId },
        });
        if (res.error || !res.response.ok) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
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
          await fetchActivityInternal(sessionSeqRef.current, planId);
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
    [beginSaving, client, fetchActivityInternal, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        const defaultSchedule: BiblePlanSchedule | undefined =
          input.schedule ??
          (input.planType !== 'free'
            ? {
                startDate: now.slice(0, 10),
                chaptersPerDay: 3,
                frequency: 'daily',
                catchUpPolicy: 'recalculate',
                pausedAt: null,
              }
            : undefined);
        const created: BiblePlan = {
          id: `local-plan-${Date.now()}`,
          name: input.name,
          translation: 'ARC',
          planType: input.planType,
          status: 'active',
          completedCount: 0,
          completedChapters: {},
          ...(defaultSchedule ? { schedule: defaultSchedule } : {}),
          startedAt: now,
          finishedAt: null,
          updatedAt: now,
        };
        setState((prev) => ({
          ...prev,
          plans: [created, ...prev.plans],
          activePlanId: created.id,
          activity: null,
        }));
        return created;
      }

      requireRemoteOnline('criar o plano de leitura');
      const idempotencyKey = generateIdempotencyKey('plan-create');
      try {
        const res = await client.POST('/v1/bible/plans', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        });
        if (res.error || !res.response.ok || !res.data) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível criar o plano de leitura.',
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const created = res.data;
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
    [client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const updatePlanSchedule = useCallback(
    async (planId: string, schedule: BiblePlanSchedule): Promise<BiblePlan | null> => {
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        let updated: BiblePlan | null = null;
        setState((prev) => {
          const nextPlans = prev.plans.map((p) => {
            if (p.id !== planId) return p;
            updated = { ...p, schedule, updatedAt: now };
            return updated;
          });
          return { ...prev, plans: nextPlans };
        });
        return updated;
      }

      requireRemoteOnline('atualizar o calendário do plano');
      const idempotencyKey = generateIdempotencyKey('plan-schedule');
      const endSaving = beginSaving('bible_plan', planId);
      try {
        const res = await client.PATCH('/v1/bible/plans/{planId}', {
          params: {
            path: { planId },
            header: { 'Idempotency-Key': idempotencyKey },
          },
          body: { schedule },
        });
        if (res.error || !res.response.ok || !res.data) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível atualizar o calendário do plano.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        const updatedPlan = res.data;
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
    [beginSaving, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const archivePlan = useCallback(
    async (planId: string) => {
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        setState((prev) => {
          const nextPlans = prev.plans.map((p) =>
            p.id === planId ? { ...p, status: 'archived' as const, updatedAt: now } : p,
          );
          const nextActiveId =
            prev.activePlanId === planId
              ? (selectFallbackActiveBiblePlan(nextPlans, planId)?.id ?? null)
              : prev.activePlanId;
          return {
            ...prev,
            plans: nextPlans,
            activePlanId: nextActiveId,
            activity: prev.activePlanId === planId ? null : prev.activity,
          };
        });
        return;
      }

      requireRemoteOnline('arquivar o plano de leitura');
      const wasActive = activePlan?.id === planId;
      const idempotencyKey = generateIdempotencyKey('plan-archive');
      const endSaving = beginSaving('bible_plan', planId);
      let updatedPlan: BiblePlan;

      try {
        const res = await client.PATCH('/v1/bible/plans/{planId}', {
          params: {
            path: { planId },
            header: { 'Idempotency-Key': idempotencyKey },
          },
          body: { status: 'archived' },
        });
        if (res.error || !res.response.ok || !res.data) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível arquivar o plano de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        updatedPlan = res.data;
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
            stateRef.current.plans.map((p) => (p.id === planId ? updatedPlan : p)),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (fallback && requestedDomainsRef.current.has('activity')) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
        activityLoadedPlanIdRef.current = fallbackActivity ? fallback.id : null;
      } else if (wasActive) {
        activityLoadedPlanIdRef.current = null;
      }

      setState((prev) => {
        const nextPlans = prev.plans.map((p) => (p.id === planId ? updatedPlan : p));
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
    [activePlan?.id, beginSaving, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const unarchivePlan = useCallback(
    async (planId: string) => {
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => {
            if (p.id !== planId) return p;
            const restoredStatus: BiblePlan['status'] =
              p.completedCount >= TOTAL_BIBLE_CHAPTERS ? 'completed' : 'active';
            return {
              ...p,
              status: restoredStatus,
              finishedAt: restoredStatus === 'completed' ? (p.finishedAt ?? now) : null,
              updatedAt: now,
            };
          }),
          activePlanId: prev.activePlanId ?? planId,
        }));
        return;
      }

      requireRemoteOnline('restaurar o plano de leitura');
      const willPromote = activePlan === null;
      const idempotencyKey = generateIdempotencyKey('plan-restore');
      const endSaving = beginSaving('bible_plan', planId);
      let updatedPlan: BiblePlan;

      try {
        const res = await client.PATCH('/v1/bible/plans/{planId}', {
          params: {
            path: { planId },
            header: { 'Idempotency-Key': idempotencyKey },
          },
          body: { status: 'active' },
        });
        if (res.error || !res.response.ok || !res.data) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível restaurar o plano de leitura.',
            isUpdateOrDelete: true,
          });
          if (err.kind === 'auth') setAuthState('expired');
          throw err;
        }
        updatedPlan = res.data;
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
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId } },
        });
        promotedActivity = actRes.data ?? null;
        activityLoadedPlanIdRef.current = promotedActivity ? planId : null;
      }

      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === planId ? updatedPlan : p)),
        activePlanId: prev.activePlanId ?? planId,
        activity: prev.activePlanId === null ? promotedActivity : prev.activity,
      }));
      void invalidateDomains('bible:plan_change');
    },
    [activePlan, beginSaving, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      if (syncMode === 'demo') {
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
            activity: prev.activePlanId === planId ? null : prev.activity,
          };
        });
        return;
      }

      requireRemoteOnline('excluir o plano de leitura');
      const wasActive = activePlan?.id === planId;
      const idempotencyKey = generateIdempotencyKey('plan-delete');
      const endSaving = beginSaving('bible_plan', planId);

      try {
        const res = await client.DELETE('/v1/bible/plans/{planId}', {
          params: {
            path: { planId },
            header: { 'Idempotency-Key': idempotencyKey },
          },
        });
        if (res.error || !res.response.ok) {
          const err = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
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
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
        activityLoadedPlanIdRef.current = fallbackActivity ? fallback.id : null;
      } else if (wasActive) {
        activityLoadedPlanIdRef.current = null;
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
    [activePlan?.id, beginSaving, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const applyLocalChapterItems = useCallback(
    (
      targetPlanId: string,
      items: ReadonlyArray<{ bookCode: string; chapters: readonly number[] }>,
      completed: boolean,
      isEditingActive: boolean,
      trackDemoActivity: boolean,
    ) => {
      const today = new Date().toISOString().slice(0, 10);
      setState((prev) => {
        let addedCount = 0;
        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== targetPlanId) return plan;

          const nextMap: Record<string, number[]> = { ...plan.completedChapters };
          const modifiedBooks = new Set<string>();
          let lastAddedBook = '';
          let lastAddedChapter = 0;

          for (const item of items) {
            modifiedBooks.add(item.bookCode);
            const set = new Set(nextMap[item.bookCode] ?? []);
            let bookMaxAdded = 0;

            for (const ch of item.chapters) {
              if (completed) {
                if (!set.has(ch)) {
                  set.add(ch);
                  addedCount += 1;
                  bookMaxAdded = Math.max(bookMaxAdded, ch);
                }
              } else {
                set.delete(ch);
              }
            }

            if (bookMaxAdded > 0) {
              lastAddedBook = item.bookCode;
              lastAddedChapter = bookMaxAdded;
            }

            if (set.size === 0) {
              delete nextMap[item.bookCode];
            } else {
              nextMap[item.bookCode] = Array.from(set).sort((a, b) => a - b);
            }
          }

          const completedCount = recountPlan(nextMap);
          const now = new Date().toISOString();
          const { lastRead, ...otherFields } = plan;
          let position = lastRead;
          if (lastAddedBook) {
            position = { bookCode: lastAddedBook, chapter: lastAddedChapter, readAt: now };
          } else if (lastRead && modifiedBooks.has(lastRead.bookCode)) {
            if (!(nextMap[lastRead.bookCode] ?? []).includes(lastRead.chapter)) {
              position = undefined;
            }
          }
          const nextStatus: BiblePlan['status'] =
            plan.status === 'archived'
              ? 'archived'
              : completedCount >= TOTAL_BIBLE_CHAPTERS
                ? 'completed'
                : 'active';

          return {
            ...otherFields,
            ...(position ? { lastRead: position } : {}),
            completedChapters: nextMap,
            completedCount,
            status: nextStatus,
            finishedAt: completedCount >= TOTAL_BIBLE_CHAPTERS ? (plan.finishedAt ?? now) : null,
            updatedAt: now,
          };
        });

        const days = prev.activity?.planId === targetPlanId ? prev.activity.days : {};
        const activity =
          trackDemoActivity && isEditingActive && addedCount > 0
            ? localBibleActivity(targetPlanId, today, {
                ...days,
                [today]: (days[today] ?? 0) + addedCount,
              })
            : prev.activity;

        return { ...prev, plans: nextPlans, activity };
      });
    },
    [],
  );

  const executeChapterMutation = useCallback(
    async (
      targetPlan: BiblePlan,
      items: Array<{ bookCode: string; chapters: number[] }>,
      completed: boolean,
      payload: OfflineOperationPayload,
      opLabel: string,
      idempotencyKey: string,
    ): Promise<MutationOutcome> => {
      const isEditingActive = targetPlan.id === activePlan?.id && targetPlan.status !== 'archived';
      if (syncMode === 'demo') {
        applyLocalChapterItems(targetPlan.id, items, completed, isEditingActive, true);
        return { status: 'local' };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para salvar os capítulos lidos.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const queueOffline = () => {
        const enq = enqueueOfflineOperation(queueRef.current, {
          idempotencyKey,
          entityKind: 'bible_plan',
          entityId: targetPlan.id,
          label: opLabel,
          payload,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        applyLocalChapterItems(targetPlan.id, items, completed, isEditingActive, false);
        return {
          status: 'queued' as const,
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      if (connectivityRef.current === 'offline') {
        return queueOffline();
      }

      const endSaving = beginSaving('bible_plan', targetPlan.id);
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        const updatedPlan = result.plan;
        if (!updatedPlan) {
          return { status: 'saved' };
        }
        setAuthState('authenticated');
        let nextActivity: BibleActivity | undefined;
        if (isEditingActive && requestedDomainsRef.current.has('activity')) {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: targetPlan.id } },
          });
          nextActivity = actRes.data;
        }
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)),
          activity:
            prev.activePlanId === targetPlan.id ? (nextActivity ?? prev.activity) : prev.activity,
        }));
        void invalidateDomains('bible:toggle_chapters');
        return { status: 'saved' };
      } catch (err) {
        const classified = classifyThrownError(
          err,
          'Não foi possível atualizar os capítulos na API.',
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
      activePlan?.id,
      applyLocalChapterItems,
      beginSaving,
      client,
      executeRemoteOperation,
      invalidateDomains,
      syncMode,
    ],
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
        return { status: syncMode === 'demo' ? 'local' : 'saved' };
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
      );
    },
    [activePlan, executeChapterMutation, syncMode],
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
        return { status: syncMode === 'demo' ? 'local' : 'saved' };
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
    [activePlan, executeChapterMutation, syncMode],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean, planId?: string): Promise<MutationOutcome> => {
      const total = bookChapterMap.get(bookCode);
      if (!total) return { status: syncMode === 'demo' ? 'local' : 'saved' };
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      return toggleChapters(bookCode, chapters, completed, planId);
    },
    [syncMode, toggleChapters],
  );

  const addBook = useCallback(
    async (input: CreateBookInput): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        const localBook = buildLocalBook(`local-book-${Date.now()}`, input, now);
        setState((prev) => ({
          ...prev,
          books: [localBook, ...prev.books],
        }));
        return { status: 'local', data: localBook };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para salvar o livro.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = generateIdempotencyKey('book-create');
      const tempId = createPendingEntityId('book');
      const payload: OfflineOperationPayload = {
        type: 'book:create',
        tempId,
        input,
      };

      const queueOffline = () => {
        const localBook = buildLocalBook(tempId, input, now);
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

      if (connectivityRef.current === 'offline') {
        return queueOffline();
      }

      const endSaving = beginSaving('book', tempId);
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        if (!result.book) {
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
    [beginSaving, booksFilter, executeRemoteOperation, invalidateDomains, syncMode],
  );

  const updateBookPatch = useCallback(
    async (bookId: string, patch: UpdateBookInput): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        let updatedLocal: BookItem | undefined;
        setState((prev) => ({
          ...prev,
          books: prev.books.map((book) => {
            if (book.id !== bookId) return book;
            updatedLocal = applyBookPatchLocally(book, patch, now);
            return updatedLocal;
          }),
        }));
        return { status: 'local', ...(updatedLocal ? { data: updatedLocal } : {}) };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para salvar as alterações do livro.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const existing = stateRef.current.books.find((b) => b.id === bookId);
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
          label: `Atualizar "${existing?.title ?? 'livro'}"`,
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

      if (connectivityRef.current === 'offline' || isPendingEntityId(bookId)) {
        return queueOffline();
      }

      const endSaving = beginSaving('book', bookId);
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        if (!result.book) {
          return { status: 'saved' };
        }
        const savedBook = result.book;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          books: matchesBookFilter(savedBook, booksFilter)
            ? prev.books.map((b) => (b.id === bookId ? savedBook : b))
            : prev.books.filter((b) => b.id !== bookId),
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
    [beginSaving, booksFilter, executeRemoteOperation, invalidateDomains, syncMode],
  );

  const logReadingSession = useCallback(
    async (
      input: CreateReadingSessionInput,
    ): Promise<MutationOutcome<CreateReadingSessionResult>> => {
      const now = new Date().toISOString();
      const targetBook =
        stateRef.current.books.find((b) => b.id === input.bookId) ??
        stateRef.current.recentBooks.find((b) => b.id === input.bookId);

      if (syncMode === 'demo') {
        if (!targetBook) {
          throw new Error('Livro não encontrado na estante.');
        }
        const applied = applyReadingSessionToBookLocally(
          targetBook,
          input,
          `mobile-rsess-${Date.now()}`,
          now,
        );
        setState((prev) => ({
          ...prev,
          books: prev.books.map((b) => (b.id === applied.book.id ? applied.book : b)),
          recentBooks: prev.recentBooks.map((b) => (b.id === applied.book.id ? applied.book : b)),
          readingSessions: sortReadingSessionsDesc([applied.session, ...prev.readingSessions]),
        }));
        return {
          status: 'local',
          data: { session: applied.session, book: applied.book },
        };
      }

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

      if (connectivityRef.current === 'offline' || isPendingEntityId(input.bookId)) {
        return queueOffline();
      }

      const endSaving = beginSaving('reading_session', tempId);
      const sessionSeq = sessionSeqRef.current;
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        if (sessionSeq !== sessionSeqRef.current) {
          return { status: 'saved' };
        }
        if (!result.readingSession || !result.book) {
          return { status: 'saved' };
        }
        const savedSession = result.readingSession;
        const savedBook = result.book;
        setConnectivity('online');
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
            matchesMobileReadingFilter(savedSession, readingFilter)
              ? mergeUniqueById([savedSession], prev.readingSessions)
              : prev.readingSessions,
          ),
        }));
        void invalidateDomains('reading:session_change');
        if (requestedDomainsRef.current.has('reading')) {
          void fetchReadingSummaryInternal(readingFilter, sessionSeq);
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
      fetchReadingSummaryInternal,
      invalidateDomains,
      readingFilter,
      syncMode,
    ],
  );

  const deleteReadingSession = useCallback(
    async (sessionId: string, revertProgress = false): Promise<MutationOutcome> => {
      const target = stateRef.current.readingSessions.find((s) => s.id === sessionId);
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        setState((prev) => ({
          ...prev,
          readingSessions: prev.readingSessions.filter((s) => s.id !== sessionId),
          books:
            revertProgress && target
              ? prev.books.map((b) => {
                  if (b.id !== target.bookId) return b;
                  if (
                    target.kind === 'edition_change' &&
                    target.fromTotalPages &&
                    target.toTotalPages &&
                    b.details.totalPages === target.toTotalPages &&
                    b.details.currentPage === target.toPage
                  ) {
                    return {
                      ...b,
                      details: {
                        ...b.details,
                        totalPages: target.fromTotalPages,
                        currentPage: Math.min(target.fromPage, target.fromTotalPages),
                      },
                      updatedAt: now,
                    };
                  }
                  if (b.details.currentPage === target.toPage) {
                    return {
                      ...b,
                      status:
                        target.fromPage < b.details.totalPages && b.status === 'completed'
                          ? 'in_progress'
                          : target.fromPage === 0 && b.status === 'in_progress'
                            ? 'planned'
                            : b.status,
                      finishedAt:
                        target.fromPage < b.details.totalPages && b.status === 'completed'
                          ? null
                          : b.finishedAt,
                      details: { ...b.details, currentPage: target.fromPage },
                      updatedAt: now,
                    };
                  }
                  return b;
                })
              : prev.books,
        }));
        return { status: 'local' };
      }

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
      const sessionSeq = sessionSeqRef.current;
      try {
        const res = await client.DELETE('/v1/reading/sessions/{sessionId}', {
          params: {
            path: { sessionId },
            query: { revertProgress },
            header: { 'Idempotency-Key': idempotencyKey },
          },
        });
        if (sessionSeq !== sessionSeqRef.current) return { status: 'saved' };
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
        if (requestedDomainsRef.current.has('reading')) {
          void fetchReadingSummaryInternal(readingFilter, sessionSeq);
          if (revertProgress) {
            void fetchBooksPage(booksFilter, null, false);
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
      fetchReadingSummaryInternal,
      invalidateDomains,
      readingFilter,
      requireRemoteOnline,
      syncMode,
    ],
  );

  const saveReadingGoal = useCallback(
    async (input: UpsertReadingGoalInput): Promise<ReadingGoal | null> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        const saved: ReadingGoal = {
          metric: input.metric,
          period: input.period,
          target: input.target,
          active: input.active ?? true,
          updatedAt: now,
        };
        setState((prev) => ({ ...prev, readingGoal: saved }));
        return saved;
      }

      requireRemoteOnline('salvar a meta de leitura');
      const idempotencyKey = generateIdempotencyKey('rgoal-put');
      const sessionSeq = sessionSeqRef.current;
      try {
        const res = await client.PUT('/v1/reading/goal', {
          params: { header: { 'Idempotency-Key': idempotencyKey } },
          body: input,
        });
        if (sessionSeq !== sessionSeqRef.current) return null;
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
          void fetchReadingSummaryInternal(readingFilter, sessionSeq);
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
      requireRemoteOnline,
      syncMode,
    ],
  );

  const advancePages = useCallback(
    async (bookId: string, delta: number): Promise<MutationOutcome<BookItem>> => {
      const target = stateRef.current.books.find((b) => b.id === bookId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };

      const nextPage = Math.max(
        0,
        Math.min(target.details.totalPages, target.details.currentPage + delta),
      );
      if (nextPage <= target.details.currentPage) {
        const nextStatus: BookItem['status'] =
          nextPage >= target.details.totalPages ? 'completed' : 'in_progress';
        return updateBookPatch(bookId, { currentPage: nextPage, status: nextStatus });
      }

      const outcome = await logReadingSession({
        bookId,
        kind: 'reading',
        source: 'progress_advance',
        toPage: nextPage,
        note: '',
        syncBookProgress: true,
      });
      return {
        status: outcome.status,
        ...(outcome.data?.book ? { data: outcome.data.book } : {}),
        ...(outcome.operationId ? { operationId: outcome.operationId } : {}),
      };
    },
    [logReadingSession, syncMode, updateBookPatch],
  );

  const markCompleted = useCallback(
    async (bookId: string): Promise<MutationOutcome<BookItem>> => {
      const target = stateRef.current.books.find((b) => b.id === bookId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };
      if (target.details.currentPage >= target.details.totalPages) {
        return updateBookPatch(bookId, {
          currentPage: target.details.totalPages,
          status: 'completed',
        });
      }

      const outcome = await logReadingSession({
        bookId,
        kind: 'reading',
        source: 'progress_advance',
        toPage: target.details.totalPages,
        note: '',
        syncBookProgress: true,
      });
      return {
        status: outcome.status,
        ...(outcome.data?.book ? { data: outcome.data.book } : {}),
        ...(outcome.operationId ? { operationId: outcome.operationId } : {}),
      };
    },
    [logReadingSession, syncMode, updateBookPatch],
  );

  const deleteBook = useCallback(
    async (bookId: string): Promise<MutationOutcome> => {
      const existing = stateRef.current.books.find((b) => b.id === bookId);
      const removedCols = new Set(existing?.collectionIds ?? []);
      const applyBookDeletion = (prev: MobileState): MobileState => ({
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

      if (syncMode === 'demo') {
        setState(applyBookDeletion);
        return { status: 'local' };
      }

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
          label: `Excluir "${existing?.title ?? 'livro'}"`,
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

      if (isPendingEntityId(bookId) || connectivityRef.current === 'offline') {
        return queueOffline();
      }

      const endSaving = beginSaving('book', bookId);
      try {
        await executeRemoteOperation(payload, idempotencyKey);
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
    [beginSaving, executeRemoteOperation, invalidateDomains, syncMode],
  );

  const searchExternalBooks = useCallback(
    (query: string) => searchMobileGoogleBooks(query, { client, apiOnline }),
    [apiOnline, client],
  );

  const catalogClient = authMode === 'firebase' ? client : null;
  const discoverExternalMedia = useCallback(
    (type: CatalogMediaType, options?: MediaCatalogOptions) =>
      discoverMediaCatalog(catalogClient, type, options),
    [catalogClient],
  );

  const searchExternalMedia = useCallback(
    (type: CatalogMediaType, query: string, options?: MediaCatalogOptions) =>
      searchMediaCatalog(catalogClient, type, query, options),
    [catalogClient],
  );

  const addMediaItem = useCallback(
    async (input: CreateMediaItemInput): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        const localItem = buildLocalMediaItem(`local-media-${Date.now()}`, input, now);
        setState((prev) => ({
          ...prev,
          mediaItems: [localItem, ...prev.mediaItems],
        }));
        return { status: 'local', data: localItem };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para salvar a mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const idempotencyKey = generateIdempotencyKey('media-create');
      const tempId = createPendingEntityId('media');
      const payload: OfflineOperationPayload = {
        type: 'media:create',
        tempId,
        input,
      };

      const queueOffline = () => {
        const localItem = buildLocalMediaItem(tempId, input, now);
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

      if (connectivityRef.current === 'offline') {
        return queueOffline();
      }

      const endSaving = beginSaving('media', tempId);
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        if (!result.media) {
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
    [beginSaving, executeRemoteOperation, invalidateDomains, mediaFilter, syncMode],
  );

  const updateMediaPatch = useCallback(
    async (itemId: string, patch: UpdateMediaItemInput): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        let updatedLocal: MediaItem | undefined;
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.map((m) => {
            if (m.id !== itemId) return m;
            updatedLocal = applyMediaPatchLocally(m, patch, now);
            return updatedLocal;
          }),
        }));
        return { status: 'local', ...(updatedLocal ? { data: updatedLocal } : {}) };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para atualizar esta mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const existing = stateRef.current.mediaItems.find((m) => m.id === itemId);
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
          label: `Atualizar "${existing?.title ?? 'mídia'}"`,
          payload,
          nowIso: now,
        });
        queueRef.current = enq.queue;
        setQueue(enq.queue);
        let updatedLocal: MediaItem | undefined;
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.map((m) => {
            if (m.id !== itemId) return m;
            updatedLocal = applyMediaPatchLocally(m, patch, now);
            return updatedLocal;
          }),
        }));
        return {
          status: 'queued' as const,
          ...(updatedLocal ? { data: updatedLocal } : {}),
          ...(enq.operation ? { operationId: enq.operation.id } : {}),
        };
      };

      if (connectivityRef.current === 'offline' || isPendingEntityId(itemId)) {
        return queueOffline();
      }

      const endSaving = beginSaving('media', itemId);
      try {
        const result = await executeRemoteOperation(payload, idempotencyKey);
        if (!result.media) {
          return { status: 'saved' };
        }
        const savedItem = result.media;
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          mediaItems: matchesMediaFilter(savedItem, mediaFilter)
            ? prev.mediaItems.map((m) => (m.id === itemId ? savedItem : m))
            : prev.mediaItems.filter((m) => m.id !== itemId),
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
    [beginSaving, executeRemoteOperation, invalidateDomains, mediaFilter, syncMode],
  );

  const advanceEpisode = useCallback(
    async (itemId: string): Promise<MutationOutcome<MediaItem>> => {
      const target = stateRef.current.mediaItems.find((m) => m.id === itemId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };

      const totalEp = target.details.totalEpisodes ?? 0;
      const currEp = target.details.currentEpisode ?? 0;
      const nextEp = totalEp > 0 ? Math.min(totalEp, currEp + 1) : currEp + 1;
      const nextStatus: MediaItem['status'] =
        totalEp > 0 && nextEp >= totalEp ? 'completed' : 'in_progress';

      return updateMediaPatch(itemId, { currentEpisode: nextEp, status: nextStatus });
    },
    [syncMode, updateMediaPatch],
  );

  const markMediaCompleted = useCallback(
    async (itemId: string): Promise<MutationOutcome<MediaItem>> => {
      const target = stateRef.current.mediaItems.find((m) => m.id === itemId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };
      const totalEp = target.details.totalEpisodes ?? null;
      return updateMediaPatch(itemId, {
        status: 'completed',
        ...(totalEp !== null ? { currentEpisode: totalEp } : {}),
      });
    },
    [syncMode, updateMediaPatch],
  );

  const deleteMediaItem = useCallback(
    async (itemId: string): Promise<MutationOutcome> => {
      const existing = stateRef.current.mediaItems.find((m) => m.id === itemId);
      const removedCols = new Set(existing?.collectionIds ?? []);
      const applyMediaDeletion = (prev: MobileState): MobileState => ({
        ...prev,
        mediaItems: prev.mediaItems.filter((m) => m.id !== itemId),
        collections:
          removedCols.size === 0
            ? prev.collections
            : prev.collections.map((col) =>
                removedCols.has(col.id)
                  ? { ...col, itemCount: Math.max(0, col.itemCount - 1) }
                  : col,
              ),
      });

      if (syncMode === 'demo') {
        setState(applyMediaDeletion);
        return { status: 'local' };
      }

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
          label: `Remover "${existing?.title ?? 'mídia'}"`,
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

      if (isPendingEntityId(itemId) || connectivityRef.current === 'offline') {
        return queueOffline();
      }

      const endSaving = beginSaving('media', itemId);
      try {
        await executeRemoteOperation(payload, idempotencyKey);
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
    [beginSaving, executeRemoteOperation, invalidateDomains, syncMode],
  );

  const createCollection = useCallback(
    async (input: CreateCollectionInput): Promise<Collection | null> => {
      if (syncMode === 'remote') {
        requireRemoteOnline('criar a estante');
        const idempotencyKey = generateIdempotencyKey('col-create');
        try {
          const res = await client.POST('/v1/collections', {
            params: { header: { 'Idempotency-Key': idempotencyKey } },
            body: input,
          });
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível criar a estante.',
            });
            if (err.kind === 'auth') setAuthState('expired');
            throw err;
          }
          const created = res.data;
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
      }

      const now = new Date().toISOString();
      const created: Collection = {
        id: `mobile-col-${Date.now()}`,
        name: input.name,
        description: input.description ?? '',
        status: 'active',
        allowedTypes: input.allowedTypes ?? [],
        itemCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      setState((prev) => ({
        ...prev,
        collections: [created, ...prev.collections],
      }));
      return created;
    },
    [client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const updateCollection = useCallback(
    async (collectionId: string, patch: UpdateCollectionInput): Promise<Collection | null> => {
      if (syncMode === 'remote') {
        requireRemoteOnline('atualizar a estante');
        const idempotencyKey = generateIdempotencyKey('col-patch');
        try {
          const res = await client.PATCH('/v1/collections/{collectionId}', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
            body: patch,
          });
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível atualizar a estante.',
              isUpdateOrDelete: true,
            });
            if (err.kind === 'auth') setAuthState('expired');
            throw err;
          }
          const updated = res.data;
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
      }

      const now = new Date().toISOString();
      let updated: Collection | null = null;
      setState((prev) => ({
        ...prev,
        collections: prev.collections.map((c) => {
          if (c.id !== collectionId) return c;
          updated = {
            ...c,
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.description !== undefined ? { description: patch.description } : {}),
            ...(patch.status !== undefined ? { status: patch.status } : {}),
            ...(patch.allowedTypes !== undefined ? { allowedTypes: patch.allowedTypes } : {}),
            updatedAt: now,
          };
          return updated;
        }),
      }));
      return updated;
    },
    [client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const deleteCollection = useCallback(
    async (collectionId: string): Promise<void> => {
      const stripCollection = (prev: MobileState): MobileState => ({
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

      if (syncMode === 'remote') {
        requireRemoteOnline('excluir a estante');
        const idempotencyKey = generateIdempotencyKey('col-del');
        try {
          const res = await client.DELETE('/v1/collections/{collectionId}', {
            params: {
              path: { collectionId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
          });
          if (res.error || !res.response.ok) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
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
          return;
        } catch (err) {
          const classified = classifyThrownError(err, 'Não foi possível excluir a estante.');
          if (classified.kind === 'auth') setAuthState('expired');
          if (classified.kind === 'network') setConnectivity('offline');
          throw classified;
        }
      }

      setState(stripCollection);
      setBooksFilterState((prev) =>
        prev.collectionId === collectionId ? { ...prev, collectionId: '' } : prev,
      );
      setMediaFilterState((prev) =>
        prev.collectionId === collectionId ? { ...prev, collectionId: '' } : prev,
      );
    },
    [client, invalidateDomains, requireRemoteOnline, syncMode],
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
      if (syncMode === 'remote') {
        const res = await client.GET('/v1/collections/{collectionId}/items', {
          params: {
            path: { collectionId },
            query: {
              limit,
              ...(params?.type ? { type: params.type } : {}),
              ...(params?.status ? { status: params.status } : {}),
              ...(params?.cursor ? { cursor: params.cursor } : {}),
            },
          },
        });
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
        return {
          collection: res.data.collection,
          items: res.data.items,
          nextCursor: res.data.nextCursor ?? null,
        };
      }

      const col = stateRef.current.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error('Estante não encontrada.');
      const memberBooks: CollectionMemberItem[] = stateRef.current.books
        .filter((b) => b.collectionIds.includes(collectionId))
        .map((b) => ({
          id: b.id,
          type: 'book',
          title: b.title,
          subtitle: b.details.author || null,
          coverUrl: b.coverUrl ?? null,
          status: b.status,
          rating: b.rating ?? null,
          tags: b.tags,
          collectionIds: b.collectionIds,
          notes: b.notes,
          bookDetails: b.details,
          mediaDetails: null,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        }));
      const memberMedia: CollectionMemberItem[] = stateRef.current.mediaItems
        .filter((m) => m.collectionIds.includes(collectionId))
        .map((m) => ({
          id: m.id,
          type: m.type,
          title: m.title,
          subtitle: m.details.creator ?? m.details.album ?? null,
          coverUrl: m.coverUrl ?? null,
          status: m.status,
          rating: m.rating ?? null,
          tags: m.tags,
          collectionIds: m.collectionIds,
          notes: m.notes,
          bookDetails: null,
          mediaDetails: m.details,
          createdAt: m.createdAt,
          updatedAt: m.updatedAt,
        }));
      const filtered = sortLibraryItemsDesc([...memberBooks, ...memberMedia]).filter((item) => {
        if (params?.type && item.type !== params.type) return false;
        if (params?.status && item.status !== params.status) return false;
        return true;
      });
      const paged = paginateLocalSlice(filtered, limit, params?.cursor ?? null);
      return {
        collection: col,
        items: paged.items,
        nextCursor: paged.nextCursor,
      };
    },
    [client, syncMode],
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
      if (syncMode === 'remote') {
        requireRemoteOnline('adicionar item à estante');
        const idempotencyKey = generateIdempotencyKey('col-add-item');
        try {
          const res = await client.PUT('/v1/collections/{collectionId}/items/{itemId}', {
            params: {
              path: { collectionId, itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
          });
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível adicionar o item à estante.',
              isUpdateOrDelete: true,
            });
            if (err.kind === 'auth') setAuthState('expired');
            throw err;
          }
          setAuthState('authenticated');
          applyMembershipChange(res.data.collection, res.data.itemId, res.data.collectionIds);
          void invalidateDomains('collection:membership');
          return {
            collection: res.data.collection,
            collectionIds: res.data.collectionIds,
          };
        } catch (err) {
          const classified = classifyThrownError(
            err,
            'Não foi possível adicionar o item à estante.',
          );
          if (classified.kind === 'auth') setAuthState('expired');
          if (classified.kind === 'network') setConnectivity('offline');
          throw classified;
        }
      }

      const col = stateRef.current.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error('Estante não encontrada.');
      if (col.status === 'archived') {
        throw new Error('Estantes arquivadas não aceitam novos itens até serem restauradas.');
      }
      const targetBook = stateRef.current.books.find((b) => b.id === itemId);
      const targetMedia = stateRef.current.mediaItems.find((m) => m.id === itemId);
      const itemType: MediaType | null = targetBook ? 'book' : (targetMedia?.type ?? null);
      if (!itemType) throw new Error('Item não encontrado na biblioteca.');
      if (col.allowedTypes.length > 0 && !col.allowedTypes.includes(itemType)) {
        throw new Error('Este tipo de mídia não é permitido nesta estante.');
      }
      const currentIds = targetBook?.collectionIds ?? targetMedia?.collectionIds ?? [];
      if (currentIds.includes(collectionId)) {
        return { collection: col, collectionIds: currentIds };
      }
      const nextIds = [...currentIds, collectionId];
      const updatedCol: Collection = {
        ...col,
        itemCount: col.itemCount + 1,
        updatedAt: new Date().toISOString(),
      };
      applyMembershipChange(updatedCol, itemId, nextIds);
      return { collection: updatedCol, collectionIds: nextIds };
    },
    [applyMembershipChange, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const removeItemFromCollection = useCallback(
    async (
      collectionId: string,
      itemId: string,
    ): Promise<{ collection: Collection; collectionIds: string[] } | null> => {
      if (syncMode === 'remote') {
        requireRemoteOnline('remover item da estante');
        const idempotencyKey = generateIdempotencyKey('col-rem-item');
        try {
          const res = await client.DELETE('/v1/collections/{collectionId}/items/{itemId}', {
            params: {
              path: { collectionId, itemId },
              header: { 'Idempotency-Key': idempotencyKey },
            },
          });
          if (res.error || !res.response.ok || !res.data) {
            const err = classifyHttpError({
              status: res.response.status,
              error: res.error,
              responseHeaders: res.response.headers,
              fallbackMessage: 'Não foi possível remover o item da estante.',
              isUpdateOrDelete: true,
            });
            if (err.kind === 'auth') setAuthState('expired');
            throw err;
          }
          setAuthState('authenticated');
          applyMembershipChange(res.data.collection, res.data.itemId, res.data.collectionIds);
          void invalidateDomains('collection:membership');
          return {
            collection: res.data.collection,
            collectionIds: res.data.collectionIds,
          };
        } catch (err) {
          const classified = classifyThrownError(
            err,
            'Não foi possível remover o item da estante.',
          );
          if (classified.kind === 'auth') setAuthState('expired');
          if (classified.kind === 'network') setConnectivity('offline');
          throw classified;
        }
      }

      const col = stateRef.current.collections.find((c) => c.id === collectionId);
      if (!col) throw new Error('Estante não encontrada.');
      const targetBook = stateRef.current.books.find((b) => b.id === itemId);
      const targetMedia = stateRef.current.mediaItems.find((m) => m.id === itemId);
      const currentIds = targetBook?.collectionIds ?? targetMedia?.collectionIds;
      if (!currentIds) throw new Error('Item não encontrado na biblioteca.');
      if (!currentIds.includes(collectionId)) {
        return { collection: col, collectionIds: currentIds };
      }
      const nextIds = currentIds.filter((id) => id !== collectionId);
      const updatedCol: Collection = {
        ...col,
        itemCount: Math.max(0, col.itemCount - 1),
        updatedAt: new Date().toISOString(),
      };
      applyMembershipChange(updatedCol, itemId, nextIds);
      return { collection: updatedCol, collectionIds: nextIds };
    },
    [applyMembershipChange, client, invalidateDomains, requireRemoteOnline, syncMode],
  );

  const localBooksPage = useMemo(() => {
    if (syncMode === 'remote' && connectivity === 'online') return null;
    const filtered = state.books.filter((book) => matchesBookFilter(book, booksFilter));
    return paginateAccumulatedLocal(filtered, localBooksPages);
  }, [booksFilter, connectivity, localBooksPages, state.books, syncMode]);

  const localMediaPage = useMemo(() => {
    if (syncMode === 'remote' && connectivity === 'online') return null;
    const filtered = state.mediaItems.filter((item) => matchesMediaFilter(item, mediaFilter));
    return paginateAccumulatedLocal(filtered, localMediaPages);
  }, [connectivity, localMediaPages, mediaFilter, state.mediaItems, syncMode]);

  const localReadingPage = useMemo(() => {
    if (syncMode === 'remote' && connectivity === 'online') return null;
    const filtered = sortReadingSessionsDesc(
      state.readingSessions.filter((s) => matchesMobileReadingFilter(s, readingFilter)),
    );
    const totalShown = localReadingPages * DEFAULT_LIBRARY_PAGE_SIZE;
    return {
      items: filtered.slice(0, totalShown),
      hasMore: filtered.length > totalShown,
    };
  }, [connectivity, localReadingPages, readingFilter, state.readingSessions, syncMode]);

  const effectiveReadingSummary = useMemo<ReadingSummary | null>(() => {
    if (syncMode === 'remote' && connectivity === 'online' && readingSummaryRemote) {
      return readingSummaryRemote;
    }
    return buildReadingSummaryFromSessions({
      sessions: state.readingSessions,
      goal: state.readingGoal,
      today: new Date().toISOString().slice(0, 10),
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
    syncMode,
  ]);

  const hasPendingBookQueue = useMemo(() => queue.some((op) => op.entityKind === 'book'), [queue]);
  const hasPendingMediaQueue = useMemo(
    () => queue.some((op) => op.entityKind === 'media'),
    [queue],
  );

  const effectiveBooksSummary = useMemo<BooksSummary | null>(() => {
    if (syncMode === 'remote' && state.dashboardSummary?.books && !hasPendingBookQueue) {
      return state.dashboardSummary.books;
    }
    if (
      syncMode === 'remote' &&
      connectivity === 'checking' &&
      !state.dashboardSummary &&
      state.books.length === 0
    ) {
      return null;
    }
    return calculateBooksSummaryFromItems(state.books);
  }, [connectivity, hasPendingBookQueue, state.books, state.dashboardSummary, syncMode]);

  const effectiveMediaSummary = useMemo<MediaSummary | null>(() => {
    if (syncMode === 'remote' && state.dashboardSummary?.media && !hasPendingMediaQueue) {
      return state.dashboardSummary.media;
    }
    if (
      syncMode === 'remote' &&
      connectivity === 'checking' &&
      !state.dashboardSummary &&
      state.mediaItems.length === 0
    ) {
      return null;
    }
    return calculateMediaSummaryFromItems(state.mediaItems);
  }, [connectivity, hasPendingMediaQueue, state.dashboardSummary, state.mediaItems, syncMode]);

  const effectiveBibleSummary = useMemo<BibleSummary | null>(() => {
    if (syncMode === 'remote' && state.dashboardSummary?.bible) {
      return state.dashboardSummary.bible;
    }
    if (syncMode === 'demo' || activePlan) {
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
      const today = state.activity?.today ?? new Date().toISOString().slice(0, 10);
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
  }, [activePlan, state.activity, state.dashboardSummary, syncMode]);

  const effectiveRecentBooks = useMemo<BookItem[]>(() => {
    if (syncMode === 'remote') {
      if (state.recentBooks.length > 0 || !hasPendingBookQueue) {
        return state.recentBooks
          .filter((book) => book.status === 'in_progress')
          .slice(0, DASHBOARD_RECENT_BOOKS_LIMIT);
      }
    }
    return state.books
      .filter((book) => book.status === 'in_progress')
      .slice(0, DASHBOARD_RECENT_BOOKS_LIMIT);
  }, [hasPendingBookQueue, state.books, state.recentBooks, syncMode]);

  const effectiveDashboardSummary = useMemo<DashboardSummary | null>(() => {
    if (syncMode === 'remote') {
      return state.dashboardSummary;
    }
    if (!effectiveBooksSummary || !effectiveMediaSummary || !effectiveBibleSummary) {
      return null;
    }
    return {
      books: effectiveBooksSummary,
      media: effectiveMediaSummary,
      bible: effectiveBibleSummary,
      updatedAt: new Date().toISOString(),
    };
  }, [
    effectiveBibleSummary,
    effectiveBooksSummary,
    effectiveMediaSummary,
    state.dashboardSummary,
    syncMode,
  ]);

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

  const visibleBooks = localBooksPage ? localBooksPage.items : state.books;
  const effectiveBooksHasMore = localBooksPage ? localBooksPage.hasMore : booksHasMore;
  const visibleMedia = localMediaPage ? localMediaPage.items : state.mediaItems;
  const effectiveMediaHasMore = localMediaPage ? localMediaPage.hasMore : mediaHasMore;
  const visibleReadingSessions = localReadingPage ? localReadingPage.items : state.readingSessions;
  const effectiveReadingHasMore = localReadingPage ? localReadingPage.hasMore : readingHasMore;

  const value = useMemo<BookselfContextValue>(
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
      ensureDashboardLoaded,
      ensureBooksLoaded,
      ensureMediaLoaded,
      ensureCollectionsLoaded,
      ensureReadingLoaded,
      ensurePlansLoaded,
      ensureActivityLoaded,
      retryDashboard,
      retryRecentBooks,
      retryPlans,
      getItemSyncState,
      authMode,
      authUid,
      authEmail,
      isDemoMode,
      plans: state.plans,
      activePlan,
      activePlanId: activePlan?.id ?? null,
      activity: state.activity?.planId === activePlan?.id ? state.activity : null,
      dashboardSummary: effectiveDashboardSummary,
      books: visibleBooks,
      recentBooks: effectiveRecentBooks,
      booksSummary: effectiveBooksSummary,
      mediaSummary: effectiveMediaSummary,
      bibleSummary: effectiveBibleSummary,
      booksFilter,
      booksHasMore: effectiveBooksHasMore,
      booksLoading,
      booksLoadingMore,
      booksError,
      setBooksFilter,
      loadMoreBooks,
      retryBooks,
      mediaItems: visibleMedia,
      mediaFilter,
      mediaHasMore: effectiveMediaHasMore,
      mediaLoading,
      mediaLoadingMore,
      mediaError,
      setMediaFilter,
      loadMoreMedia,
      retryMedia,
      collections: state.collections,
      collectionsHasMore: syncMode === 'demo' ? false : collectionsHasMore,
      collectionsLoading,
      collectionsLoadingMore,
      collectionsError,
      loadMoreCollections,
      retryCollections,
      createCollection,
      updateCollection,
      deleteCollection,
      fetchCollectionItems,
      addItemToCollection,
      removeItemFromCollection,
      setActivePlan,
      createPlan,
      updatePlanSchedule,
      archivePlan,
      unarchivePlan,
      deletePlan,
      toggleChapters,
      toggleChaptersBatch,
      toggleWholeBook,
      addBook,
      advancePages,
      markCompleted,
      deleteBook,
      searchExternalBooks,
      discoverExternalMedia,
      searchExternalMedia,
      addMediaItem,
      advanceEpisode,
      updateMediaPatch,
      markMediaCompleted,
      deleteMediaItem,
      readingSessions: visibleReadingSessions,
      readingFilter,
      readingSessionsHasMore: effectiveReadingHasMore,
      readingSessionsLoading,
      readingSessionsLoadingMore,
      readingSessionsError,
      readingSummary: effectiveReadingSummary,
      readingSummaryLoading,
      readingSummaryError,
      readingGoal: state.readingGoal,
      setReadingFilter,
      loadMoreReadingSessions,
      retryReading,
      logReadingSession,
      deleteReadingSession,
      saveReadingGoal,
    }),
    [
      activePlan,
      addBook,
      addItemToCollection,
      addMediaItem,
      advanceEpisode,
      updateMediaPatch,
      advancePages,
      apiOnline,
      archivePlan,
      authEmail,
      authMode,
      authState,
      authUid,
      booksError,
      booksFilter,
      booksLoading,
      booksLoadingMore,
      collectionsError,
      collectionsHasMore,
      collectionsLoading,
      collectionsLoadingMore,
      connectivity,
      createCollection,
      createPlan,
      deleteBook,
      deleteCollection,
      deleteMediaItem,
      deletePlan,
      deleteReadingSession,
      discardOperation,
      discoverExternalMedia,
      effectiveBibleSummary,
      effectiveBooksHasMore,
      effectiveBooksSummary,
      effectiveDashboardSummary,
      effectiveMediaHasMore,
      effectiveMediaSummary,
      effectiveReadingHasMore,
      effectiveReadingSummary,
      effectiveRecentBooks,
      ensureActivityLoaded,
      ensureBooksLoaded,
      ensureCollectionsLoaded,
      ensureDashboardLoaded,
      ensureMediaLoaded,
      ensurePlansLoaded,
      ensureReadingLoaded,
      fetchCollectionItems,
      getItemSyncState,
      isDemoMode,
      loadMoreBooks,
      loadMoreCollections,
      loadMoreMedia,
      loadMoreReadingSessions,
      logReadingSession,
      markCompleted,
      markMediaCompleted,
      mediaError,
      mediaFilter,
      mediaLoading,
      mediaLoadingMore,
      queries,
      queue,
      readingFilter,
      readingSessionsError,
      readingSessionsLoading,
      readingSessionsLoadingMore,
      readingSummaryError,
      readingSummaryLoading,
      removeItemFromCollection,
      retryBooks,
      retryCollections,
      retryDashboard,
      retryMedia,
      retryOperation,
      retryPlans,
      retryReading,
      retryRecentBooks,
      saveReadingGoal,
      searchExternalBooks,
      searchExternalMedia,
      setActivePlan,
      setBooksFilter,
      setMediaFilter,
      setReadingFilter,
      state.activity,
      state.collections,
      state.plans,
      state.readingGoal,
      syncMode,
      syncNow,
      syncSummary,
      syncingQueue,
      toggleChapters,
      toggleChaptersBatch,
      toggleWholeBook,
      unarchivePlan,
      updateCollection,
      updatePlanSchedule,
      visibleBooks,
      visibleMedia,
      visibleReadingSessions,
    ],
  );

  return <BookselfContext.Provider value={value}>{children}</BookselfContext.Provider>;
}

export function useBookselfMobile(): BookselfContextValue {
  const ctx = useContext(BookselfContext);
  if (!ctx) {
    throw new Error('useBookselfMobile must be used inside BookselfProvider');
  }
  return ctx;
}
