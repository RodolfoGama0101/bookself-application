import type { components } from '@bookself/api-client';
import {
  BIBLE_BOOKS,
  type CatalogMediaType,
  type CreateBookInput,
  type CreateMediaItemInput,
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  type MediaSearchSuggestion,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { createMobileApiClient } from './api';
import { getMobileAuthToken, getMobileFirebaseAuth } from './firebase';
import { searchMobileGoogleBooks } from './google-books';
import { discoverMobileExternalMedia, searchMobileExternalMedia } from './media-search';

export type BiblePlan = components['schemas']['BiblePlan'];
export type BookItem = components['schemas']['BookItem'];
export type MediaItem = components['schemas']['MediaItem'];

interface MobileState {
  plans: BiblePlan[];
  activePlanId: string;
  activityDays: Record<string, number>;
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
    activityDays: {
      [today]: 2,
    },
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
  activePlan: BiblePlan | null;
  activityDays: Record<string, number>;
  books: BookItem[];
  mediaItems: MediaItem[];
  toggleChapters: (bookCode: string, chapters: number[], completed: boolean) => Promise<void>;
  toggleWholeBook: (bookCode: string, completed: boolean) => Promise<void>;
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

        const [plansRes, booksRes, mediaRes] = await Promise.all([
          client.GET('/v1/bible/plans'),
          client.GET('/v1/books', { params: { query: { limit: 50 } } }),
          client.GET('/v1/media', { params: { query: { limit: 50 } } }),
        ]);

        if (!active) return;

        let plans = plansRes.data?.items ?? [];
        if (plans.length === 0) {
          const created = await client.POST('/v1/bible/plans', {
            body: { name: 'Leitura Anual', planType: 'sequential' },
          });
          if (created.data) {
            plans = [created.data];
          }
        }

        const firstPlanId = plans[0]?.id ?? '';
        let activityDays: Record<string, number> = {};
        if (firstPlanId) {
          const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
            params: { path: { planId: firstPlanId } },
          });
          activityDays = actRes.data?.days ?? {};
        }

        if (!active) return;
        setState((prev) => ({
          plans: plans.length > 0 ? plans : prev.plans,
          activePlanId: firstPlanId || prev.activePlanId,
          activityDays,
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

  const activePlan = useMemo(
    () => state.plans.find((plan) => plan.id === state.activePlanId) ?? state.plans[0] ?? null,
    [state.activePlanId, state.plans],
  );

  const toggleChapters = useCallback(
    async (bookCode: string, chapters: number[], completed: boolean) => {
      if (!activePlan || chapters.length === 0) return;

      if (apiOnline) {
        const res = await client.PUT('/v1/bible/plans/{planId}/chapters', {
          params: { path: { planId: activePlan.id } },
          body: { bookCode, chapters, completed },
        });
        if (res.error || !res.response.ok || !res.data) {
          throw new Error(
            extractApiErrorMessage(res.error, 'Não foi possível atualizar os capítulos na API.'),
          );
        }
        const actRes = await client.GET('/v1/bible/plans/{planId}/activity', {
          params: { path: { planId: activePlan.id } },
        });
        const updatedPlan = res.data;
        setState((prev) => ({
          ...prev,
          plans: prev.plans.map((p) => (p.id === updatedPlan.id ? updatedPlan : p)),
          activityDays: actRes.data?.days ?? prev.activityDays,
        }));
        return;
      }

      const today = todayIso();
      setState((prev) => {
        let added = 0;
        const nextPlans = prev.plans.map((plan) => {
          if (plan.id !== activePlan.id) return plan;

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
            completedCount >= TOTAL_BIBLE_CHAPTERS ? 'completed' : 'active';

          return {
            ...plan,
            completedChapters: nextMap,
            completedCount,
            status: nextStatus,
            finishedAt: completedCount >= TOTAL_BIBLE_CHAPTERS ? now : null,
            updatedAt: now,
          };
        });

        return {
          ...prev,
          plans: nextPlans,
          activityDays:
            added > 0
              ? { ...prev.activityDays, [today]: (prev.activityDays[today] ?? 0) + added }
              : prev.activityDays,
        };
      });
    },
    [activePlan, apiOnline, client],
  );

  const toggleWholeBook = useCallback(
    async (bookCode: string, completed: boolean) => {
      const total = bookChapterMap.get(bookCode);
      if (!total) return;
      const chapters = Array.from({ length: total }, (_, idx) => idx + 1);
      await toggleChapters(bookCode, chapters, completed);
    },
    [toggleChapters],
  );

  const addBook = useCallback(
    async (input: CreateBookInput) => {
      if (apiOnline) {
        const { data } = await client.POST('/v1/books', { body: input });
        if (data) {
          setState((prev) => ({ ...prev, books: [data, ...prev.books] }));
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
    [apiOnline, client],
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
            books: prev.books.map((b) => (b.id === bookId ? data : b)),
          }));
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
    [apiOnline, client, state.books],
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
    },
    [apiOnline, client],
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
          setState((prev) => ({ ...prev, mediaItems: [data, ...prev.mediaItems] }));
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
    [apiOnline, client],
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
            mediaItems: prev.mediaItems.map((m) => (m.id === itemId ? data : m)),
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
    [apiOnline, client, state.mediaItems],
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
            mediaItems: prev.mediaItems.map((m) => (m.id === itemId ? data : m)),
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
    [apiOnline, client, state.mediaItems],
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

  const value = useMemo<BookselfContextValue>(
    () => ({
      apiOnline,
      authMode,
      authEmail,
      activePlan,
      activityDays: state.activityDays,
      books: state.books,
      mediaItems: state.mediaItems,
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
      authEmail,
      authMode,
      deleteBook,
      deleteMediaItem,
      markCompleted,
      markMediaCompleted,
      searchExternalBooks,
      discoverExternalMedia,
      searchExternalMedia,
      state.activityDays,
      state.books,
      state.mediaItems,
      toggleChapters,
      toggleWholeBook,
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
