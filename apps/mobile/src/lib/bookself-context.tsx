import type { components } from '@bookself/api-client';
import {
  BIBLE_BOOKS,
  type CatalogMediaType,
  classifyHttpError,
  classifyThrownError,
  type ConnectivityState,
  type CreateBiblePlanInput,
  type CreateBookInput,
  createInitialQueriesState,
  createInitialQueryState,
  type CreateMediaItemInput,
  createPendingEntityId,
  DEFAULT_LIBRARY_PAGE_SIZE,
  deriveOverallSyncStatus,
  enqueueOfflineOperation,
  flushOfflineQueue,
  generateIdempotencyKey,
  getItemSyncState as computeItemSyncState,
  type GoogleBookSuggestion,
  isPendingEntityId,
  type ItemSyncState,
  localBibleActivity,
  matchesSearchTokens,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeUniqueById,
  type MutationOutcome,
  type OfflineOperationPayload,
  type OfflineQueueOperation,
  type OverallSyncSummary,
  paginateLocalSlice,
  prepareOperationForRetry,
  type QueriesState,
  type QueryDomain,
  removeQueueOperation,
  resolveActiveBiblePlanId,
  selectFallbackActiveBiblePlan,
  type SessionAuthState,
  shouldQueueOfflineError,
  type SyncEntityKind,
  type SyncMode,
  SyncMutationError,
  tokenizeSearchQuery,
  TOTAL_BIBLE_CHAPTERS,
  type UpdateBookInput,
  type UpdateMediaItemInput,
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
import { discoverMobileExternalMedia, searchMobileExternalMedia } from './media-search';
import { getMobileStorageKeys } from './storage';

type BibleActivity = components['schemas']['BibleActivityResponse'];

export type BiblePlan = components['schemas']['BiblePlan'];
export type BookItem = components['schemas']['BookItem'];
export type MediaItem = components['schemas']['MediaItem'];
export type BooksSummary = components['schemas']['DashboardBooksSummary'];

export interface MobileBooksFilter {
  status: 'all' | MediaStatus;
  query: string;
  tag: string;
}

export interface MobileMediaFilter {
  type: 'all' | CatalogMediaType;
  status: 'all' | MediaStatus;
  query: string;
}

const DEFAULT_BOOKS_FILTER: MobileBooksFilter = {
  status: 'all',
  query: '',
  tag: '',
};

const DEFAULT_MEDIA_FILTER: MobileMediaFilter = {
  type: 'all',
  status: 'all',
  query: '',
};

function matchesBookFilter(book: BookItem, filter: MobileBooksFilter): boolean {
  if (filter.status !== 'all' && book.status !== filter.status) {
    return false;
  }
  const tag = filter.tag.trim();
  if (tag && !book.tags.includes(tag)) {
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
}

const EMPTY_MOBILE_STATE: MobileState = {
  plans: [],
  activePlanId: null,
  activity: null,
  books: [],
  mediaItems: [],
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
        collectionIds: [],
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
  books: BookItem[];
  booksSummary: BooksSummary | null;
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
  setActivePlan: (planId: string) => Promise<void>;
  createPlan: (input: CreateBiblePlanInput) => Promise<BiblePlan | null>;
  archivePlan: (planId: string) => Promise<void>;
  unarchivePlan: (planId: string) => Promise<void>;
  deletePlan: (planId: string) => Promise<void>;
  toggleChapters: (
    bookCode: string,
    chapters: number[],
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
  discoverExternalMedia: (type: CatalogMediaType) => Promise<MediaSearchSuggestion[]>;
  searchExternalMedia: (type: CatalogMediaType, query: string) => Promise<MediaSearchSuggestion[]>;
  addMediaItem: (input: CreateMediaItemInput) => Promise<MutationOutcome<MediaItem>>;
  advanceEpisode: (itemId: string) => Promise<MutationOutcome<MediaItem>>;
  markMediaCompleted: (itemId: string) => Promise<MutationOutcome<MediaItem>>;
  deleteMediaItem: (itemId: string) => Promise<MutationOutcome>;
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
          books: createInitialQueryState({ status: 'ready', fromCache: true }),
          media: createInitialQueryState({ status: 'ready', fromCache: true }),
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

  stateRef.current = state;
  queueRef.current = queue;
  connectivityRef.current = connectivity;
  authStateRef.current = authState;
  syncingQueueRef.current = syncingQueue;

  const [booksSummary, setBooksSummary] = useState<BooksSummary | null>(null);
  const [booksFilter, setBooksFilterState] = useState<MobileBooksFilter>(DEFAULT_BOOKS_FILTER);
  const [booksNextCursor, setBooksNextCursor] = useState<string | null>(null);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [booksLoading, setBooksLoading] = useState(false);
  const [booksLoadingMore, setBooksLoadingMore] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [booksReloadNonce, setBooksReloadNonce] = useState(0);
  const [localBooksPages, setLocalBooksPages] = useState(1);
  const booksInitialSyncedRef = useRef(false);
  const booksSeqRef = useRef(0);

  const [mediaFilter, setMediaFilterState] = useState<MobileMediaFilter>(DEFAULT_MEDIA_FILTER);
  const [mediaNextCursor, setMediaNextCursor] = useState<string | null>(null);
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoadingMore, setMediaLoadingMore] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaReloadNonce, setMediaReloadNonce] = useState(0);
  const [localMediaPages, setLocalMediaPages] = useState(1);
  const mediaInitialSyncedRef = useRef(false);
  const mediaSeqRef = useRef(0);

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
    setBooksSummary(null);
    setBooksNextCursor(null);
    setBooksHasMore(false);
    setBooksError(null);
    setMediaNextCursor(null);
    setMediaHasMore(false);
    setMediaError(null);

    async function hydrateSession() {
      const fallback = authMode === 'demo' ? createInitialMobileState() : EMPTY_MOBILE_STATE;
      const [libResult, persistedQueue] = await Promise.all([
        mobilePersistence.readLibrary<BiblePlan, BibleActivity, BookItem, MediaItem>(
          libraryKey,
          fallback,
          (plan) => ({ ...plan, translation: plan.translation ?? 'ARC' }),
        ),
        authMode === 'demo' ? Promise.resolve([]) : mobilePersistence.readQueue(queueKey),
      ]);
      if (!active || seq !== sessionSeqRef.current) return;

      stateRef.current = libResult.snapshot;
      queueRef.current = persistedQueue;
      setState(libResult.snapshot);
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
      }
    },
    [client],
  );

  const refreshBooksSummary = useCallback(async () => {
    if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
    try {
      const res = await client.GET('/v1/dashboard/summary');
      if (res.error || !res.response.ok) {
        const err = classifyHttpError({
          status: res.response.status,
          error: res.error,
          responseHeaders: res.response.headers,
          fallbackMessage: 'Não foi possível atualizar o resumo.',
        });
        if (err.kind === 'auth') setAuthState('expired');
        setQueryState('summary', { status: 'error', error: err.message, errorKind: err.kind });
        return;
      }
      if (res.data?.books) {
        setBooksSummary(res.data.books);
      }
      setQueryState('summary', {
        status: 'ready',
        error: null,
        errorKind: null,
        fromCache: false,
        lastSyncedAt: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyThrownError(err, 'Não foi possível atualizar o resumo.');
      if (classified.kind === 'auth') setAuthState('expired');
      setQueryState('summary', {
        status: 'error',
        error: classified.message,
        errorKind: classified.kind,
      });
    }
  }, [client, setQueryState]);

  const flushQueueInternal = useCallback(
    async (sessionSeq: number): Promise<{ authExpired: boolean; offline: boolean }> => {
      if (syncingQueueRef.current || queueRef.current.length === 0) {
        return { authExpired: false, offline: false };
      }

      setSyncingQueue(true);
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
            }
            if (exec.plan) {
              const serverPlan = exec.plan;
              setState((prev) => ({
                ...prev,
                plans: prev.plans.map((p) => (p.id === serverPlan.id ? serverPlan : p)),
              }));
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

        if (result.authExpired) {
          setAuthState('expired');
        } else if (result.offline) {
          setConnectivity('offline');
        } else if (result.syncedCount > 0) {
          setAuthState('authenticated');
        }

        return { authExpired: result.authExpired, offline: result.offline };
      } finally {
        setSyncingQueue(false);
      }
    },
    [executeRemoteOperation],
  );

  const syncFromApi = useCallback(async () => {
    if (!hydrated || authMode !== 'firebase') return;
    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const seq = sessionSeqRef.current;
    const run = (async () => {
      setConnectivity('checking');
      try {
        const healthRes = await client.GET('/health');
        if (seq !== sessionSeqRef.current) return;

        const isOnline = healthRes.response.ok && healthRes.data?.status === 'ok';
        if (!isOnline) {
          setConnectivity('offline');
          return;
        }
        setConnectivity('online');

        if (queueRef.current.length > 0) {
          const flushRes = await flushQueueInternal(seq);
          if (seq !== sessionSeqRef.current) return;
          if (flushRes.offline) {
            setConnectivity('offline');
            return;
          }
          if (flushRes.authExpired) {
            return;
          }
        }

        setAuthState('checking');
        setQueryState('plans', { status: 'loading', error: null, errorKind: null });
        setQueryState('summary', { status: 'loading', error: null, errorKind: null });
        setQueryState('books', { status: 'loading', error: null, errorKind: null });
        setQueryState('media', { status: 'loading', error: null, errorKind: null });

        const [plansRes, summaryRes, booksRes, mediaRes] = await Promise.all([
          client.GET('/v1/bible/plans'),
          client.GET('/v1/dashboard/summary'),
          client.GET('/v1/books', { params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } } }),
          client.GET('/v1/media', { params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } } }),
        ]);

        if (seq !== sessionSeqRef.current) return;
        const now = new Date().toISOString();
        let sawAuthError = false;
        let sawSuccess = false;

        const plansErr =
          plansRes.error || !plansRes.response.ok
            ? classifyHttpError({
                status: plansRes.response.status,
                error: plansRes.error,
                responseHeaders: plansRes.response.headers,
                fallbackMessage: 'Não foi possível carregar os planos bíblicos.',
              })
            : null;
        if (plansErr) {
          if (plansErr.kind === 'auth') sawAuthError = true;
          setQueryState('plans', {
            status: 'error',
            error: plansErr.message,
            errorKind: plansErr.kind,
            fromCache: stateRef.current.plans.length > 0,
          });
        } else {
          sawSuccess = true;
          setQueryState('plans', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: now,
          });
        }

        const summaryErr =
          summaryRes.error || !summaryRes.response.ok
            ? classifyHttpError({
                status: summaryRes.response.status,
                error: summaryRes.error,
                responseHeaders: summaryRes.response.headers,
                fallbackMessage: 'Não foi possível carregar o resumo.',
              })
            : null;
        if (summaryErr) {
          if (summaryErr.kind === 'auth') sawAuthError = true;
          setQueryState('summary', {
            status: 'error',
            error: summaryErr.message,
            errorKind: summaryErr.kind,
            fromCache: stateRef.current.books.length > 0,
          });
        } else {
          sawSuccess = true;
          if (summaryRes.data?.books) {
            setBooksSummary(summaryRes.data.books);
          }
          setQueryState('summary', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: now,
          });
        }

        const booksErr =
          booksRes.error || !booksRes.response.ok
            ? classifyHttpError({
                status: booksRes.response.status,
                error: booksRes.error,
                responseHeaders: booksRes.response.headers,
                fallbackMessage: 'Não foi possível carregar os livros.',
              })
            : null;
        if (booksErr) {
          if (booksErr.kind === 'auth') sawAuthError = true;
          setBooksError(booksErr.message);
          setQueryState('books', {
            status: 'error',
            error: booksErr.message,
            errorKind: booksErr.kind,
            fromCache: stateRef.current.books.length > 0,
          });
        } else if (booksRes.data) {
          sawSuccess = true;
          booksInitialSyncedRef.current = true;
          setBooksNextCursor(booksRes.data.nextCursor ?? null);
          setBooksHasMore(Boolean(booksRes.data.nextCursor));
          setBooksError(null);
          setQueryState('books', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: now,
          });
        }

        const mediaErr =
          mediaRes.error || !mediaRes.response.ok
            ? classifyHttpError({
                status: mediaRes.response.status,
                error: mediaRes.error,
                responseHeaders: mediaRes.response.headers,
                fallbackMessage: 'Não foi possível carregar as mídias.',
              })
            : null;
        if (mediaErr) {
          if (mediaErr.kind === 'auth') sawAuthError = true;
          setMediaError(mediaErr.message);
          setQueryState('media', {
            status: 'error',
            error: mediaErr.message,
            errorKind: mediaErr.kind,
            fromCache: stateRef.current.mediaItems.length > 0,
          });
        } else if (mediaRes.data) {
          sawSuccess = true;
          mediaInitialSyncedRef.current = true;
          setMediaNextCursor(mediaRes.data.nextCursor ?? null);
          setMediaHasMore(Boolean(mediaRes.data.nextCursor));
          setMediaError(null);
          setQueryState('media', {
            status: 'ready',
            error: null,
            errorKind: null,
            fromCache: false,
            lastSyncedAt: now,
          });
        }

        const loadedPlans = !plansErr ? plansRes.data?.items : undefined;
        const resolvedActivePlanId = loadedPlans
          ? resolveActiveBiblePlanId(loadedPlans, plansRes.data?.activePlanId)
          : null;

        let loadedActivity: BibleActivity | undefined;
        if (resolvedActivePlanId) {
          setQueryState('activity', { status: 'loading', error: null, errorKind: null });
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: resolvedActivePlanId } },
          });
          if (seq !== sessionSeqRef.current) return;
          if (actRes.error || !actRes.response.ok) {
            const actErr = classifyHttpError({
              status: actRes.response.status,
              error: actRes.error,
              responseHeaders: actRes.response.headers,
              fallbackMessage: 'Não foi possível carregar a atividade bíblica.',
            });
            if (actErr.kind === 'auth') sawAuthError = true;
            setQueryState('activity', {
              status: 'error',
              error: actErr.message,
              errorKind: actErr.kind,
              fromCache: Boolean(stateRef.current.activity),
            });
          } else {
            loadedActivity = actRes.data;
            setQueryState('activity', {
              status: 'ready',
              error: null,
              errorKind: null,
              fromCache: false,
              lastSyncedAt: now,
            });
          }
        }

        if (sawAuthError) {
          setAuthState('expired');
        } else if (sawSuccess) {
          setAuthState('authenticated');
        }

        const activeQueue = queueRef.current;
        const pendingBiblePlanIds = new Set(
          activeQueue.filter((op) => op.entityKind === 'bible_plan').map((op) => op.entityId),
        );

        setState((prev) => ({
          plans: loadedPlans
            ? loadedPlans.map((serverPlan) =>
                pendingBiblePlanIds.has(serverPlan.id)
                  ? (prev.plans.find((p) => p.id === serverPlan.id) ?? serverPlan)
                  : serverPlan,
              )
            : prev.plans,
          activePlanId: loadedPlans ? resolvedActivePlanId : prev.activePlanId,
          activity: loadedPlans
            ? (loadedActivity ??
              (resolvedActivePlanId === prev.activePlanId ? prev.activity : null))
            : prev.activity,
          books:
            !booksErr && booksRes.data
              ? mergeServerItemsWithPending(booksRes.data.items, prev.books, 'book', activeQueue)
              : prev.books,
          mediaItems:
            !mediaErr && mediaRes.data
              ? mergeServerItemsWithPending(
                  mediaRes.data.items,
                  prev.mediaItems,
                  'media',
                  activeQueue,
                )
              : prev.mediaItems,
        }));
      } catch (err) {
        if (seq !== sessionSeqRef.current) return;
        const classified = classifyThrownError(err, 'Falha de conexão com a API.');
        if (classified.kind === 'auth') {
          setConnectivity('online');
          setAuthState('expired');
        } else {
          setConnectivity('offline');
        }
      } finally {
        syncInFlightRef.current = null;
      }
    })();

    syncInFlightRef.current = run;
    return run;
  }, [authMode, client, flushQueueInternal, hydrated, setQueryState]);

  useEffect(() => {
    void syncFromApi();
  }, [syncFromApi]);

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

  const retryPlans = useCallback(async () => {
    await syncFromApi();
  }, [syncFromApi]);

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

      await syncFromApi();
    },
    [syncFromApi],
  );

  const fetchBooksPage = useCallback(
    async (filter: MobileBooksFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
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
              ...(cursor ? { cursor } : {}),
            },
          },
        });
        if (seq !== booksSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar os livros.',
          });
          if (classified.kind === 'auth') setAuthState('expired');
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
        setState((prev) => ({
          ...prev,
          books: append
            ? mergeUniqueById(prev.books, nextItems)
            : mergeServerItemsWithPending(nextItems, prev.books, 'book', queueRef.current),
        }));
        setBooksNextCursor(nextCur);
        setBooksHasMore(Boolean(nextCur));
        setAuthState('authenticated');
        setQueryState('books', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (seq !== booksSeqRef.current) return;
        const classified = classifyThrownError(err, 'Não foi possível carregar os livros.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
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
    [client, setQueryState],
  );

  const fetchMediaPage = useCallback(
    async (filter: MobileMediaFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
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
              ...(cursor ? { cursor } : {}),
            },
          },
        });
        if (seq !== mediaSeqRef.current) return;
        if (res.error || !res.response.ok || !res.data) {
          const classified = classifyHttpError({
            status: res.response.status,
            error: res.error,
            responseHeaders: res.response.headers,
            fallbackMessage: 'Não foi possível carregar as mídias.',
          });
          if (classified.kind === 'auth') setAuthState('expired');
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
        setState((prev) => ({
          ...prev,
          mediaItems: append
            ? mergeUniqueById(prev.mediaItems, nextItems)
            : mergeServerItemsWithPending(nextItems, prev.mediaItems, 'media', queueRef.current),
        }));
        setMediaNextCursor(nextCur);
        setMediaHasMore(Boolean(nextCur));
        setAuthState('authenticated');
        setQueryState('media', {
          status: 'ready',
          error: null,
          errorKind: null,
          fromCache: false,
          lastSyncedAt: new Date().toISOString(),
        });
      } catch (err) {
        if (seq !== mediaSeqRef.current) return;
        const classified = classifyThrownError(err, 'Não foi possível carregar as mídias.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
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
    [client, setQueryState],
  );

  useEffect(() => {
    if (connectivity !== 'online') return;
    const isDefault =
      booksFilter.status === 'all' && booksFilter.query === '' && booksFilter.tag === '';
    if (booksInitialSyncedRef.current && isDefault && booksReloadNonce === 0) {
      booksInitialSyncedRef.current = false;
      return;
    }
    booksInitialSyncedRef.current = false;
    void fetchBooksPage(booksFilter, null, false);
  }, [booksFilter, booksReloadNonce, connectivity, fetchBooksPage]);

  useEffect(() => {
    if (connectivity !== 'online') return;
    const isDefault =
      mediaFilter.type === 'all' && mediaFilter.status === 'all' && mediaFilter.query === '';
    if (mediaInitialSyncedRef.current && isDefault && mediaReloadNonce === 0) {
      mediaInitialSyncedRef.current = false;
      return;
    }
    mediaInitialSyncedRef.current = false;
    void fetchMediaPage(mediaFilter, null, false);
  }, [connectivity, fetchMediaPage, mediaFilter, mediaReloadNonce]);

  const setBooksFilter = useCallback((next: Partial<MobileBooksFilter>) => {
    setBooksFilterState((prev) => {
      const merged: MobileBooksFilter = {
        status: next.status ?? prev.status,
        query: next.query ?? prev.query,
        tag: next.tag ?? prev.tag,
      };
      if (merged.status === prev.status && merged.query === prev.query && merged.tag === prev.tag) {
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
      };
      if (
        merged.type === prev.type &&
        merged.status === prev.status &&
        merged.query === prev.query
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
    if (connectivity === 'online') {
      if (!booksNextCursor || booksLoading || booksLoadingMore) return;
      await fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setLocalBooksPages((prev) => prev + 1);
  }, [booksFilter, booksLoading, booksLoadingMore, booksNextCursor, connectivity, fetchBooksPage]);

  const loadMoreMedia = useCallback(async () => {
    if (connectivity === 'online') {
      if (!mediaNextCursor || mediaLoading || mediaLoadingMore) return;
      await fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setLocalMediaPages((prev) => prev + 1);
  }, [connectivity, fetchMediaPage, mediaFilter, mediaLoading, mediaLoadingMore, mediaNextCursor]);

  const retryBooks = useCallback(() => {
    if (connectivity !== 'online') {
      void syncFromApi();
      return;
    }
    if (booksNextCursor && state.books.length > 0) {
      void fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setBooksReloadNonce((n) => n + 1);
  }, [booksFilter, booksNextCursor, connectivity, fetchBooksPage, state.books.length, syncFromApi]);

  const retryMedia = useCallback(() => {
    if (connectivity !== 'online') {
      void syncFromApi();
      return;
    }
    if (mediaNextCursor && state.mediaItems.length > 0) {
      void fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setMediaReloadNonce((n) => n + 1);
  }, [
    connectivity,
    fetchMediaPage,
    mediaFilter,
    mediaNextCursor,
    state.mediaItems.length,
    syncFromApi,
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
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId } },
        });
        setAuthState('authenticated');
        setState((prev) => ({
          ...prev,
          activePlanId: planId,
          activity: actRes.data ?? null,
        }));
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
    [beginSaving, client, requireRemoteOnline, syncMode],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      if (syncMode === 'demo') {
        const now = new Date().toISOString();
        const created: BiblePlan = {
          id: `local-plan-${Date.now()}`,
          name: input.name,
          translation: 'ARC',
          planType: input.planType,
          status: 'active',
          completedCount: 0,
          completedChapters: {},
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
        setState((prev) => ({
          ...prev,
          plans: [created, ...prev.plans],
          activePlanId: created.id,
          activity: null,
        }));
        return created;
      } catch (err) {
        const classified = classifyThrownError(err, 'Não foi possível criar o plano de leitura.');
        if (classified.kind === 'auth') setAuthState('expired');
        if (classified.kind === 'network') setConnectivity('offline');
        throw classified;
      }
    },
    [client, requireRemoteOnline, syncMode],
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
      if (fallback) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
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
    },
    [activePlan?.id, beginSaving, client, requireRemoteOnline, syncMode],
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
      if (willPromote) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId } },
        });
        promotedActivity = actRes.data ?? null;
      }

      setState((prev) => ({
        ...prev,
        plans: prev.plans.map((p) => (p.id === planId ? updatedPlan : p)),
        activePlanId: prev.activePlanId ?? planId,
        activity: prev.activePlanId === null ? promotedActivity : prev.activity,
      }));
    },
    [activePlan, beginSaving, client, requireRemoteOnline, syncMode],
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
      if (fallback) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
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
    },
    [activePlan?.id, beginSaving, client, requireRemoteOnline, syncMode],
  );

  const applyLocalChapterToggle = useCallback(
    (
      targetPlanId: string,
      bookCode: string,
      chapters: number[],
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
          const set = new Set(nextMap[bookCode] ?? []);
          for (const ch of chapters) {
            if (completed) {
              if (!set.has(ch)) {
                set.add(ch);
                addedCount += 1;
              }
            } else {
              set.delete(ch);
            }
          }

          if (set.size === 0) {
            delete nextMap[bookCode];
          } else {
            nextMap[bookCode] = Array.from(set).sort((a, b) => a - b);
          }

          const completedCount = recountPlan(nextMap);
          const now = new Date().toISOString();
          const nextStatus: BiblePlan['status'] =
            plan.status === 'archived'
              ? 'archived'
              : completedCount >= TOTAL_BIBLE_CHAPTERS
                ? 'completed'
                : 'active';

          return {
            ...plan,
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

      const isEditingActive = targetPlan.id === activePlan?.id && targetPlan.status !== 'archived';
      if (syncMode === 'demo') {
        applyLocalChapterToggle(
          targetPlan.id,
          bookCode,
          chapters,
          completed,
          isEditingActive,
          true,
        );
        return { status: 'local' };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError(
          'Sessão expirada. Entre novamente para salvar os capítulos lidos.',
          { kind: 'auth', status: 401, recoverable: true },
        );
      }

      const idempotencyKey = generateIdempotencyKey('bible-ch');
      const payload: OfflineOperationPayload = {
        type: 'bible:toggle_chapters',
        planId: targetPlan.id,
        bookCode,
        chapters: [...chapters],
        completed,
      };
      const bookLabel = BIBLE_BOOKS.find((b) => b.code === bookCode)?.namePt ?? bookCode;
      const opLabel = `${completed ? 'Marcar' : 'Desmarcar'} ${chapters.length} cap. em ${bookLabel}`;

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
        applyLocalChapterToggle(
          targetPlan.id,
          bookCode,
          chapters,
          completed,
          isEditingActive,
          false,
        );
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
        if (isEditingActive) {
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
    [activePlan, applyLocalChapterToggle, beginSaving, client, executeRemoteOperation, syncMode],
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
        void refreshBooksSummary();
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
    [beginSaving, booksFilter, executeRemoteOperation, refreshBooksSummary, syncMode],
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
        void refreshBooksSummary();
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
    [beginSaving, booksFilter, executeRemoteOperation, refreshBooksSummary, syncMode],
  );

  const advancePages = useCallback(
    async (bookId: string, delta: number): Promise<MutationOutcome<BookItem>> => {
      const target = stateRef.current.books.find((b) => b.id === bookId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };

      const nextPage = Math.max(
        0,
        Math.min(target.details.totalPages, target.details.currentPage + delta),
      );
      const nextStatus: BookItem['status'] =
        nextPage >= target.details.totalPages ? 'completed' : 'in_progress';

      return updateBookPatch(bookId, { currentPage: nextPage, status: nextStatus });
    },
    [syncMode, updateBookPatch],
  );

  const markCompleted = useCallback(
    async (bookId: string): Promise<MutationOutcome<BookItem>> => {
      const target = stateRef.current.books.find((b) => b.id === bookId);
      if (!target) return { status: syncMode === 'demo' ? 'local' : 'saved' };
      return updateBookPatch(bookId, {
        currentPage: target.details.totalPages,
        status: 'completed',
      });
    },
    [syncMode, updateBookPatch],
  );

  const deleteBook = useCallback(
    async (bookId: string): Promise<MutationOutcome> => {
      if (syncMode === 'demo') {
        setState((prev) => ({
          ...prev,
          books: prev.books.filter((book) => book.id !== bookId),
        }));
        return { status: 'local' };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para excluir este livro.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const existing = stateRef.current.books.find((b) => b.id === bookId);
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
        setState((prev) => ({
          ...prev,
          books: prev.books.filter((book) => book.id !== bookId),
        }));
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
        setState((prev) => ({
          ...prev,
          books: prev.books.filter((book) => book.id !== bookId),
        }));
        void refreshBooksSummary();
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
    [beginSaving, executeRemoteOperation, refreshBooksSummary, syncMode],
  );

  const searchExternalBooks = useCallback(
    (query: string) => searchMobileGoogleBooks(query, { client, apiOnline }),
    [apiOnline, client],
  );

  const discoverExternalMedia = useCallback(
    (type: CatalogMediaType) => discoverMobileExternalMedia(type, { client, apiOnline }),
    [apiOnline, client],
  );

  const searchExternalMedia = useCallback(
    (type: CatalogMediaType, query: string) =>
      searchMobileExternalMedia(type, query, { client, apiOnline }),
    [apiOnline, client],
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
    [beginSaving, executeRemoteOperation, mediaFilter, syncMode],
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
    [beginSaving, executeRemoteOperation, mediaFilter, syncMode],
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
      if (syncMode === 'demo') {
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((m) => m.id !== itemId),
        }));
        return { status: 'local' };
      }

      if (authStateRef.current === 'expired') {
        throw new SyncMutationError('Sessão expirada. Entre novamente para remover esta mídia.', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      }

      const existing = stateRef.current.mediaItems.find((m) => m.id === itemId);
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
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((m) => m.id !== itemId),
        }));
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
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((m) => m.id !== itemId),
        }));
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
    [beginSaving, executeRemoteOperation, syncMode],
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

  const hasPendingBookQueue = useMemo(() => queue.some((op) => op.entityKind === 'book'), [queue]);

  const effectiveBooksSummary = useMemo<BooksSummary | null>(() => {
    if (connectivity === 'online' && booksSummary && !hasPendingBookQueue) {
      return booksSummary;
    }
    let planned = 0;
    let inProgress = 0;
    let completed = 0;
    let pagesReadTotal = 0;
    for (const book of state.books) {
      pagesReadTotal += book.details.currentPage;
      if (book.status === 'planned') planned += 1;
      else if (book.status === 'in_progress') inProgress += 1;
      else if (book.status === 'completed') completed += 1;
    }
    return {
      total: state.books.length,
      planned,
      inProgress,
      completed,
      pagesReadTotal,
    };
  }, [booksSummary, connectivity, hasPendingBookQueue, state.books]);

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
      books: visibleBooks,
      booksSummary: effectiveBooksSummary,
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
      setActivePlan,
      createPlan,
      archivePlan,
      unarchivePlan,
      deletePlan,
      toggleChapters,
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
      markMediaCompleted,
      deleteMediaItem,
    }),
    [
      activePlan,
      addBook,
      addMediaItem,
      advanceEpisode,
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
      connectivity,
      createPlan,
      deleteBook,
      deleteMediaItem,
      deletePlan,
      discardOperation,
      discoverExternalMedia,
      effectiveBooksHasMore,
      effectiveBooksSummary,
      effectiveMediaHasMore,
      getItemSyncState,
      isDemoMode,
      loadMoreBooks,
      loadMoreMedia,
      markCompleted,
      markMediaCompleted,
      mediaError,
      mediaFilter,
      mediaLoading,
      mediaLoadingMore,
      queries,
      queue,
      retryBooks,
      retryMedia,
      retryOperation,
      retryPlans,
      searchExternalBooks,
      searchExternalMedia,
      setActivePlan,
      setBooksFilter,
      setMediaFilter,
      state.activity,
      state.plans,
      syncMode,
      syncNow,
      syncSummary,
      syncingQueue,
      toggleChapters,
      toggleWholeBook,
      unarchivePlan,
      visibleBooks,
      visibleMedia,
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
