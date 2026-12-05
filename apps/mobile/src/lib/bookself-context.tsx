import type { components } from '@bookself/api-client';
import {
  BIBLE_BOOKS,
  type CatalogMediaType,
  type CreateBiblePlanInput,
  type CreateBookInput,
  type CreateMediaItemInput,
  DEFAULT_LIBRARY_PAGE_SIZE,
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  localBibleActivity,
  matchesSearchTokens,
  type MediaSearchSuggestion,
  type MediaStatus,
  mergeUniqueById,
  paginateLocalSlice,
  resolveActiveBiblePlanId,
  selectFallbackActiveBiblePlan,
  tokenizeSearchQuery,
  TOTAL_BIBLE_CHAPTERS,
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
import { onAuthStateChanged } from 'firebase/auth';
import { createMobileApiClient } from './api';
import { getMobileAuthToken, getMobileFirebaseAuth } from './firebase';
import { searchMobileGoogleBooks } from './google-books';
import { discoverMobileExternalMedia, searchMobileExternalMedia } from './media-search';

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

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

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
  authMode: 'firebase' | 'dev';
  authEmail: string | null;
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
  ) => Promise<void>;
  toggleWholeBook: (bookCode: string, completed: boolean, planId?: string) => Promise<void>;
  addBook: (input: CreateBookInput) => Promise<void>;
  advancePages: (bookId: string, delta: number) => Promise<void>;
  markCompleted: (bookId: string) => Promise<void>;
  deleteBook: (bookId: string) => Promise<void>;
  searchExternalBooks: (query: string) => Promise<GoogleBookSuggestion[]>;
  discoverExternalMedia: (type: CatalogMediaType) => Promise<MediaSearchSuggestion[]>;
  searchExternalMedia: (type: CatalogMediaType, query: string) => Promise<MediaSearchSuggestion[]>;
  addMediaItem: (input: CreateMediaItemInput) => Promise<void>;
  advanceEpisode: (itemId: string) => Promise<void>;
  markMediaCompleted: (itemId: string) => Promise<void>;
  deleteMediaItem: (itemId: string) => Promise<void>;
}

const BookselfContext = createContext<BookselfContextValue | null>(null);

