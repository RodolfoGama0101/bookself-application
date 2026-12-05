'use client';

import type { components } from '@bookself/api-client';
import {
  BIBLE_BOOKS,
  type BookFormat,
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
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createWebApiClient, isApiConfigured } from '@/lib/api';
import { type AuthMode, useAuth } from '@/lib/auth-provider';
import { searchGoogleBooks } from '@/lib/google-books';
import { discoverExternalMedia, searchExternalMedia } from '@/lib/media-search';
import {
  getWebStorageKeys,
  readPersistedLibrary,
  readPersistedQueue,
  writePersistedLibrary,
  writePersistedQueue,
} from '@/lib/sync-storage';

type BibleActivity = components['schemas']['BibleActivityResponse'];

export type BiblePlan = components['schemas']['BiblePlan'];
export type BookItem = components['schemas']['BookItem'];
export type MediaItem = components['schemas']['MediaItem'];
export type BooksSummary = components['schemas']['DashboardBooksSummary'];

export interface BooksFilter {
  status: 'all' | MediaStatus;
  query: string;
  tag: string;
}

export interface MediaFilter {
  type: 'all' | CatalogMediaType;
  status: 'all' | MediaStatus;
  query: string;
}

const DEFAULT_BOOKS_FILTER: BooksFilter = {
  status: 'all',
  query: '',
  tag: '',
};

const DEFAULT_MEDIA_FILTER: MediaFilter = {
  type: 'all',
  status: 'all',
  query: '',
};

