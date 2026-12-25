import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type BiblePlanLike,
  createPendingEntityId,
  enqueueOfflineOperation,
  type OfflineQueueOperation,
} from '@bookself/shared';
import {
  clearAllFocusTimerStorage,
  clearPersistedSession,
  FOCUS_TIMER_STORAGE_PREFIX,
  getFocusTimerStorageKey,
  getWebStorageKeys,
  readPersistedLibrary,
  readPersistedQueue,
  type StorageLike,
  writePersistedLibrary,
  writePersistedQueue,
} from './sync-storage.ts';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem(key) {
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

describe('Web sync storage', () => {
  it('isolates library snapshots and offline queues across accounts and survives reload', () => {
    const storage = createMemoryStorage();
    const keysA = getWebStorageKeys('firebase', 'user-a');
    const keysB = getWebStorageKeys('firebase', 'user-b');
    const keysDev = getWebStorageKeys('dev', 'dev-user');

    const tempBookId = createPendingEntityId('book');
    const snapshotA = {
      plans: [
        {
          id: 'plan-a',
          status: 'active' as const,
          translation: 'ARC',
          startedAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        },
      ],
      activePlanId: 'plan-a',
      activity: null,
      books: [{ id: tempBookId, title: 'Livro A' }],
      mediaItems: [],
    };
    writePersistedLibrary(storage, keysA.libraryKey, snapshotA);

    const queueResult = enqueueOfflineOperation([] as OfflineQueueOperation[], {
      entityKind: 'book',
      entityId: tempBookId,
      label: 'Criar Livro A',
      payload: {
        type: 'book:create',
        tempId: tempBookId,
        input: {
          title: 'Livro A',
          author: 'Autor A',
          totalPages: 200,
          currentPage: 0,
          status: 'planned',
          format: 'physical',
          tags: [],
          notes: '',
        },
      },
    });
    writePersistedQueue(
      storage,
      keysA.queueKey,
      queueResult.queue.map((op) => ({ ...op, status: 'syncing' as const })),
    );

    const emptyFallback = {
      plans: [] as Array<BiblePlanLike & { translation?: string }>,
      activePlanId: null as string | null,
      activity: null,
      books: [] as Array<{ id: string; title: string }>,
      mediaItems: [] as unknown[],
    };

    const reloadedA = readPersistedLibrary(
      storage,
      keysA.libraryKey,
      emptyFallback,
      (plan) => plan,
    );
    const reloadedQueueA = readPersistedQueue(storage, keysA.queueKey);
    assert.equal(reloadedA.books.length, 1);
    assert.equal(reloadedA.books[0]?.id, tempBookId);
    assert.equal(reloadedQueueA.length, 1);
    assert.equal(reloadedQueueA[0]?.status, 'pending');

    const reloadedB = readPersistedLibrary(
      storage,
      keysB.libraryKey,
      emptyFallback,
      (plan) => plan,
    );
    const reloadedQueueB = readPersistedQueue(storage, keysB.queueKey);
    const reloadedDevQueue = readPersistedQueue(storage, keysDev.queueKey);

    assert.equal(reloadedB.books.length, 0);
    assert.equal(reloadedQueueB.length, 0);
    assert.equal(reloadedDevQueue.length, 0);
  });

  it('recovers gracefully from corrupted storage JSON', () => {
    const storage = createMemoryStorage();
    const keys = getWebStorageKeys('firebase', 'user-x');
    storage.setItem(keys.libraryKey, '{broken-json');
    storage.setItem(keys.queueKey, '{broken-queue');

    const fallback = {
      plans: [],
      activePlanId: null,
      activity: null,
      books: [],
      mediaItems: [],
    };
    const lib = readPersistedLibrary(storage, keys.libraryKey, fallback, (p) => p);
    const queue = readPersistedQueue(storage, keys.queueKey);

    assert.deepEqual(lib, fallback);
    assert.deepEqual(queue, []);
  });

  it('persists optional dashboardSummary and recentBooks cleanly', () => {
    const storage = createMemoryStorage();
    const keys = getWebStorageKeys('firebase', 'user-summary');
    const summarySnapshot = {
      books: { total: 60, planned: 10, inProgress: 2, completed: 48, pagesReadTotal: 9000 },
      media: {
        total: 9,
        movies: 5,
        series: 4,
        planned: 3,
        inProgress: 2,
        completed: 4,
      },
      bible: {
        activePlanId: 'plan-1',
        activePlanName: 'Plano 2026',
        chaptersRead: 25,
        totalChapters: 1189,
        completedBooks: 2,
        oldTestamentChaptersRead: 15,
        newTestamentChaptersRead: 10,
        bookChapterCounts: { GEN: 15, JHN: 10 },
        currentStreakDays: 3,
        longestStreakDays: 5,
        today: '2026-12-05',
        recentDays: { '2026-12-05': 2 },
      },
      updatedAt: '2026-12-05T10:00:00Z',
    };
    writePersistedLibrary(storage, keys.libraryKey, {
      plans: [],
      activePlanId: 'plan-1',
      activity: null,
      books: [],
      mediaItems: [],
      dashboardSummary: summarySnapshot,
      recentBooks: [{ id: 'book-1', title: 'Confissões' }],
      readingSessions: [{ id: 'rsess-1', bookId: 'book-1', amount: 25 }],
      readingGoal: { metric: 'pages', period: 'weekly', target: 100, active: true },
    });

    const loaded = readPersistedLibrary(
      storage,
      keys.libraryKey,
      {
        plans: [] as Array<BiblePlanLike & { translation?: string }>,
        activePlanId: null as string | null,
        activity: null,
        books: [] as Array<{ id: string; title: string }>,
        mediaItems: [] as unknown[],
        readingSessions: [] as Array<{ id: string; bookId: string; amount: number }>,
        readingGoal: null as {
          metric: string;
          period: string;
          target: number;
          active: boolean;
        } | null,
        dashboardSummary: null as typeof summarySnapshot | null,
        recentBooks: [] as Array<{ id: string; title: string }>,
      },
      (plan) => plan,
    );

    assert.equal(loaded.dashboardSummary?.books.total, 60);
    assert.equal(loaded.dashboardSummary?.media.total, 9);
    assert.equal(loaded.recentBooks?.length, 1);
    assert.equal(loaded.readingSessions?.length, 1);
    assert.equal(loaded.readingGoal?.target, 100);
  });

  it('scopes focus timer keys by uid and clears persisted session and focus timer caches', () => {
    const storage = createMemoryStorage();
    const keys = getWebStorageKeys('firebase', 'user-logout');
    storage.setItem(keys.libraryKey, '{"books":[]}');
    storage.setItem(keys.queueKey, '[]');
    storage.setItem('unrelated-key', 'keep-me');

    clearPersistedSession(storage, keys.libraryKey, keys.queueKey);
    assert.equal(storage.getItem(keys.libraryKey), null);
    assert.equal(storage.getItem(keys.queueKey), null);
    assert.equal(storage.getItem('unrelated-key'), 'keep-me');

    assert.equal(getFocusTimerStorageKey(), FOCUS_TIMER_STORAGE_PREFIX);
    assert.equal(getFocusTimerStorageKey('   '), FOCUS_TIMER_STORAGE_PREFIX);
    assert.equal(getFocusTimerStorageKey(' user-1 '), `${FOCUS_TIMER_STORAGE_PREFIX}:user-1`);

    const sessionMap = new Map<string, string>([
      [FOCUS_TIMER_STORAGE_PREFIX, '{"status":"running"}'],
      [`${FOCUS_TIMER_STORAGE_PREFIX}:user-1`, '{"status":"paused"}'],
      [`${FOCUS_TIMER_STORAGE_PREFIX}:user-2`, '{"status":"idle"}'],
      ['other.session.key', 'preserve'],
    ]);
    const sessionStorageMock = {
      get length() {
        return sessionMap.size;
      },
      key(index: number) {
        return Array.from(sessionMap.keys())[index] ?? null;
      },
      removeItem(key: string) {
        sessionMap.delete(key);
      },
    };

    clearAllFocusTimerStorage(sessionStorageMock);
    assert.equal(sessionMap.has(FOCUS_TIMER_STORAGE_PREFIX), false);
    assert.equal(sessionMap.has(`${FOCUS_TIMER_STORAGE_PREFIX}:user-1`), false);
    assert.equal(sessionMap.has(`${FOCUS_TIMER_STORAGE_PREFIX}:user-2`), false);
    assert.equal(sessionMap.get('other.session.key'), 'preserve');
  });
});
