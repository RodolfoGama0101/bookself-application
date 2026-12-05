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

export interface PersistedLibrarySnapshot<TPlan, TActivity, TBook, TMedia, TSummary = unknown> {
  plans: TPlan[];
  activePlanId: string | null;
  activity: TActivity | null;
  books: TBook[];
  mediaItems: TMedia[];
  dashboardSummary?: TSummary | null;
  recentBooks?: TBook[];
}

export function readPersistedLibrary<
  TPlan extends BiblePlanLike & { translation?: string },
  TActivity,
  TBook,
  TMedia,
  TSummary = unknown,
>(
  storage: StorageLike | null | undefined,
  libraryKey: string,
  fallback: PersistedLibrarySnapshot<TPlan, TActivity, TBook, TMedia, TSummary>,
  normalizePlan: (plan: TPlan) => TPlan,
  legacyActivityFallback?: (
    activePlanId: string | null,
    activityDays: Record<string, number>,
  ) => TActivity | null,
): PersistedLibrarySnapshot<TPlan, TActivity, TBook, TMedia, TSummary> {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(libraryKey);
    if (!raw) return fallback;

    const parsed = JSON.parse(raw) as
      | (Partial<PersistedLibrarySnapshot<TPlan, TActivity, TBook, TMedia, TSummary>> & {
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

export function writePersistedLibrary<TPlan, TActivity, TBook, TMedia, TSummary = unknown>(
  storage: StorageLike | null | undefined,
  libraryKey: string,
  state: PersistedLibrarySnapshot<TPlan, TActivity, TBook, TMedia, TSummary>,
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