function matchesBookFilter(book: BookItem, filter: BooksFilter): boolean {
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

function matchesMediaFilter(item: MediaItem, filter: MediaFilter): boolean {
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

interface PersistedState {
  plans: BiblePlan[];
  activePlanId: string | null;
  activity: BibleActivity | null;
  books: BookItem[];
  mediaItems: MediaItem[];
}

const EMPTY_LIBRARY: PersistedState = {
  plans: [],
  activePlanId: null,
  activity: null,
  books: [],
  mediaItems: [],
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function createDemoLibrary(): PersistedState {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  return {
    plans: [
      {
        id: 'local-plan-1',
        name: 'Leitura Anual ARC',
        translation: 'ARC',
        planType: 'sequential',
        status: 'active',
        completedCount: 12,
        completedChapters: {
          GEN: [1, 2, 3, 4, 5],
          PSA: [1, 23, 91, 119],
          JHN: [1, 2, 3],
        },
        startedAt: now,
        finishedAt: null,
        updatedAt: now,
      },
    ],
    activePlanId: 'local-plan-1',
    activity: localBibleActivity('local-plan-1', today, { [today]: 3 }),
    books: [
      {
        id: 'local-book-1',
        type: 'book',
        title: 'Confissões',
        coverUrl: null,
        status: 'in_progress',
        rating: null,
        tags: ['clássicos', 'teologia'],
        collectionIds: [],
        notes: 'Leitura comentada dos primeiros livros.',
        details: {
          author: 'Agostinho de Hipona',
          isbn: null,
          publisher: 'Penguin-Companhia',
          totalPages: 416,
          currentPage: 164,
          format: 'physical',
        },
        startedAt: now,
        finishedAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'local-book-2',
        type: 'book',
        title: 'Cristianismo Puro e Simples',
        coverUrl: null,
        status: 'completed',
        rating: 5,
        tags: ['apologética'],
        collectionIds: [],
        notes: 'Excelente clareza argumentativa.',
        details: {
          author: 'C. S. Lewis',
          isbn: null,
          publisher: 'Thomas Nelson Brasil',
          totalPages: 288,
          currentPage: 288,
          format: 'ebook',
        },
        startedAt: now,
        finishedAt: now,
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
    .map((item) => {
      if (queuedIds.has(item.id)) {
        return prevById.get(item.id) ?? item;
      }
      return item;
    });

  return mergeUniqueById(pendingCreated, mergedServer);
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
  plans: BiblePlan[];
  activePlan: BiblePlan | null;
  activePlanId: string | null;
  activity: BibleActivity | null;
  books: BookItem[];
  booksSummary: BooksSummary | null;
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
  addMediaItem: (input: CreateMediaItemInput) => Promise<MutationOutcome<MediaItem>>;
  updateMediaItem: (
    itemId: string,
    patch: {
      title?: string;
      coverUrl?: string | null;
      status?: MediaStatus;
      rating?: number | null;
      creator?: string | null;
      releaseYear?: number | null;
      runtimeMinutes?: number | null;
      totalEpisodes?: number | null;
      currentEpisode?: number | null;
      album?: string | null;
      totalTracks?: number | null;
      tags?: string[];
      notes?: string;
    },
  ) => Promise<MutationOutcome<MediaItem>>;
  deleteMediaItem: (itemId: string) => Promise<MutationOutcome>;
}

const BookselfContext = createContext<BookselfContextValue | null>(null);

const bookChapterCountMap = new Map(BIBLE_BOOKS.map((book) => [book.code, book.chapters]));

function recountPlan(completedChapters: Record<string, number[]>): number {
  let total = 0;
  for (const list of Object.values(completedChapters)) {
    total += list.length;
  }
  return total;
}

export function BookselfProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { loading, authMode, user, devUid, getToken } = useAuth();
  if (loading) {
    return <LibraryLoading>Identificando a sessão…</LibraryLoading>;
  }

  const identity = authMode === 'firebase' ? user?.uid : authMode === 'dev' ? devUid : '';
  const { libraryKey, queueKey } = getWebStorageKeys(authMode, identity ?? '');

  return (
    <SessionLibrary
      key={libraryKey}
      libraryKey={libraryKey}
      queueKey={queueKey}
      authMode={authMode}
      getToken={getToken}
    >
      {children}
    </SessionLibrary>
  );
}

function LibraryLoading({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <p role="status" className="text-sm text-muted-foreground">
        {children}
      </p>
    </main>
  );
}

function SessionLibrary({
  children,
  libraryKey,
  queueKey,
  authMode,
  getToken,
}: Readonly<{
  children: React.ReactNode;
  libraryKey: string;
  queueKey: string;
  authMode: AuthMode;
  getToken: () => Promise<string | null>;
}>) {
  const apiConfigured = isApiConfigured();
  const syncMode: SyncMode = authMode === 'demo' || !apiConfigured ? 'demo' : 'remote';

  const [state, setState] = useState<PersistedState>(EMPTY_LIBRARY);
  const [queue, setQueue] = useState<OfflineQueueOperation[]>([]);
  const [hydrated, setHydrated] = useState(false);

  const [connectivity, setConnectivity] = useState<ConnectivityState>(
    syncMode === 'demo' ? 'offline' : 'checking',
  );
  const [authState, setAuthState] = useState<SessionAuthState>(
    syncMode === 'demo' ? 'local' : 'checking',
  );
  const [queries, setQueries] = useState<QueriesState>(() =>
    syncMode === 'demo'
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

  const session = useRef<AbortController | null>(null);
  const stateRef = useRef(state);
  const queueRef = useRef(queue);
  const connectivityRef = useRef(connectivity);
  const authStateRef = useRef(authState);
  const syncingQueueRef = useRef(syncingQueue);
  const syncInFlightRef = useRef<Promise<void> | null>(null);

  stateRef.current = state;
  queueRef.current = queue;
  connectivityRef.current = connectivity;
  authStateRef.current = authState;
  syncingQueueRef.current = syncingQueue;

  const [booksSummary, setBooksSummary] = useState<BooksSummary | null>(null);
  const [booksFilter, setBooksFilterState] = useState<BooksFilter>(DEFAULT_BOOKS_FILTER);
  const [booksNextCursor, setBooksNextCursor] = useState<string | null>(null);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [booksLoading, setBooksLoading] = useState(false);
  const [booksLoadingMore, setBooksLoadingMore] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [booksReloadNonce, setBooksReloadNonce] = useState(0);
  const [demoBooksPages, setDemoBooksPages] = useState(1);
  const booksInitialSyncedRef = useRef(false);
  const booksSeqRef = useRef(0);
  const booksAbortRef = useRef<AbortController | null>(null);

  const [mediaFilter, setMediaFilterState] = useState<MediaFilter>(DEFAULT_MEDIA_FILTER);
  const [mediaNextCursor, setMediaNextCursor] = useState<string | null>(null);
  const [mediaHasMore, setMediaHasMore] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaLoadingMore, setMediaLoadingMore] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mediaReloadNonce, setMediaReloadNonce] = useState(0);
  const [demoMediaPages, setDemoMediaPages] = useState(1);
  const mediaInitialSyncedRef = useRef(false);
  const mediaSeqRef = useRef(0);
  const mediaAbortRef = useRef<AbortController | null>(null);

  const client = useMemo(() => createWebApiClient(getToken), [getToken]);

  const apiOnline: boolean | null =
    syncMode === 'demo' ? false : connectivity === 'checking' ? null : connectivity === 'online';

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
    const initial = authMode === 'demo' ? createDemoLibrary() : EMPTY_LIBRARY;
    const storage = typeof window !== 'undefined' ? window.localStorage : null;
    const nextState = readPersistedLibrary<BiblePlan, BibleActivity, BookItem, MediaItem>(
      storage,
      libraryKey,
      initial,
      (plan) => ({
        ...plan,
        translation: plan.translation ?? 'ARC',
      }),
      authMode === 'demo'
        ? (activePlanId, days) =>
            activePlanId ? localBibleActivity(activePlanId, todayIso(), days) : null
        : undefined,
    );
    const nextQueue = authMode === 'demo' ? [] : readPersistedQueue(storage, queueKey);
    stateRef.current = nextState;
    queueRef.current = nextQueue;
    setState(nextState);
    setQueue(nextQueue);
    setHydrated(true);
  }, [authMode, libraryKey, queueKey]);

  useEffect(() => {
    if (!hydrated) return;
    writePersistedLibrary(
      typeof window !== 'undefined' ? window.localStorage : null,
      libraryKey,
      state,
    );
  }, [hydrated, libraryKey, state]);

  useEffect(() => {
    if (!hydrated || syncMode === 'demo') return;
    writePersistedQueue(
      typeof window !== 'undefined' ? window.localStorage : null,
      queueKey,
      queue,
    );
  }, [hydrated, queue, queueKey, syncMode]);

  const executeRemoteOperation = useCallback(
    async (
      payload: OfflineOperationPayload,
      idempotencyKey: string,
      signal: AbortSignal,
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
      }
    },
    [client],
  );

  const refreshBooksSummary = useCallback(async () => {
    if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
    try {
      const res = await requestForSession((signal) =>
        client.GET('/v1/dashboard/summary', { signal }),
      );
      if (!res) return;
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
  }, [client, requestForSession, setQueryState, syncMode]);

  const flushQueueInternal = useCallback(
    async (signal: AbortSignal): Promise<{ authExpired: boolean; offline: boolean }> => {
      if (syncMode === 'demo' || syncingQueueRef.current || queueRef.current.length === 0) {
        return { authExpired: false, offline: false };
      }

      setSyncingQueue(true);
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
              queueRef.current = updatedQueue;
              setQueue(updatedQueue);
            },
          },
        );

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
    [executeRemoteOperation, syncMode],
  );

  const syncFromApi = useCallback(async () => {
    const requestSignal = session.current?.signal;
    if (syncMode === 'demo' || !hydrated || !requestSignal || requestSignal.aborted) return;

    if (syncInFlightRef.current) {
      return syncInFlightRef.current;
    }

    const run = (async () => {
      setConnectivity('checking');
      try {
        const healthRes = await client.GET('/health', { signal: requestSignal });
        if (requestSignal.aborted) return;

        const isOnline = healthRes.response.ok && healthRes.data?.status === 'ok';
        if (!isOnline) {
          setConnectivity('offline');
          return;
        }
        setConnectivity('online');

        if (queueRef.current.length > 0) {
          const flushRes = await flushQueueInternal(requestSignal);
          if (requestSignal.aborted) return;
          if (flushRes.offline) {
            setConnectivity('offline');
            return;
          }
          if (flushRes.authExpired) {
            return;
          }
        }

        setAuthState((prev) => (prev === 'local' ? 'checking' : prev));
        setQueryState('plans', { status: 'loading', error: null, errorKind: null });
        setQueryState('summary', { status: 'loading', error: null, errorKind: null });
        setQueryState('books', { status: 'loading', error: null, errorKind: null });
        setQueryState('media', { status: 'loading', error: null, errorKind: null });

        const [plansRes, summaryRes, booksRes, mediaRes] = await Promise.all([
          client.GET('/v1/bible/plans', { signal: requestSignal }),
          client.GET('/v1/dashboard/summary', { signal: requestSignal }),
          client.GET('/v1/books', {
            params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } },
            signal: requestSignal,
          }),
          client.GET('/v1/media', {
            params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } },
            signal: requestSignal,
          }),
        ]);

        if (requestSignal.aborted) return;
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
                fallbackMessage: 'Não foi possível carregar o resumo da biblioteca.',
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
            signal: requestSignal,
          });
          if (requestSignal.aborted) return;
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
        if (requestSignal.aborted) return;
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
  }, [client, flushQueueInternal, hydrated, setQueryState, syncMode]);

  useEffect(() => {
    void syncFromApi();
  }, [syncFromApi]);

  useEffect(() => {
    if (syncMode === 'demo' || typeof window === 'undefined') return;

    const handleOffline = () => {
      setConnectivity('offline');
    };
    const handleOnline = () => {
      void syncFromApi();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [syncFromApi, syncMode]);

  const syncNow = useCallback(async () => {
    if (syncMode === 'demo') return;
    await syncFromApi();
  }, [syncFromApi, syncMode]);

  const retryPlans = useCallback(async () => {
    if (syncMode === 'demo') return;
    await syncFromApi();
  }, [syncFromApi, syncMode]);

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

      if (syncMode === 'remote') {
        await syncFromApi();
      }
    },
    [syncFromApi, syncMode],
  );

  const fetchBooksPage = useCallback(
    async (filter: BooksFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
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
        if (controller.signal.aborted || seq !== booksSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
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
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === booksSeqRef.current) {
          setBooksLoading(false);
          setBooksLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  const fetchMediaPage = useCallback(
    async (filter: MediaFilter, cursor: string | null, append: boolean) => {
      if (syncMode === 'demo' || connectivityRef.current !== 'online') return;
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
        if (controller.signal.aborted || seq !== mediaSeqRef.current) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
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
        sessionSignal.removeEventListener('abort', onSessionAbort);
        if (seq === mediaSeqRef.current) {
          setMediaLoading(false);
          setMediaLoadingMore(false);
        }
      }
    },
    [client, setQueryState, syncMode],
  );

  useEffect(() => {
    if (syncMode === 'demo' || connectivity !== 'online') return;
    const isDefault =
      booksFilter.status === 'all' && booksFilter.query === '' && booksFilter.tag === '';
    if (booksInitialSyncedRef.current && isDefault && booksReloadNonce === 0) {
      booksInitialSyncedRef.current = false;
      return;
    }
    booksInitialSyncedRef.current = false;
    void fetchBooksPage(booksFilter, null, false);
  }, [booksFilter, booksReloadNonce, connectivity, fetchBooksPage, syncMode]);

  useEffect(() => {
    if (syncMode === 'demo' || connectivity !== 'online') return;
    const isDefault =
      mediaFilter.type === 'all' && mediaFilter.status === 'all' && mediaFilter.query === '';
    if (mediaInitialSyncedRef.current && isDefault && mediaReloadNonce === 0) {
      mediaInitialSyncedRef.current = false;
      return;
    }
    mediaInitialSyncedRef.current = false;
    void fetchMediaPage(mediaFilter, null, false);
  }, [connectivity, fetchMediaPage, mediaFilter, mediaReloadNonce, syncMode]);

  const setBooksFilter = useCallback((next: Partial<BooksFilter>) => {
    setBooksFilterState((prev) => {
      const merged: BooksFilter = {
        status: next.status ?? prev.status,
        query: next.query ?? prev.query,
        tag: next.tag ?? prev.tag,
      };
      if (merged.status === prev.status && merged.query === prev.query && merged.tag === prev.tag) {
        return prev;
      }
      setDemoBooksPages(1);
      setBooksNextCursor(null);
      setBooksError(null);
      return merged;
    });
  }, []);

  const setMediaFilter = useCallback((next: Partial<MediaFilter>) => {
    setMediaFilterState((prev) => {
      const merged: MediaFilter = {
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
      setDemoMediaPages(1);
      setMediaNextCursor(null);
      setMediaError(null);
      return merged;
    });
  }, []);

  const loadMoreBooks = useCallback(async () => {
    if (syncMode === 'remote' && connectivity === 'online') {
      if (!booksNextCursor || booksLoading || booksLoadingMore) return;
      await fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setDemoBooksPages((prev) => prev + 1);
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
    if (syncMode === 'remote' && connectivity === 'online') {
      if (!mediaNextCursor || mediaLoading || mediaLoadingMore) return;
      await fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setDemoMediaPages((prev) => prev + 1);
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
    if (connectivity !== 'online') {
      void syncFromApi();
      return;
    }
    if (booksNextCursor && state.books.length > 0) {
      void fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setBooksReloadNonce((n) => n + 1);
  }, [
    booksFilter,
    booksNextCursor,
    connectivity,
    fetchBooksPage,
    state.books.length,
    syncFromApi,
    syncMode,
  ]);

  const retryMedia = useCallback(() => {
    if (syncMode === 'demo') return;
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

      if (syncMode === 'remote') {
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
          const actRes = await requestForSession((signal) =>
            client.GET('/v1/bible/plans/{planId}/activity', {
              params: { path: { planId } },
              signal,
            }),
          );
          setAuthState('authenticated');
          setState((prev) => ({
            ...prev,
            activePlanId: planId,
            activity: actRes?.data ?? null,
          }));
          return;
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
      }

      setState((prev) => ({
        ...prev,
        activePlanId: planId,
      }));
    },
    [beginSaving, client, requestForSession, requireRemoteOnline, syncMode],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      if (syncMode === 'remote') {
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
      }

      const now = new Date().toISOString();
      const newPlan: BiblePlan = {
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
        plans: [newPlan, ...prev.plans],
        activePlanId: newPlan.id,
        activity: null,
      }));
      return newPlan;
    },
    [client, requestForSession, requireRemoteOnline, syncMode],
  );

  const archivePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;
      let updatedPlan: BiblePlan | undefined;

      if (syncMode === 'remote') {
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
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            stateRef.current.plans.map((p) => (p.id === planId && updatedPlan ? updatedPlan : p)),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (syncMode === 'remote' && fallback) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        fallbackActivity = actRes?.data ?? null;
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
    },
    [activePlan?.id, beginSaving, client, requestForSession, requireRemoteOnline, syncMode],
  );

  const unarchivePlan = useCallback(
    async (planId: string) => {
      const willPromote = activePlan === null;
      let updatedPlan: BiblePlan | undefined;

      if (syncMode === 'remote') {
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
      }

      let promotedActivity: BibleActivity | null = null;
      if (syncMode === 'remote' && willPromote) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
            signal,
          }),
        );
        promotedActivity = actRes?.data ?? null;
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
    },
    [activePlan, beginSaving, client, requestForSession, requireRemoteOnline, syncMode],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;

      if (syncMode === 'remote') {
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
          const classified = classifyThrownError(
            err,
            'Não foi possível excluir o plano de leitura.',
          );
          if (classified.kind === 'auth') setAuthState('expired');
          if (classified.kind === 'network') setConnectivity('offline');
          throw classified;
        } finally {
          endSaving();
        }
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            stateRef.current.plans.filter((p) => p.id !== planId),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (syncMode === 'remote' && fallback) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        fallbackActivity = actRes?.data ?? null;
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
    [activePlan?.id, beginSaving, client, requestForSession, requireRemoteOnline, syncMode],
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
      const today = todayIso();
      setState((prev) => {
        let addedCount = 0;
        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== targetPlanId) return plan;

          const nextMap: Record<string, number[]> = { ...plan.completedChapters };
          const set = new Set(nextMap[bookCode] ?? []);

          for (const chapter of chapters) {
            if (completed) {
              if (!set.has(chapter)) {
                set.add(chapter);
                addedCount += 1;
              }
            } else {
              set.delete(chapter);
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

      const browserOffline =
        connectivityRef.current === 'offline' ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      if (browserOffline) {
        return queueOffline();
      }

      const endSaving = beginSaving('bible_plan', targetPlan.id);
      try {
        const result = await requestForSession((signal) =>
          executeRemoteOperation(payload, idempotencyKey, signal),
        );
        if (!result?.plan) {
          return { status: 'saved' };
        }
        const updatedPlan = result.plan;
        setAuthState('authenticated');
        let nextActivity: BibleActivity | undefined;
        if (isEditingActive) {
          const actRes = await requestForSession((signal) =>
            client.GET('/v1/bible/plans/{planId}/activity', {
              params: { path: { planId: targetPlan.id } },
              signal,
            }),
          );
          nextActivity = actRes?.data;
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
    [
      activePlan,
      applyLocalChapterToggle,
      beginSaving,
      client,
      executeRemoteOperation,
      requestForSession,
      syncMode,
    ],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean, planId?: string): Promise<MutationOutcome> => {
      const total = bookChapterCountMap.get(bookCode);
      if (!total) {
        return { status: syncMode === 'demo' ? 'local' : 'saved' };
      }
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      return toggleChapters(bookCode, chapters, completed, planId);
    },
    [syncMode, toggleChapters],
  );

  const addBook = useCallback(
    async (input: CreateBookInput): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        const created = buildLocalBook(`local-book-${Date.now()}`, input, now);
        setState((prev) => ({ ...prev, books: [created, ...prev.books] }));
        return { status: 'local', data: created };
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
    [
      beginSaving,
      booksFilter,
      executeRemoteOperation,
      refreshBooksSummary,
      requestForSession,
      syncMode,
    ],
  );

  const updateBook = useCallback(
    async (bookId: string, patch: UpdateBookInput): Promise<MutationOutcome<BookItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        let updatedBook: BookItem | undefined;
        setState((prev) => ({
          ...prev,
          books: prev.books.map((book) => {
            if (book.id !== bookId) return book;
            updatedBook = applyBookPatchLocally(book, patch, now);
            return updatedBook;
          }),
        }));
        return { status: 'local', ...(updatedBook ? { data: updatedBook } : {}) };
      }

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
    [
      beginSaving,
      booksFilter,
      executeRemoteOperation,
      refreshBooksSummary,
      requestForSession,
      syncMode,
    ],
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

      const existingBook = stateRef.current.books.find((book) => book.id === bookId);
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
        setState((prev) => ({
          ...prev,
          books: prev.books.filter((book) => book.id !== bookId),
        }));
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
    [beginSaving, executeRemoteOperation, refreshBooksSummary, requestForSession, syncMode],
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
    (type: CatalogMediaType, options?: { limit?: number; signal?: AbortSignal }) =>
      discoverExternalMedia(type, {
        client,
        apiOnline,
        ...(options?.limit !== undefined ? { limit: options.limit } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      }),
    [apiOnline, client],
  );

  const searchExternalMediaItems = useCallback(
    (type: CatalogMediaType, query: string, options?: { limit?: number; signal?: AbortSignal }) =>
      searchExternalMedia(type, query, {
        client,
        apiOnline,
        ...(options?.limit !== undefined ? { limit: options.limit } : {}),
        ...(options?.signal ? { signal: options.signal } : {}),
      }),
    [apiOnline, client],
  );

  const addMediaItem = useCallback(
    async (input: CreateMediaItemInput): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        const created = buildLocalMediaItem(`local-media-${Date.now()}`, input, now);
        setState((prev) => ({ ...prev, mediaItems: [created, ...prev.mediaItems] }));
        return { status: 'local', data: created };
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
    [beginSaving, executeRemoteOperation, mediaFilter, requestForSession, syncMode],
  );

  const updateMediaItem = useCallback(
    async (itemId: string, patch: UpdateMediaItemInput): Promise<MutationOutcome<MediaItem>> => {
      const now = new Date().toISOString();
      if (syncMode === 'demo') {
        let updatedItem: MediaItem | undefined;
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.map((item) => {
            if (item.id !== itemId) return item;
            updatedItem = applyMediaPatchLocally(item, patch, now);
            return updatedItem;
          }),
        }));
        return { status: 'local', ...(updatedItem ? { data: updatedItem } : {}) };
      }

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
    [beginSaving, executeRemoteOperation, mediaFilter, requestForSession, syncMode],
  );

  const deleteMediaItem = useCallback(
    async (itemId: string): Promise<MutationOutcome> => {
      if (syncMode === 'demo') {
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((item) => item.id !== itemId),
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

      const existingItem = stateRef.current.mediaItems.find((item) => item.id === itemId);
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
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((item) => item.id !== itemId),
        }));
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
        setState((prev) => ({
          ...prev,
          mediaItems: prev.mediaItems.filter((item) => item.id !== itemId),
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
    [beginSaving, executeRemoteOperation, requestForSession, syncMode],
  );

  const localBooksPage = useMemo(() => {
    if (syncMode === 'remote' && connectivity === 'online') return null;
    const filtered = state.books.filter((book) => matchesBookFilter(book, booksFilter));
    return paginateAccumulatedLocal(filtered, demoBooksPages);
  }, [booksFilter, connectivity, demoBooksPages, state.books, syncMode]);

  const localMediaPage = useMemo(() => {
    if (syncMode === 'remote' && connectivity === 'online') return null;
    const filtered = state.mediaItems.filter((item) => matchesMediaFilter(item, mediaFilter));
    return paginateAccumulatedLocal(filtered, demoMediaPages);
  }, [connectivity, demoMediaPages, mediaFilter, state.mediaItems, syncMode]);

  const hasPendingBookQueue = useMemo(() => queue.some((op) => op.entityKind === 'book'), [queue]);

  const effectiveBooksSummary = useMemo<BooksSummary | null>(() => {
    if (syncMode === 'remote' && booksSummary && !hasPendingBookQueue) {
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
  }, [booksSummary, hasPendingBookQueue, state.books, syncMode]);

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
      updateBook,
      deleteBook,
      searchExternalBooks,
      discoverExternalMedia: discoverExternalMediaItems,
      searchExternalMedia: searchExternalMediaItems,
      addMediaItem,
      updateMediaItem,
      deleteMediaItem,
    }),
    [
      activePlan,
      addBook,
      addMediaItem,
      apiOnline,
      archivePlan,
      authState,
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
      discoverExternalMediaItems,
      effectiveBooksHasMore,
      effectiveBooksSummary,
      effectiveMediaHasMore,
      getItemSyncState,
      loadMoreBooks,
      loadMoreMedia,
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
      searchExternalMediaItems,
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
      updateBook,
      updateMediaItem,
      visibleBooks,
      visibleMedia,
    ],
  );

  if (!hydrated) {
    return <LibraryLoading>Carregando a biblioteca…</LibraryLoading>;
  }

  return <BookselfContext.Provider value={value}>{children}</BookselfContext.Provider>;
}

export function useBookself(): BookselfContextValue {
  const ctx = useContext(BookselfContext);
  if (!ctx) {
    throw new Error('useBookself must be used inside BookselfProvider');
  }
  return ctx;
}