export function BookselfProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [state, setState] = useState<MobileState>(() => createInitialMobileState());
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [authMode, setAuthMode] = useState<'firebase' | 'dev'>('dev');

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

  useEffect(() => {
    const auth = getMobileFirebaseAuth();
    if (!auth) return;
    return onAuthStateChanged(auth, (user) => {
      if (user) {
        setAuthMode('firebase');
        setAuthEmail(user.email ?? user.uid);
      } else {
        setAuthMode('dev');
        setAuthEmail(null);
      }
    });
  }, []);

  const client = useMemo(() => createMobileApiClient(() => getMobileAuthToken('demo-user')), []);

  useEffect(() => {
    let active = true;

    async function syncFromApi() {
      try {
        const { data: health } = await client.GET('/health');
        if (!active) return;

        const isOnline = health?.status === 'ok';
        setApiOnline(isOnline);
        if (!isOnline) return;

        const [plansRes, summaryRes, booksRes, mediaRes] = await Promise.all([
          client.GET('/v1/bible/plans'),
          client.GET('/v1/dashboard/summary'),
          client.GET('/v1/books', { params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } } }),
          client.GET('/v1/media', { params: { query: { limit: DEFAULT_LIBRARY_PAGE_SIZE } } }),
        ]);

        if (!active) return;

        const plans = plansRes.data?.items;
        const resolvedActivePlanId = plans
          ? resolveActiveBiblePlanId(plans, plansRes.data?.activePlanId)
          : null;

        let loadedActivity: BibleActivity | undefined;
        if (resolvedActivePlanId) {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: resolvedActivePlanId } },
          });
          loadedActivity = actRes.data;
        }

        if (!active) return;

        if (summaryRes.data?.books) {
          setBooksSummary(summaryRes.data.books);
        }
        if (booksRes.data) {
          booksInitialSyncedRef.current = true;
          setBooksNextCursor(booksRes.data.nextCursor ?? null);
          setBooksHasMore(Boolean(booksRes.data.nextCursor));
          setBooksError(null);
        } else if (booksRes.error) {
          setBooksError(
            extractApiErrorMessage(booksRes.error, 'Não foi possível carregar os livros.'),
          );
        }
        if (mediaRes.data) {
          mediaInitialSyncedRef.current = true;
          setMediaNextCursor(mediaRes.data.nextCursor ?? null);
          setMediaHasMore(Boolean(mediaRes.data.nextCursor));
          setMediaError(null);
        } else if (mediaRes.error) {
          setMediaError(
            extractApiErrorMessage(mediaRes.error, 'Não foi possível carregar as mídias.'),
          );
        }

        setState((prev) => ({
          plans: plans ?? prev.plans,
          activePlanId: plans ? resolvedActivePlanId : prev.activePlanId,
          activity: plans
            ? (loadedActivity ??
              (resolvedActivePlanId === prev.activePlanId ? prev.activity : null))
            : prev.activity,
          books: booksRes.data?.items ?? prev.books,
          mediaItems: mediaRes.data?.items ?? prev.mediaItems,
        }));
      } catch {
        if (!active) return;
        setApiOnline(false);
      }
    }

    void syncFromApi();
    return () => {
      active = false;
    };
  }, [client]);

  const refreshBooksSummary = useCallback(async () => {
    if (!apiOnline) return;
    try {
      const res = await client.GET('/v1/dashboard/summary');
      if (res.data?.books) {
        setBooksSummary(res.data.books);
      }
    } catch {
      // Ignora erro não crítico ao atualizar resumo
    }
  }, [apiOnline, client]);

  const fetchBooksPage = useCallback(
    async (filter: MobileBooksFilter, cursor: string | null, append: boolean) => {
      if (!apiOnline) return;
      const seq = ++booksSeqRef.current;
      if (append) {
        setBooksLoadingMore(true);
      } else {
        setBooksLoading(true);
      }
      setBooksError(null);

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
        if (res.error || !res.data) {
          setBooksError(extractApiErrorMessage(res.error, 'Não foi possível carregar os livros.'));
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        setState((prev) => ({
          ...prev,
          books: append ? mergeUniqueById(prev.books, nextItems) : nextItems,
        }));
        setBooksNextCursor(nextCur);
        setBooksHasMore(Boolean(nextCur));
      } catch (err) {
        if (seq !== booksSeqRef.current) return;
        setBooksError(extractApiErrorMessage(err, 'Não foi possível carregar os livros.'));
      } finally {
        if (seq === booksSeqRef.current) {
          setBooksLoading(false);
          setBooksLoadingMore(false);
        }
      }
    },
    [apiOnline, client],
  );

  const fetchMediaPage = useCallback(
    async (filter: MobileMediaFilter, cursor: string | null, append: boolean) => {
      if (!apiOnline) return;
      const seq = ++mediaSeqRef.current;
      if (append) {
        setMediaLoadingMore(true);
      } else {
        setMediaLoading(true);
      }
      setMediaError(null);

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
        if (res.error || !res.data) {
          setMediaError(extractApiErrorMessage(res.error, 'Não foi possível carregar as mídias.'));
          return;
        }
        const nextItems = res.data.items;
        const nextCur = res.data.nextCursor ?? null;
        setState((prev) => ({
          ...prev,
          mediaItems: append ? mergeUniqueById(prev.mediaItems, nextItems) : nextItems,
        }));
        setMediaNextCursor(nextCur);
        setMediaHasMore(Boolean(nextCur));
      } catch (err) {
        if (seq !== mediaSeqRef.current) return;
        setMediaError(extractApiErrorMessage(err, 'Não foi possível carregar as mídias.'));
      } finally {
        if (seq === mediaSeqRef.current) {
          setMediaLoading(false);
          setMediaLoadingMore(false);
        }
      }
    },
    [apiOnline, client],
  );

  useEffect(() => {
    if (!apiOnline) return;
    const isDefault =
      booksFilter.status === 'all' && booksFilter.query === '' && booksFilter.tag === '';
    if (booksInitialSyncedRef.current && isDefault && booksReloadNonce === 0) {
      booksInitialSyncedRef.current = false;
      return;
    }
    booksInitialSyncedRef.current = false;
    void fetchBooksPage(booksFilter, null, false);
  }, [apiOnline, booksFilter, booksReloadNonce, fetchBooksPage]);

  useEffect(() => {
    if (!apiOnline) return;
    const isDefault =
      mediaFilter.type === 'all' && mediaFilter.status === 'all' && mediaFilter.query === '';
    if (mediaInitialSyncedRef.current && isDefault && mediaReloadNonce === 0) {
      mediaInitialSyncedRef.current = false;
      return;
    }
    mediaInitialSyncedRef.current = false;
    void fetchMediaPage(mediaFilter, null, false);
  }, [apiOnline, fetchMediaPage, mediaFilter, mediaReloadNonce]);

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
    if (apiOnline) {
      if (!booksNextCursor || booksLoading || booksLoadingMore) return;
      await fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setLocalBooksPages((prev) => prev + 1);
  }, [apiOnline, booksFilter, booksLoading, booksLoadingMore, booksNextCursor, fetchBooksPage]);

  const loadMoreMedia = useCallback(async () => {
    if (apiOnline) {
      if (!mediaNextCursor || mediaLoading || mediaLoadingMore) return;
      await fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setLocalMediaPages((prev) => prev + 1);
  }, [apiOnline, fetchMediaPage, mediaFilter, mediaLoading, mediaLoadingMore, mediaNextCursor]);

  const retryBooks = useCallback(() => {
    if (!apiOnline) return;
    if (booksNextCursor && state.books.length > 0) {
      void fetchBooksPage(booksFilter, booksNextCursor, true);
      return;
    }
    setBooksReloadNonce((n) => n + 1);
  }, [apiOnline, booksFilter, booksNextCursor, fetchBooksPage, state.books.length]);

  const retryMedia = useCallback(() => {
    if (!apiOnline) return;
    if (mediaNextCursor && state.mediaItems.length > 0) {
      void fetchMediaPage(mediaFilter, mediaNextCursor, true);
      return;
    }
    setMediaReloadNonce((n) => n + 1);
  }, [apiOnline, fetchMediaPage, mediaFilter, mediaNextCursor, state.mediaItems.length]);

  const activePlan = useMemo(
    () =>
      state.plans.find((plan) => plan.id === state.activePlanId && plan.status !== 'archived') ??
      null,
    [state.activePlanId, state.plans],
  );

  const setActivePlan = useCallback(
    async (planId: string) => {
      const target = state.plans.find((plan) => plan.id === planId);
      if (!target) {
        throw new Error('Plano de leitura não encontrado.');
      }
      if (target.status === 'archived') {
        throw new Error('Planos arquivados não podem ser definidos como ativos.');
      }

      if (apiOnline) {
        const res = await client.PUT('/v1/bible/active-plan', {
          body: { planId },
        });
        if (res.error || !res.response.ok) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível definir o plano ativo na API.'),
          );
        }
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId } },
        });
        setState((prev) => ({
          ...prev,
          activePlanId: planId,
          activity: actRes.data ?? null,
        }));
        return;
      }

      setState((prev) => ({
        ...prev,
        activePlanId: planId,
      }));
    },
    [apiOnline, client, state.plans],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      if (apiOnline) {
        const res = await client.POST('/v1/bible/plans', { body: input });
        if (res.error || !res.response.ok || !res.data) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível criar o plano de leitura.'),
          );
        }
        const created = res.data;
        setState((prev) => ({
          ...prev,
          plans: [created, ...prev.plans],
          activePlanId: created.id,
          activity: null,
        }));
        return created;
      }

      const now = new Date().toISOString();
      const newPlan: BiblePlan = {
        id: `mobile-plan-${Date.now()}`,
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
    [apiOnline, client],
  );

  const archivePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;
      let updatedPlan: BiblePlan | undefined;

      if (apiOnline) {
        const res = await client.PATCH('/v1/bible/plans/{planId}', {
          params: { path: { planId } },
          body: { status: 'archived' },
        });
        if (res.error || !res.response.ok || !res.data) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível arquivar o plano de leitura.'),
          );
        }
        updatedPlan = res.data;
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            state.plans.map((p) => (p.id === planId && updatedPlan ? updatedPlan : p)),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (apiOnline && fallback) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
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
    [activePlan?.id, apiOnline, client, state.plans],
  );

  const unarchivePlan = useCallback(
    async (planId: string) => {
      const willPromote = activePlan === null;
      let updatedPlan: BiblePlan | undefined;

      if (apiOnline) {
        const res = await client.PATCH('/v1/bible/plans/{planId}', {
          params: { path: { planId } },
          body: { status: 'active' },
        });
        if (res.error || !res.response.ok || !res.data) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível restaurar o plano de leitura.'),
          );
        }
        updatedPlan = res.data;
      }

      let promotedActivity: BibleActivity | null = null;
      if (apiOnline && willPromote) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId } },
        });
        promotedActivity = actRes.data ?? null;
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
    [activePlan, apiOnline, client],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;

      if (apiOnline) {
        const res = await client.DELETE('/v1/bible/plans/{planId}', {
          params: { path: { planId } },
        });
        if (res.error || !res.response.ok) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível excluir o plano de leitura.'),
          );
        }
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            state.plans.filter((p) => p.id !== planId),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (apiOnline && fallback) {
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: fallback.id } },
        });
        fallbackActivity = actRes.data ?? null;
      }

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
    [activePlan?.id, apiOnline, client, state.plans],
  );

  const toggleChapters = useCallback(
    async (bookCode: string, chapters: number[], completed: boolean, planId?: string) => {
      const targetPlan = (planId ? state.plans.find((p) => p.id === planId) : activePlan) ?? null;
      if (!targetPlan || chapters.length === 0) return;

      const isEditingActive = targetPlan.id === activePlan?.id && targetPlan.status !== 'archived';

      if (apiOnline) {
        const res = await client.PUT('/v1/bible/plans/{planId}/chapters', {
          params: { path: { planId: targetPlan.id } },
          body: { bookCode, chapters, completed },
        });
        if (res.error || !res.response.ok || !res.data) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível atualizar os capítulos na API.'),
          );
        }
        let nextActivity: BibleActivity | undefined;
        if (isEditingActive) {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: targetPlan.id } },
          });
          nextActivity = actRes.data;
        }
        const updatedPlan = res.data;
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)),
          activity:
            prev.activePlanId === targetPlan.id ? (nextActivity ?? prev.activity) : prev.activity,
        }));
        return;
      }

      const today = todayIso();
      setState((prev) => {
        let added = 0;
        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== targetPlan.id) return plan;

          const nextMap: Record<string, number[]> = { ...plan.completedChapters };
          const set = new Set(nextMap[bookCode] ?? []);
          for (const ch of chapters) {
            if (completed) {
              if (!set.has(ch)) {
                set.add(ch);
                added += 1;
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

        const days = prev.activity?.planId === targetPlan.id ? prev.activity.days : {};
        const activity =
          authMode === 'dev' && isEditingActive && added > 0
            ? localBibleActivity(targetPlan.id, today, {
                ...days,
                [today]: (days[today] ?? 0) + added,
              })
            : prev.activity;

        return { ...prev, plans: nextPlans, activity };
      });
    },
    [activePlan, apiOnline, authMode, client, state.plans],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean, planId?: string) => {
      const total = bookChapterMap.get(bookCode);
      if (!total) return;
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      await toggleChapters(bookCode, chapters, completed, planId);
    },
    [toggleChapters],
  );

  const addBook = useCallback(
    async (input: CreateBookInput) => {
      if (apiOnline) {
        const { data } = await client.POST('/v1/books', { body: input });
        if (data) {
          setState((prev) => ({
            ...prev,
            books: matchesBookFilter(data, booksFilter)
              ? mergeUniqueById([data], prev.books)
              : prev.books,
          }));
          void refreshBooksSummary();
          return;
        }
      }

      const now = new Date().toISOString();
      const newBook: BookItem = {
        id: `mobile-book-${Date.now()}`,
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
      setState((prev) => ({ ...prev, books: [newBook, ...prev.books] }));
    },
    [apiOnline, booksFilter, client, refreshBooksSummary],
  );

  const advancePages = useCallback(
    async (bookId: string, delta: number) => {
      const target = state.books.find((b) => b.id === bookId);
      if (!target) return;

      const nextPage = Math.max(
        0,
        Math.min(target.details.totalPages, target.details.currentPage + delta),
      );
      const nextStatus: BookItem['status'] =
        nextPage >= target.details.totalPages ? 'completed' : 'in_progress';

      if (apiOnline) {
        const { data } = await client.PATCH('/v1/books/{bookId}', {
          params: { path: { bookId } },
          body: { currentPage: nextPage, status: nextStatus },
        });
        if (data) {
          setState((prev) => ({
            ...prev,
            books: matchesBookFilter(data, booksFilter)
              ? prev.books.map((b) => (b.id === bookId ? data : b))
              : prev.books.filter((b) => b.id !== bookId),
          }));
          void refreshBooksSummary();
          return;
        }
      }

      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        books: prev.books.map((book) =>
          book.id === bookId
            ? {
                ...book,
                status: nextStatus,
                details: { ...book.details, currentPage: nextPage },
                finishedAt: nextStatus === 'completed' ? now : null,
                updatedAt: now,
              }
            : book,
        ),
      }));
    },
    [apiOnline, booksFilter, client, refreshBooksSummary, state.books],
  );

  const markCompleted = useCallback(
    async (bookId: string) => {
      const target = state.books.find((b) => b.id === bookId);
      if (!target) return;
      await advancePages(bookId, target.details.totalPages - target.details.currentPage);
    },
    [advancePages, state.books],
  );

  const deleteBook = useCallback(
    async (bookId: string) => {
      if (apiOnline) {
        const res = await client.DELETE('/v1/books/{bookId}', {
          params: { path: { bookId } },
        });
        if (res.error || !res.response.ok) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível excluir o livro na API.'),
          );
        }
      }
      setState((prev) => ({
        ...prev,
        books: prev.books.filter((book) => book.id !== bookId),
      }));
      if (apiOnline) {
        void refreshBooksSummary();
      }
    },
    [apiOnline, client, refreshBooksSummary],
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
    async (input: CreateMediaItemInput) => {
      if (apiOnline) {
        const { data } = await client.POST('/v1/media', { body: input });
        if (data) {
          setState((prev) => ({
            ...prev,
            mediaItems: matchesMediaFilter(data, mediaFilter)
              ? mergeUniqueById([data], prev.mediaItems)
              : prev.mediaItems,
          }));
          return;
        }
      }

      const now = new Date().toISOString();
      const created: MediaItem = {
        id: `mobile-media-${Date.now()}`,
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
      setState((prev) => ({ ...prev, mediaItems: [created, ...prev.mediaItems] }));
    },
    [apiOnline, client, mediaFilter],
  );

  const advanceEpisode = useCallback(
    async (itemId: string) => {
      const target = state.mediaItems.find((m) => m.id === itemId);
      if (!target) return;

      const totalEp = target.details.totalEpisodes ?? 0;
      const currEp = target.details.currentEpisode ?? 0;
      const nextEp = totalEp > 0 ? Math.min(totalEp, currEp + 1) : currEp + 1;
      const nextStatus: MediaItem['status'] =
        totalEp > 0 && nextEp >= totalEp ? 'completed' : 'in_progress';

      if (apiOnline) {
        const { data } = await client.PATCH('/v1/media/{itemId}', {
          params: { path: { itemId } },
          body: { currentEpisode: nextEp, status: nextStatus },
        });
        if (data) {
          setState((prev) => ({
            ...prev,
            mediaItems: matchesMediaFilter(data, mediaFilter)
              ? prev.mediaItems.map((m) => (m.id === itemId ? data : m))
              : prev.mediaItems.filter((m) => m.id !== itemId),
          }));
          return;
        }
      }

      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        mediaItems: prev.mediaItems.map((m) =>
          m.id === itemId
            ? {
                ...m,
                status: nextStatus,
                details: { ...m.details, currentEpisode: nextEp },
                updatedAt: now,
              }
            : m,
        ),
      }));
    },
    [apiOnline, client, mediaFilter, state.mediaItems],
  );

  const markMediaCompleted = useCallback(
    async (itemId: string) => {
      const target = state.mediaItems.find((m) => m.id === itemId);
      if (!target) return;
      const totalEp = target.details.totalEpisodes ?? null;

      if (apiOnline) {
        const { data } = await client.PATCH('/v1/media/{itemId}', {
          params: { path: { itemId } },
          body: {
            status: 'completed',
            ...(totalEp !== null ? { currentEpisode: totalEp } : {}),
          },
        });
        if (data) {
          setState((prev) => ({
            ...prev,
            mediaItems: matchesMediaFilter(data, mediaFilter)
              ? prev.mediaItems.map((m) => (m.id === itemId ? data : m))
              : prev.mediaItems.filter((m) => m.id !== itemId),
          }));
          return;
        }
      }

      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        mediaItems: prev.mediaItems.map((m) =>
          m.id === itemId
            ? {
                ...m,
                status: 'completed',
                details: {
                  ...m.details,
                  ...(totalEp !== null ? { currentEpisode: totalEp } : {}),
                },
                updatedAt: now,
              }
            : m,
        ),
      }));
    },
    [apiOnline, client, mediaFilter, state.mediaItems],
  );

  const deleteMediaItem = useCallback(
    async (itemId: string) => {
      if (apiOnline) {
        const res = await client.DELETE('/v1/media/{itemId}', {
          params: { path: { itemId } },
        });
        if (res.error || !res.response.ok) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível remover a mídia na API.'),
          );
        }
      }
      setState((prev) => ({
        ...prev,
        mediaItems: prev.mediaItems.filter((m) => m.id !== itemId),
      }));
    },
    [apiOnline, client],
  );

  const localBooksPage = useMemo(() => {
    if (apiOnline) return null;
    const filtered = state.books.filter((book) => matchesBookFilter(book, booksFilter));
    return paginateAccumulatedLocal(filtered, localBooksPages);
  }, [apiOnline, booksFilter, localBooksPages, state.books]);

  const localMediaPage = useMemo(() => {
    if (apiOnline) return null;
    const filtered = state.mediaItems.filter((item) => matchesMediaFilter(item, mediaFilter));
    return paginateAccumulatedLocal(filtered, localMediaPages);
  }, [apiOnline, localMediaPages, mediaFilter, state.mediaItems]);

  const effectiveBooksSummary = useMemo<BooksSummary | null>(() => {
    if (apiOnline) return booksSummary;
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
  }, [apiOnline, booksSummary, state.books]);

  const visibleBooks = localBooksPage ? localBooksPage.items : state.books;
  const effectiveBooksHasMore = localBooksPage ? localBooksPage.hasMore : booksHasMore;
  const visibleMedia = localMediaPage ? localMediaPage.items : state.mediaItems;
  const effectiveMediaHasMore = localMediaPage ? localMediaPage.hasMore : mediaHasMore;

  const value = useMemo<BookselfContextValue>(
    () => ({
      apiOnline,
      authMode,
      authEmail,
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
      booksError,
      booksFilter,
      booksLoading,
      booksLoadingMore,
      createPlan,
      deleteBook,
      deleteMediaItem,
      deletePlan,
      discoverExternalMedia,
      effectiveBooksHasMore,
      effectiveBooksSummary,
      effectiveMediaHasMore,
      loadMoreBooks,
      loadMoreMedia,
      markCompleted,
      markMediaCompleted,
      mediaError,
      mediaFilter,
      mediaLoading,
      mediaLoadingMore,
      retryBooks,
      retryMedia,
      searchExternalBooks,
      searchExternalMedia,
      setActivePlan,
      setBooksFilter,
      setMediaFilter,
      state.activity,
      state.plans,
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
