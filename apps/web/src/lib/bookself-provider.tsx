'use client';

import type { components } from '@bookself/api-client';
import {
  BIBLE_BOOKS,
  type BookFormat,
  type CatalogMediaType,
  type CreateBiblePlanInput,
  type CreateBookInput,
  type CreateMediaItemInput,
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  localBibleActivity,
  type MediaSearchSuggestion,
  type MediaStatus,
  resolveActiveBiblePlanId,
  selectFallbackActiveBiblePlan,
  TOTAL_BIBLE_CHAPTERS,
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

type BibleActivity = components['schemas']['BibleActivityResponse'];

export type BiblePlan = components['schemas']['BiblePlan'];
export type BookItem = components['schemas']['BookItem'];
export type MediaItem = components['schemas']['MediaItem'];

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

interface BookselfContextValue {
  apiOnline: boolean | null;
  plans: BiblePlan[];
  activePlan: BiblePlan | null;
  activePlanId: string | null;
  activity: BibleActivity | null;
  books: BookItem[];
  mediaItems: MediaItem[];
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
  ) => Promise<void>;
  deleteBook: (bookId: string) => Promise<void>;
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
  addMediaItem: (input: CreateMediaItemInput) => Promise<void>;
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
  ) => Promise<void>;
  deleteMediaItem: (itemId: string) => Promise<void>;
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
  const storageKey = `bookself.web.v2:${authMode}:${identity ?? ''}`;

  return (
    <SessionLibrary
      key={storageKey}
      storageKey={storageKey}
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
  storageKey,
  authMode,
  getToken,
}: Readonly<{
  children: React.ReactNode;
  storageKey: string;
  authMode: AuthMode;
  getToken: () => Promise<string | null>;
}>) {
  const apiConfigured = isApiConfigured();
  const [state, setState] = useState<PersistedState>(EMPTY_LIBRARY);
  const [hydrated, setHydrated] = useState(false);
  const [apiOnline, setApiOnline] = useState<boolean | null>(
    authMode === 'demo' || !apiConfigured ? false : null,
  );
  const session = useRef<AbortController | null>(null);

  const client = useMemo(() => createWebApiClient(getToken), [getToken]);

  useLayoutEffect(() => {
    const controller = new AbortController();
    session.current = controller;
    return () => controller.abort();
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
    let nextState = initial;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as
          (Partial<PersistedState> & { activityDays?: Record<string, number> }) | null;
        if (parsed && Array.isArray(parsed.plans) && Array.isArray(parsed.books)) {
          const normalizedPlans = parsed.plans.map((plan) => ({
            ...plan,
            translation: plan.translation ?? 'ARC',
          }));
          const activePlanId = resolveActiveBiblePlanId(normalizedPlans, parsed.activePlanId);
          nextState = {
            plans: normalizedPlans,
            activePlanId,
            activity:
              parsed.activity ??
              (authMode === 'demo' && activePlanId && parsed.activityDays
                ? localBibleActivity(activePlanId, todayIso(), parsed.activityDays)
                : null),
            books: parsed.books,
            mediaItems: Array.isArray(parsed.mediaItems) ? parsed.mediaItems : initial.mediaItems,
          };
        }
      }
    } catch {
      // Ignora estado local corrompido
    }
    setState(nextState);
    setHydrated(true);
  }, [authMode, storageKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignora erro de quota do localStorage
    }
  }, [hydrated, state, storageKey]);

  useEffect(() => {
    const signal = session.current?.signal;
    if (authMode === 'demo' || !apiConfigured || !hydrated || !signal) return;
    const requestSignal = signal;

    async function syncFromApi() {
      try {
        const { data: health } = await client.GET('/health', { signal: requestSignal });
        if (requestSignal.aborted) return;

        const isOnline = health?.status === 'ok';
        setApiOnline(isOnline);
        if (!isOnline) return;

        const [plansRes, booksRes, mediaRes] = await Promise.all([
          client.GET('/v1/bible/plans', { signal: requestSignal }),
          client.GET('/v1/books', { params: { query: { limit: 50 } }, signal: requestSignal }),
          client.GET('/v1/media', { params: { query: { limit: 50 } }, signal: requestSignal }),
        ]);

        if (requestSignal.aborted) return;

        const loadedPlans = plansRes.data?.items;
        const resolvedActivePlanId = loadedPlans
          ? resolveActiveBiblePlanId(loadedPlans, plansRes.data?.activePlanId)
          : null;

        let loadedActivity: BibleActivity | undefined;
        if (resolvedActivePlanId) {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: resolvedActivePlanId } },
            signal: requestSignal,
          });
          loadedActivity = actRes.data;
        }

        if (requestSignal.aborted) return;

        setState((prev) => ({
          plans: loadedPlans ?? prev.plans,
          activePlanId: loadedPlans ? resolvedActivePlanId : prev.activePlanId,
          activity: loadedPlans
            ? (loadedActivity ??
              (resolvedActivePlanId === prev.activePlanId ? prev.activity : null))
            : prev.activity,
          books: booksRes.data?.items ?? prev.books,
          mediaItems: mediaRes.data?.items ?? prev.mediaItems,
        }));
      } catch {
        if (requestSignal.aborted) return;
        setApiOnline(false);
      }
    }

    void syncFromApi();
  }, [apiConfigured, authMode, client, hydrated]);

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
        const result = await requestForSession((signal) =>
          client.PUT('/v1/bible/active-plan', { body: { planId }, signal }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível definir o plano ativo na API.'),
          );
        }
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
            signal,
          }),
        );
        if (!actRes) return;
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
    [apiOnline, client, requestForSession, state.plans],
  );

  const createPlan = useCallback(
    async (input: CreateBiblePlanInput): Promise<BiblePlan | null> => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.POST('/v1/bible/plans', { body: input, signal }),
        );
        if (!result) return null;
        if (result.error || !result.response.ok || !result.data) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível criar o plano de leitura.'),
          );
        }
        const created = result.data;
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
    [apiOnline, client, requestForSession],
  );

  const archivePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;
      let updatedPlan: BiblePlan | undefined;

      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/bible/plans/{planId}', {
            params: { path: { planId } },
            body: { status: 'archived' },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok || !result.data) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível arquivar o plano de leitura.'),
          );
        }
        updatedPlan = result.data;
      }

      const fallback = wasActive
        ? selectFallbackActiveBiblePlan(
            state.plans.map((p) => (p.id === planId && updatedPlan ? updatedPlan : p)),
            planId,
          )
        : null;

      let fallbackActivity: BibleActivity | null = null;
      if (apiOnline && fallback) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        if (!actRes) return;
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
    [activePlan?.id, apiOnline, client, requestForSession, state.plans],
  );

  const unarchivePlan = useCallback(
    async (planId: string) => {
      const willPromote = activePlan === null;
      let updatedPlan: BiblePlan | undefined;

      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/bible/plans/{planId}', {
            params: { path: { planId } },
            body: { status: 'active' },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok || !result.data) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível restaurar o plano de leitura.'),
          );
        }
        updatedPlan = result.data;
      }

      let promotedActivity: BibleActivity | null = null;
      if (apiOnline && willPromote) {
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId } },
            signal,
          }),
        );
        if (!actRes) return;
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
    [activePlan, apiOnline, client, requestForSession],
  );

  const deletePlan = useCallback(
    async (planId: string) => {
      const wasActive = activePlan?.id === planId;

      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/bible/plans/{planId}', { params: { path: { planId } }, signal }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível excluir o plano de leitura.'),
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
        const actRes = await requestForSession((signal) =>
          client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: fallback.id } },
            signal,
          }),
        );
        if (!actRes) return;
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
    [activePlan?.id, apiOnline, client, requestForSession, state.plans],
  );

  const toggleChapters = useCallback(
    async (bookCode: string, chapters: number[], completed: boolean, planId?: string) => {
      const targetPlan = (planId ? state.plans.find((p) => p.id === planId) : activePlan) ?? null;
      if (!targetPlan || chapters.length === 0) return;

      const isEditingActive = targetPlan.id === activePlan?.id && targetPlan.status !== 'archived';

      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.PUT('/v1/bible/plans/{planId}/chapters', {
            params: { path: { planId: targetPlan.id } },
            body: { bookCode, chapters, completed },
            signal,
          }),
        );
        if (!result) return;
        if (result.error || !result.response.ok || !result.data) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível atualizar os capítulos na API.'),
          );
        }
        const { data } = result;
        let nextActivity: BibleActivity | undefined;
        if (isEditingActive) {
          const actRes = await requestForSession((signal) =>
            client.GET('/v1/bible/plans/{planId}/activity', {
              params: { path: { planId: targetPlan.id } },
              signal,
            }),
          );
          if (!actRes) return;
          nextActivity = actRes.data;
        }
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === data.id ? data : p)),
          activity:
            prev.activePlanId === targetPlan.id ? (nextActivity ?? prev.activity) : prev.activity,
        }));
        return;
      }

      const today = todayIso();
      setState((prev) => {
        let addedCount = 0;
        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== targetPlan.id) return plan;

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

        const days = prev.activity?.planId === targetPlan.id ? prev.activity.days : {};
        const activity =
          authMode === 'demo' && isEditingActive && addedCount > 0
            ? localBibleActivity(targetPlan.id, today, {
                ...days,
                [today]: (days[today] ?? 0) + addedCount,
              })
            : prev.activity;

        return { ...prev, plans: nextPlans, activity };
      });
    },
    [activePlan, apiOnline, authMode, client, requestForSession, state.plans],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean, planId?: string) => {
      const total = bookChapterCountMap.get(bookCode);
      if (!total) return;
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      await toggleChapters(bookCode, chapters, completed, planId);
    },
    [toggleChapters],
  );

  const addBook = useCallback(
    async (input: CreateBookInput) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.POST('/v1/books', { body: input, signal }),
        );
        if (!result) return;
        const { data } = result;
        if (data) {
          setState((prev) => ({ ...prev, books: [data, ...prev.books] }));
          return;
        }
      }

      const now = new Date().toISOString();
      const newBook: BookItem = {
        id: `local-book-${Date.now()}`,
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
    [apiOnline, client, requestForSession],
  );

  const updateBook = useCallback(
    async (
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
    ) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/books/{bookId}', { params: { path: { bookId } }, body: patch, signal }),
        );
        if (!result) return;
        const { data } = result;
        if (data) {
          setState((prev) => ({
            ...prev,
            books: prev.books.map((book) => (book.id === bookId ? data : book)),
          }));
          return;
        }
      }

      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        books: prev.books.map((book) => {
          if (book.id !== bookId) return book;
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
        }),
      }));
    },
    [apiOnline, client, requestForSession],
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

  const deleteBook = useCallback(
    async (bookId: string) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/books/{bookId}', { params: { path: { bookId } }, signal }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível excluir o livro na API.'),
          );
        }
      }
      setState((prev) => ({
        ...prev,
        books: prev.books.filter((book) => book.id !== bookId),
      }));
    },
    [apiOnline, client, requestForSession],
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
    async (input: CreateMediaItemInput) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.POST('/v1/media', { body: input, signal }),
        );
        if (!result) return;
        const { data } = result;
        if (data) {
          setState((prev) => ({ ...prev, mediaItems: [data, ...prev.mediaItems] }));
          return;
        }
      }

      const now = new Date().toISOString();
      const created: MediaItem = {
        id: `local-media-${Date.now()}`,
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
    [apiOnline, client, requestForSession],
  );

  const updateMediaItem = useCallback(
    async (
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
    ) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.PATCH('/v1/media/{itemId}', { params: { path: { itemId } }, body: patch, signal }),
        );
        if (!result) return;
        const { data } = result;
        if (data) {
          setState((prev) => ({
            ...prev,
            mediaItems: prev.mediaItems.map((item) => (item.id === itemId ? data : item)),
          }));
          return;
        }
      }

      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        mediaItems: prev.mediaItems.map((item) => {
          if (item.id !== itemId) return item;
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
              releaseYear:
                patch.releaseYear !== undefined ? patch.releaseYear : item.details.releaseYear,
              runtimeMinutes:
                patch.runtimeMinutes !== undefined
                  ? patch.runtimeMinutes
                  : item.details.runtimeMinutes,
              totalEpisodes: totalEp,
              currentEpisode: nextEp,
              album: patch.album !== undefined ? patch.album : item.details.album,
              totalTracks:
                patch.totalTracks !== undefined ? patch.totalTracks : item.details.totalTracks,
            },
            updatedAt: now,
          };
        }),
      }));
    },
    [apiOnline, client, requestForSession],
  );

  const deleteMediaItem = useCallback(
    async (itemId: string) => {
      if (apiOnline) {
        const result = await requestForSession((signal) =>
          client.DELETE('/v1/media/{itemId}', { params: { path: { itemId } }, signal }),
        );
        if (!result) return;
        if (result.error || !result.response.ok) {
          throw new Error(
            extractApiErrorMessage(result.error, 'Não foi possível remover a mídia na API.'),
          );
        }
      }
      setState((prev) => ({
        ...prev,
        mediaItems: prev.mediaItems.filter((item) => item.id !== itemId),
      }));
    },
    [apiOnline, client, requestForSession],
  );

  const value = useMemo<BookselfContextValue>(
    () => ({
      apiOnline,
      plans: state.plans,
      activePlan,
      activePlanId: activePlan?.id ?? null,
      activity: state.activity?.planId === activePlan?.id ? state.activity : null,
      books: state.books,
      mediaItems: state.mediaItems,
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
      createPlan,
      deleteBook,
      deleteMediaItem,
      deletePlan,
      searchExternalBooks,
      discoverExternalMediaItems,
      searchExternalMediaItems,
      setActivePlan,
      state.activity,
      state.books,
      state.mediaItems,
      state.plans,
      toggleChapters,
      toggleWholeBook,
      unarchivePlan,
      updateBook,
      updateMediaItem,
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
