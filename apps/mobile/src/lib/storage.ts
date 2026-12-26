import {
  type BiblePlanLike,
  buildIdentityStorageKeys,
  type OfflineQueueOperation,
  parsePersistedQueue,
  resolveActiveBiblePlanId,
} from '@bookself/shared';

export interface AsyncKeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface MobileLibrarySnapshot<
  TPlan,
  TActivity,
  TBook,
  TMedia,
  TSummary = unknown,
  TCollection = unknown,
  TReadingSession = unknown,
  TReadingGoal = unknown,
> {
  plans: TPlan[];
  activePlanId: string | null;
  activity: TActivity | null;
  books: TBook[];
  mediaItems: TMedia[];
  collections?: TCollection[];
  readingSessions?: TReadingSession[];
  readingGoal?: TReadingGoal | null;
  dashboardSummary?: TSummary | null;
  recentBooks?: TBook[];
}

export function createMemoryAsyncStorage(
  backingStore: Map<string, string> = new Map<string, string>(),
): AsyncKeyValueStorage {
  return {
    async getItem(key) {
      return backingStore.get(key) ?? null;
    },
    async setItem(key, value) {
      backingStore.set(key, value);
    },
    async removeItem(key) {
      backingStore.delete(key);
    },
  };
}

export function createWebLocalAsyncStorage(): AsyncKeyValueStorage {
  return {
    async getItem(key) {
      try {
        const ls = (globalThis as { localStorage?: Storage }).localStorage;
        return ls?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    async setItem(key, value) {
      try {
        const ls = (globalThis as { localStorage?: Storage }).localStorage;
        ls?.setItem(key, value);
      } catch {
        // Ignore storage errors
      }
    },
    async removeItem(key) {
      try {
        const ls = (globalThis as { localStorage?: Storage }).localStorage;
        ls?.removeItem(key);
      } catch {
        // Ignore storage errors
      }
    },
  };
}

export function getMobileStorageKeys(authMode: string, identity: string) {
  return buildIdentityStorageKeys('mobile', authMode, identity);
}

const PARTITION_SUFFIXES = ['meta', 'books', 'media', 'bible', 'reading', 'collections'] as const;

export function getMobilePartitionKeys(libraryKey: string) {
  return {
    meta: `${libraryKey}:meta`,
    books: `${libraryKey}:books`,
    media: `${libraryKey}:media`,
    bible: `${libraryKey}:bible`,
    reading: `${libraryKey}:reading`,
    collections: `${libraryKey}:collections`,
  };
}

export function createMobilePersistence(storage: AsyncKeyValueStorage) {
  return {
    async readLibrary<
      TPlan extends BiblePlanLike & { translation?: string },
      TActivity,
      TBook,
      TMedia,
      TSummary = unknown,
      TCollection = unknown,
      TReadingSession = unknown,
      TReadingGoal = unknown,
    >(
      libraryKey: string,
      fallback: MobileLibrarySnapshot<
        TPlan,
        TActivity,
        TBook,
        TMedia,
        TSummary,
        TCollection,
        TReadingSession,
        TReadingGoal
      >,
      normalizePlan: (plan: TPlan) => TPlan,
    ): Promise<{
      snapshot: MobileLibrarySnapshot<
        TPlan,
        TActivity,
        TBook,
        TMedia,
        TSummary,
        TCollection,
        TReadingSession,
        TReadingGoal
      >;
      hadPersistedData: boolean;
    }> {
      try {
        const pKeys = getMobilePartitionKeys(libraryKey);
        const [metaRaw, booksRaw, mediaRaw, bibleRaw, readingRaw, collectionsRaw] =
          await Promise.all([
            storage.getItem(pKeys.meta),
            storage.getItem(pKeys.books),
            storage.getItem(pKeys.media),
            storage.getItem(pKeys.bible),
            storage.getItem(pKeys.reading),
            storage.getItem(pKeys.collections),
          ]);

        if (metaRaw || booksRaw || bibleRaw) {
          const meta = metaRaw
            ? (JSON.parse(metaRaw) as {
                dashboardSummary?: TSummary | null;
                recentBooks?: TBook[];
              } | null)
            : null;
          const books = booksRaw ? (JSON.parse(booksRaw) as unknown) : [];
          const mediaItems = mediaRaw ? (JSON.parse(mediaRaw) as unknown) : [];
          const bible = bibleRaw
            ? (JSON.parse(bibleRaw) as {
                plans?: TPlan[];
                activePlanId?: string | null;
                activity?: TActivity | null;
              } | null)
            : null;
          const reading = readingRaw
            ? (JSON.parse(readingRaw) as {
                readingSessions?: TReadingSession[];
                readingGoal?: TReadingGoal | null;
              } | null)
            : null;
          const collections = collectionsRaw ? (JSON.parse(collectionsRaw) as unknown) : [];

          if (!Array.isArray(books) || !Array.isArray(bible?.plans ?? [])) {
            return { snapshot: fallback, hadPersistedData: false };
          }
          const normalizedPlans = Array.isArray(bible?.plans)
            ? bible.plans.map(normalizePlan)
            : fallback.plans;
          const activePlanId = resolveActiveBiblePlanId(normalizedPlans, bible?.activePlanId);
          return {
            snapshot: {
              plans: normalizedPlans,
              activePlanId,
              activity: bible?.activity ?? null,
              books: books as TBook[],
              mediaItems: Array.isArray(mediaItems)
                ? (mediaItems as TMedia[])
                : fallback.mediaItems,
              collections: Array.isArray(collections)
                ? (collections as TCollection[])
                : (fallback.collections ?? []),
              readingSessions: Array.isArray(reading?.readingSessions)
                ? reading.readingSessions
                : (fallback.readingSessions ?? []),
              readingGoal:
                reading?.readingGoal !== undefined
                  ? reading.readingGoal
                  : (fallback.readingGoal ?? null),
              dashboardSummary:
                meta?.dashboardSummary !== undefined
                  ? meta.dashboardSummary
                  : (fallback.dashboardSummary ?? null),
              recentBooks: Array.isArray(meta?.recentBooks)
                ? meta.recentBooks
                : (fallback.recentBooks ?? []),
            },
            hadPersistedData: true,
          };
        }

        // Legacy monolithic snapshot fallback for seamless upgrade.
        const raw = await storage.getItem(libraryKey);
        if (!raw) {
          return { snapshot: fallback, hadPersistedData: false };
        }
        const parsed = JSON.parse(raw) as Partial<
          MobileLibrarySnapshot<
            TPlan,
            TActivity,
            TBook,
            TMedia,
            TSummary,
            TCollection,
            TReadingSession,
            TReadingGoal
          >
        > | null;
        if (!parsed || !Array.isArray(parsed.plans) || !Array.isArray(parsed.books)) {
          return { snapshot: fallback, hadPersistedData: false };
        }

        const normalizedPlans = parsed.plans.map(normalizePlan);
        const activePlanId = resolveActiveBiblePlanId(normalizedPlans, parsed.activePlanId);
        return {
          snapshot: {
            plans: normalizedPlans,
            activePlanId,
            activity: parsed.activity ?? null,
            books: parsed.books,
            mediaItems: Array.isArray(parsed.mediaItems) ? parsed.mediaItems : fallback.mediaItems,
            collections: Array.isArray(parsed.collections)
              ? parsed.collections
              : (fallback.collections ?? []),
            readingSessions: Array.isArray(parsed.readingSessions)
              ? parsed.readingSessions
              : (fallback.readingSessions ?? []),
            readingGoal:
              parsed.readingGoal !== undefined
                ? parsed.readingGoal
                : (fallback.readingGoal ?? null),
            dashboardSummary:
              parsed.dashboardSummary !== undefined
                ? parsed.dashboardSummary
                : (fallback.dashboardSummary ?? null),
            recentBooks: Array.isArray(parsed.recentBooks)
              ? parsed.recentBooks
              : (fallback.recentBooks ?? []),
          },
          hadPersistedData: true,
        };
      } catch {
        return { snapshot: fallback, hadPersistedData: false };
      }
    },

    async writeLibrary<
      TPlan,
      TActivity,
      TBook,
      TMedia,
      TSummary = unknown,
      TCollection = unknown,
      TReadingSession = unknown,
      TReadingGoal = unknown,
    >(
      libraryKey: string,
      snapshot: MobileLibrarySnapshot<
        TPlan,
        TActivity,
        TBook,
        TMedia,
        TSummary,
        TCollection,
        TReadingSession,
        TReadingGoal
      >,
    ): Promise<void> {
      try {
        const pKeys = getMobilePartitionKeys(libraryKey);
        await Promise.all([
          storage.setItem(
            pKeys.meta,
            JSON.stringify({
              dashboardSummary: snapshot.dashboardSummary ?? null,
              recentBooks: snapshot.recentBooks ?? [],
            }),
          ),
          storage.setItem(pKeys.books, JSON.stringify(snapshot.books)),
          storage.setItem(pKeys.media, JSON.stringify(snapshot.mediaItems)),
          storage.setItem(
            pKeys.bible,
            JSON.stringify({
              plans: snapshot.plans,
              activePlanId: snapshot.activePlanId,
              activity: snapshot.activity,
            }),
          ),
          storage.setItem(
            pKeys.reading,
            JSON.stringify({
              readingSessions: snapshot.readingSessions ?? [],
              readingGoal: snapshot.readingGoal ?? null,
            }),
          ),
          storage.setItem(pKeys.collections, JSON.stringify(snapshot.collections ?? [])),
          storage.removeItem(libraryKey),
        ]);
      } catch {
        // Ignore persistence errors
      }
    },

    async readQueue(queueKey: string): Promise<OfflineQueueOperation[]> {
      try {
        return parsePersistedQueue(await storage.getItem(queueKey));
      } catch {
        return [];
      }
    },

    async writeQueue(queueKey: string, queue: readonly OfflineQueueOperation[]): Promise<void> {
      try {
        if (queue.length === 0) {
          await storage.removeItem(queueKey);
          return;
        }
        await storage.setItem(queueKey, JSON.stringify(queue));
      } catch {
        // Ignore persistence errors
      }
    },

    async clearSession(libraryKey: string, queueKey: string): Promise<void> {
      try {
        await Promise.all([
          storage.removeItem(libraryKey),
          storage.removeItem(queueKey),
          ...PARTITION_SUFFIXES.map((suffix) => storage.removeItem(`${libraryKey}:${suffix}`)),
        ]);
      } catch {
        // Ignore persistence errors
      }
    },
  };
}
