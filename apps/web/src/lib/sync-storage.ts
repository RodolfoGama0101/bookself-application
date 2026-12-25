import {
  type BiblePlanLike,
  buildIdentityStorageKeys,
  type OfflineQueueOperation,
  parsePersistedQueue,
  resolveActiveBiblePlanId,
} from '@bookself/shared';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface PersistedLibrarySnapshot<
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

export function readPersistedLibrary<
  TPlan extends BiblePlanLike & { translation?: string },
  TActivity,
  TBook,
  TMedia,
  TSummary = unknown,
  TCollection = unknown,
  TReadingSession = unknown,
  TReadingGoal = unknown,
>(
  storage: StorageLike | null | undefined,
  libraryKey: string,
  fallback: PersistedLibrarySnapshot<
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
  legacyActivityFallback?: (
    activePlanId: string | null,
    activityDays: Record<string, number>,
  ) => TActivity | null,
): PersistedLibrarySnapshot<
  TPlan,
  TActivity,
  TBook,
  TMedia,
  TSummary,
  TCollection,
  TReadingSession,
  TReadingGoal
> {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(libraryKey);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as
      | (Partial<
          PersistedLibrarySnapshot<
            TPlan,
            TActivity,
            TBook,
            TMedia,
            TSummary,
            TCollection,
            TReadingSession,
            TReadingGoal
          >
        > & {
          activityDays?: Record<string, number>;
        })
      | null;
    if (!parsed || !Array.isArray(parsed.plans) || !Array.isArray(parsed.books)) {
      return fallback;
    }

    const normalizedPlans = parsed.plans.map(normalizePlan);
    const activePlanId = resolveActiveBiblePlanId(normalizedPlans, parsed.activePlanId);

    return {
      plans: normalizedPlans,
      activePlanId,
      activity:
        parsed.activity ??
        (parsed.activityDays && legacyActivityFallback
          ? legacyActivityFallback(activePlanId, parsed.activityDays)
          : null),
      books: parsed.books,
      mediaItems: Array.isArray(parsed.mediaItems) ? parsed.mediaItems : fallback.mediaItems,
      collections: Array.isArray(parsed.collections)
        ? parsed.collections
        : (fallback.collections ?? []),
      readingSessions: Array.isArray(parsed.readingSessions)
        ? parsed.readingSessions
        : (fallback.readingSessions ?? []),
      readingGoal:
        parsed.readingGoal !== undefined ? parsed.readingGoal : (fallback.readingGoal ?? null),
      dashboardSummary:
        parsed.dashboardSummary !== undefined
          ? parsed.dashboardSummary
          : (fallback.dashboardSummary ?? null),
      recentBooks: Array.isArray(parsed.recentBooks)
        ? parsed.recentBooks
        : (fallback.recentBooks ?? []),
    };
  } catch {
    return fallback;
  }
}

export function writePersistedLibrary<
  TPlan,
  TActivity,
  TBook,
  TMedia,
  TSummary = unknown,
  TCollection = unknown,
  TReadingSession = unknown,
  TReadingGoal = unknown,
>(
  storage: StorageLike | null | undefined,
  libraryKey: string,
  state: PersistedLibrarySnapshot<
    TPlan,
    TActivity,
    TBook,
    TMedia,
    TSummary,
    TCollection,
    TReadingSession,
    TReadingGoal
  >,
): void {
  if (!storage) return;
  try {
    storage.setItem(libraryKey, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function readPersistedQueue(
  storage: StorageLike | null | undefined,
  queueKey: string,
): OfflineQueueOperation[] {
  if (!storage) return [];
  try {
    return parsePersistedQueue(storage.getItem(queueKey));
  } catch {
    return [];
  }
}

export function writePersistedQueue(
  storage: StorageLike | null | undefined,
  queueKey: string,
  queue: readonly OfflineQueueOperation[],
): void {
  if (!storage) return;
  try {
    if (queue.length === 0 && storage.removeItem) {
      storage.removeItem(queueKey);
      return;
    }
    storage.setItem(queueKey, JSON.stringify(queue));
  } catch {
    // Ignore storage quota errors
  }
}

export function getWebStorageKeys(authMode: string, identity: string) {
  return buildIdentityStorageKeys('web', authMode, identity);
}

export function clearPersistedSession(
  storage: StorageLike | null | undefined,
  libraryKey: string,
  queueKey: string,
): void {
  if (!storage) return;
  try {
    if (storage.removeItem) {
      storage.removeItem(libraryKey);
      storage.removeItem(queueKey);
    } else {
      storage.setItem(libraryKey, '');
      storage.setItem(queueKey, '');
    }
  } catch {
    // Ignore storage removal errors
  }
}

export const FOCUS_TIMER_STORAGE_PREFIX = 'bookself.reading.focusTimer.v1';

export function getFocusTimerStorageKey(uid?: string | null): string {
  const trimmed = typeof uid === 'string' ? uid.trim() : '';
  return trimmed ? `${FOCUS_TIMER_STORAGE_PREFIX}:${trimmed}` : FOCUS_TIMER_STORAGE_PREFIX;
}

export function clearAllFocusTimerStorage(
  storage: Pick<Storage, 'length' | 'key' | 'removeItem'> | null | undefined,
): void {
  if (!storage) return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (
        key === FOCUS_TIMER_STORAGE_PREFIX ||
        (key !== null && key.startsWith(`${FOCUS_TIMER_STORAGE_PREFIX}:`))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage removal errors
  }
}
