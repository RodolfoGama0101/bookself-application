import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  type BiblePlanLike,
  createPendingEntityId,
  enqueueOfflineOperation,
  flushOfflineQueue,
  type OfflineQueueOperation,
} from '@bookself/shared';
import {
  createMemoryAsyncStorage,
  createMobilePersistence,
  getMobileStorageKeys,
} from './storage.ts';

describe('Mobile AsyncStorage persistence', () => {
  it('persists offline books, bible chapters and queue across simulated app restarts and isolates identities', async () => {
    const backingStore = new Map<string, string>();
    const keysA = getMobileStorageKeys('firebase', 'mobile-uid-1');
    const keysB = getMobileStorageKeys('firebase', 'mobile-uid-2');

    const tempBookId = createPendingEntityId('book');
    const persistenceBoot1 = createMobilePersistence(createMemoryAsyncStorage(backingStore));

    await persistenceBoot1.writeLibrary(keysA.libraryKey, {
      plans: [
        {
          id: 'plan-1',
          status: 'active' as const,
          translation: 'ARC',
          startedAt: '2026-12-04T00:00:00Z',
          updatedAt: '2026-12-04T00:00:00Z',
        },
      ],
      activePlanId: 'plan-1',
      activity: null,
      books: [{ id: tempBookId, title: 'Peregrino' }],
      mediaItems: [],
    });

    let queue: OfflineQueueOperation[] = [];
    queue = enqueueOfflineOperation(queue, {
      entityKind: 'book',
      entityId: tempBookId,
      label: 'Adicionar "Peregrino"',
      payload: {
        type: 'book:create',
        tempId: tempBookId,
        input: {
          title: 'Peregrino',
          author: 'John Bunyan',
          totalPages: 300,
          currentPage: 0,
          status: 'in_progress',
          format: 'physical',
          tags: [],
          notes: '',
        },
      },
    }).queue;
    queue = enqueueOfflineOperation(queue, {
      entityKind: 'book',
      entityId: tempBookId,
      label: 'Avançar páginas',
      payload: {
        type: 'book:update',
        bookId: tempBookId,
        patch: { currentPage: 25 },
      },
    }).queue;

    await persistenceBoot1.writeQueue(
      keysA.queueKey,
      queue.map((op, index) => (index === 0 ? { ...op, status: 'syncing' as const } : op)),
    );

    // Simulated cold restart using a fresh persistence instance over the same backing store
    const persistenceBoot2 = createMobilePersistence(createMemoryAsyncStorage(backingStore));
    const emptyFallback = {
      plans: [] as Array<BiblePlanLike & { translation?: string }>,
      activePlanId: null as string | null,
      activity: null,
      books: [] as Array<{ id: string; title: string }>,
      mediaItems: [] as unknown[],
    };

    const loadedA = await persistenceBoot2.readLibrary(
      keysA.libraryKey,
      emptyFallback,
      (plan) => plan,
    );
    const loadedQueueA = await persistenceBoot2.readQueue(keysA.queueKey);

    assert.equal(loadedA.hadPersistedData, true);
    assert.equal(loadedA.snapshot.books.length, 1);
    assert.equal(loadedA.snapshot.books[0]?.id, tempBookId);
    assert.equal(loadedQueueA.length, 2);
    assert.equal(loadedQueueA[0]?.status, 'pending');

    // Account B remains completely isolated
    const loadedB = await persistenceBoot2.readLibrary(
      keysB.libraryKey,
      emptyFallback,
      (plan) => plan,
    );
    const loadedQueueB = await persistenceBoot2.readQueue(keysB.queueKey);
    assert.equal(loadedB.hadPersistedData, false);
    assert.equal(loadedB.snapshot.books.length, 0);
    assert.equal(loadedQueueB.length, 0);

    // Flush restored queue and verify temp ID remapping + queue cleanup
    const flushed = await flushOfflineQueue(loadedQueueA, async (op) => {
      if (op.payload.type === 'book:create') {
        return {
          remappedId: { entityKind: 'book', tempId: op.payload.tempId, serverId: 'srv-book-1' },
        };
      }
      if (op.payload.type === 'book:update') {
        assert.equal(op.payload.bookId, 'srv-book-1');
      }
      return {};
    });

    assert.equal(flushed.syncedCount, 2);
    assert.equal(flushed.queue.length, 0);
    await persistenceBoot2.writeQueue(keysA.queueKey, flushed.queue);
    assert.deepEqual(await persistenceBoot2.readQueue(keysA.queueKey), []);
  });

  it('recovers cleanly from corrupted persisted JSON', async () => {
    const backingStore = new Map<string, string>();
    const keys = getMobileStorageKeys('dev', 'demo-user');
    backingStore.set(keys.libraryKey, 'not-json');
    backingStore.set(keys.queueKey, 'not-json');

    const persistence = createMobilePersistence(createMemoryAsyncStorage(backingStore));
    const fallback = {
      plans: [],
      activePlanId: null,
      activity: null,
      books: [],
      mediaItems: [],
    };
    const lib = await persistence.readLibrary(keys.libraryKey, fallback, (p) => p);
    const queue = await persistence.readQueue(keys.queueKey);

    assert.equal(lib.hadPersistedData, false);
    assert.deepEqual(lib.snapshot, fallback);
    assert.deepEqual(queue, []);
  });

  it('clears signed-out Firebase session data without affecting other accounts', async () => {
    const backingStore = new Map<string, string>();
    const keysA = getMobileStorageKeys('firebase', 'mobile-uid-1');
    const keysB = getMobileStorageKeys('firebase', 'mobile-uid-2');
    const persistence = createMobilePersistence(createMemoryAsyncStorage(backingStore));

    const emptyFallback = {
      plans: [] as Array<BiblePlanLike & { translation?: string }>,
      activePlanId: null as string | null,
      activity: null,
      books: [] as Array<{ id: string; title: string }>,
      mediaItems: [] as unknown[],
    };

    await persistence.writeLibrary(keysA.libraryKey, {
      ...emptyFallback,
      books: [{ id: 'b-1', title: 'Conta A' }],
    });
    await persistence.writeQueue(
      keysA.queueKey,
      enqueueOfflineOperation([], {
        entityKind: 'book',
        entityId: 'b-1',
        label: 'Atualizar Conta A',
        payload: { type: 'book:update', bookId: 'b-1', patch: { currentPage: 10 } },
      }).queue,
    );

    await persistence.writeLibrary(keysB.libraryKey, {
      ...emptyFallback,
      books: [{ id: 'b-2', title: 'Conta B' }],
    });

    await persistence.clearSession(keysA.libraryKey, keysA.queueKey);

    const afterA = await persistence.readLibrary(keysA.libraryKey, emptyFallback, (p) => p);
    const afterQueueA = await persistence.readQueue(keysA.queueKey);
    assert.equal(afterA.hadPersistedData, false);
    assert.equal(afterA.snapshot.books.length, 0);
    assert.deepEqual(afterQueueA, []);

    const afterB = await persistence.readLibrary(keysB.libraryKey, emptyFallback, (p) => p);
    assert.equal(afterB.hadPersistedData, true);
    assert.equal(afterB.snapshot.books[0]?.title, 'Conta B');
  });

  it('persists optional dashboardSummary and recentBooks cleanly', async () => {
    const backingStore = new Map<string, string>();
    const keys = getMobileStorageKeys('firebase', 'mobile-uid-summary');
    const persistence = createMobilePersistence(createMemoryAsyncStorage(backingStore));

    const summarySnapshot = {
      books: { total: 55, planned: 15, inProgress: 3, completed: 37, pagesReadTotal: 8100 },
      media: {
        total: 10,
        movies: 4,
        series: 3,
        planned: 2,
        inProgress: 2,
        completed: 6,
      },
      bible: {
        activePlanId: 'plan-1',
        activePlanName: 'Plano Anual',
        chaptersRead: 30,
        totalChapters: 1189,
        completedBooks: 2,
        oldTestamentChaptersRead: 20,
        newTestamentChaptersRead: 10,
        bookChapterCounts: { GEN: 20, MAT: 10 },
        currentStreakDays: 2,
        longestStreakDays: 4,
        today: '2026-12-05',
        recentDays: { '2026-12-05': 2 },
      },
      updatedAt: '2026-12-05T10:00:00Z',
    };

    await persistence.writeLibrary(keys.libraryKey, {
      plans: [],
      activePlanId: 'plan-1',
      activity: null,
      books: [],
      mediaItems: [],
      dashboardSummary: summarySnapshot,
      recentBooks: [{ id: 'book-1', title: 'Confissões' }],
    });

    const loaded = await persistence.readLibrary(
      keys.libraryKey,
      {
        plans: [] as Array<BiblePlanLike & { translation?: string }>,
        activePlanId: null as string | null,
        activity: null,
        books: [] as Array<{ id: string; title: string }>,
        mediaItems: [] as unknown[],
        dashboardSummary: null as typeof summarySnapshot | null,
        recentBooks: [] as Array<{ id: string; title: string }>,
      },
      (p) => p,
    );

    assert.equal(loaded.snapshot.dashboardSummary?.books.total, 55);
    assert.equal(loaded.snapshot.dashboardSummary?.media.total, 10);
    assert.equal(loaded.snapshot.recentBooks?.length, 1);
  });

  it('reads legacy monolithic snapshots and migrates them to partitioned keys on write', async () => {
    const backingStore = new Map<string, string>();
    const keys = getMobileStorageKeys('firebase', 'mobile-uid-legacy');
    const persistence = createMobilePersistence(createMemoryAsyncStorage(backingStore));

    backingStore.set(
      keys.libraryKey,
      JSON.stringify({
        plans: [
          {
            id: 'legacy-plan',
            status: 'active',
            translation: 'ARC',
            startedAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
        activePlanId: 'legacy-plan',
        activity: null,
        books: [{ id: 'legacy-book', title: 'Legado' }],
        mediaItems: [],
      }),
    );

    const fallback = {
      plans: [] as Array<BiblePlanLike & { translation?: string }>,
      activePlanId: null as string | null,
      activity: null,
      books: [] as Array<{ id: string; title: string }>,
      mediaItems: [] as unknown[],
    };

    const migrated = await persistence.readLibrary(keys.libraryKey, fallback, (p) => p);
    assert.equal(migrated.hadPersistedData, true);
    assert.equal(migrated.snapshot.books[0]?.title, 'Legado');

    await persistence.writeLibrary(keys.libraryKey, migrated.snapshot);
    assert.equal(backingStore.has(keys.libraryKey), false);
    assert.equal(backingStore.has(`${keys.libraryKey}:books`), true);
    assert.equal(backingStore.has(`${keys.libraryKey}:bible`), true);
    assert.equal(backingStore.has(`${keys.libraryKey}:media`), true);
    assert.equal(backingStore.has(`${keys.libraryKey}:reading`), true);
    assert.equal(backingStore.has(`${keys.libraryKey}:collections`), true);
    assert.equal(backingStore.has(`${keys.libraryKey}:meta`), true);

    await persistence.clearSession(keys.libraryKey, keys.queueKey);
    for (const suffix of ['meta', 'books', 'media', 'bible', 'reading', 'collections']) {
      assert.equal(backingStore.has(`${keys.libraryKey}:${suffix}`), false);
    }
  });
});
