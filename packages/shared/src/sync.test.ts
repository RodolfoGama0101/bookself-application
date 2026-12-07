import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildIdentityStorageKeys,
  classifyHttpError,
  classifyThrownError,
  createInitialQueriesState,
  createPendingEntityId,
  deriveOverallSyncStatus,
  enqueueOfflineOperation,
  flushOfflineQueue,
  generateIdempotencyKey,
  getItemSyncBadgeCopy,
  getItemSyncState,
  isPendingEntityId,
  type OfflineQueueOperation,
  parsePersistedQueue,
  prepareOperationForRetry,
  remapQueueEntityId,
  removeQueueOperation,
  shouldQueueOfflineError,
  SyncMutationError,
} from './sync.ts';

describe('HTTP and thrown error classification', () => {
  it('classifies auth, validation, conflict, 404 update, rate-limit and server errors accurately', () => {
    const authErr = classifyHttpError({
      status: 401,
      error: { code: 'unauthorized', message: 'invalid token' },
      fallbackMessage: 'Erro',
    });
    assert.equal(authErr.kind, 'auth');
    assert.equal(authErr.recoverable, true);
    assert.equal(shouldQueueOfflineError(authErr), false);

    const forbiddenErr = classifyHttpError({ status: 403, fallbackMessage: 'Erro' });
    assert.equal(forbiddenErr.kind, 'auth');

    const validationErr = classifyHttpError({
      status: 400,
      error: { error: { code: 'validation_error', message: 'Título inválido' } },
      fallbackMessage: 'Fallback',
    });
    assert.equal(validationErr.kind, 'validation');
    assert.equal(validationErr.recoverable, false);
    assert.equal(validationErr.message, 'Título inválido');

    const payloadErr = classifyHttpError({ status: 413, fallbackMessage: 'Muito grande' });
    assert.equal(payloadErr.kind, 'validation');
    assert.equal(payloadErr.recoverable, false);

    const conflictErr = classifyHttpError({
      status: 409,
      error: { message: 'Idempotency-Key já usada com outro payload' },
      fallbackMessage: 'Conflito',
    });
    assert.equal(conflictErr.kind, 'conflict');
    assert.equal(conflictErr.recoverable, false);

    const missingOnPatch = classifyHttpError({
      status: 404,
      fallbackMessage: 'Não encontrado',
      isUpdateOrDelete: true,
    });
    assert.equal(missingOnPatch.kind, 'conflict');
    assert.equal(missingOnPatch.recoverable, false);

    const rateErr = classifyHttpError({
      status: 429,
      responseHeaders: new Headers({ 'Retry-After': '15' }),
      fallbackMessage: 'Rate limit',
    });
    assert.equal(rateErr.kind, 'rate_limit');
    assert.equal(rateErr.recoverable, true);
    assert.equal(rateErr.retryAfterSeconds, 15);
    assert.match(rateErr.message, /15s/);

    const unavailableErr = classifyHttpError({ status: 503, fallbackMessage: 'Indisponível' });
    assert.equal(unavailableErr.kind, 'network');
    assert.equal(shouldQueueOfflineError(unavailableErr), true);

    const serverErr = classifyHttpError({ status: 500, fallbackMessage: 'Erro interno' });
    assert.equal(serverErr.kind, 'server');
    assert.equal(serverErr.recoverable, true);
    assert.equal(shouldQueueOfflineError(serverErr), false);
  });

  it('classifies thrown network and firebase token errors', () => {
    const netErr = classifyThrownError(new TypeError('Failed to fetch'), 'Falha');
    assert.equal(netErr.kind, 'network');
    assert.equal(shouldQueueOfflineError(netErr), true);

    const fbErr = classifyThrownError(
      Object.assign(new Error('Token error'), { code: 'auth/user-token-expired' }),
      'Falha',
    );
    assert.equal(fbErr.kind, 'auth');
    assert.equal(shouldQueueOfflineError(fbErr), false);
  });
});

describe('Overall sync summary', () => {
  it('distinguishes healthy API with expired auth or partial query failures', () => {
    const queries = createInitialQueriesState();
    queries.plans.status = 'ready';
    queries.books = {
      status: 'error',
      error: 'Falha ao carregar livros',
      errorKind: 'server',
      fromCache: true,
      lastSyncedAt: null,
    };

    const partial = deriveOverallSyncStatus({
      mode: 'remote',
      connectivity: 'online',
      authState: 'authenticated',
      queries,
      queue: [],
      syncingQueue: false,
    });
    assert.equal(partial.code, 'partial_error');
    assert.equal(partial.tone, 'warning');
    assert.deepEqual(partial.failedQueries, ['books']);

    const expired = deriveOverallSyncStatus({
      mode: 'remote',
      connectivity: 'online',
      authState: 'expired',
      queries,
      queue: [],
      syncingQueue: false,
    });
    assert.equal(expired.code, 'auth_expired');
    assert.equal(expired.tone, 'destructive');

    const demo = deriveOverallSyncStatus({
      mode: 'demo',
      connectivity: 'offline',
      authState: 'local',
      queries,
      queue: [],
      syncingQueue: false,
    });
    assert.equal(demo.code, 'local');
    assert.equal(demo.tone, 'muted');
  });
});

describe('Identity-scoped offline queue lifecycle', () => {
  it('isolates storage keys by platform, auth mode and identity', () => {
    const keysA = buildIdentityStorageKeys('mobile', 'firebase', 'uid-alpha');
    const keysB = buildIdentityStorageKeys('mobile', 'firebase', 'uid-beta');
    const keysWeb = buildIdentityStorageKeys('web', 'firebase', 'uid-alpha');

    assert.notEqual(keysA.queueKey, keysB.queueKey);
    assert.notEqual(keysA.libraryKey, keysB.libraryKey);
    assert.notEqual(keysA.queueKey, keysWeb.queueKey);
  });

  it('queues offline mutations, survives restart, flushes with Idempotency-Key and remaps temp IDs', async () => {
    const tempBookId = createPendingEntityId('book');
    assert.equal(isPendingEntityId(tempBookId), true);

    let queue: OfflineQueueOperation[] = [];
    const createEnq = enqueueOfflineOperation(queue, {
      entityKind: 'book',
      entityId: tempBookId,
      label: 'Criar livro "Confissões"',
      payload: {
        type: 'book:create',
        tempId: tempBookId,
        input: {
          title: 'Confissões',
          author: 'Agostinho',
          totalPages: 400,
          currentPage: 10,
          status: 'in_progress',
          format: 'physical',
          tags: [],
          notes: '',
        },
      },
    });
    queue = createEnq.queue;
    assert.ok(createEnq.operation);
    const originalCreateKey = createEnq.operation.idempotencyKey;
    assert.ok(originalCreateKey.length > 0 && originalCreateKey.length <= 128);

    const updateEnq = enqueueOfflineOperation(queue, {
      entityKind: 'book',
      entityId: tempBookId,
      label: 'Atualizar página de "Confissões"',
      payload: {
        type: 'book:update',
        bookId: tempBookId,
        patch: { currentPage: 45 },
      },
    });
    queue = updateEnq.queue;

    // Simulate interrupted syncing state persisted across app restart
    const persistedRaw = JSON.stringify(
      queue.map((op, index) => (index === 0 ? { ...op, status: 'syncing' as const } : op)),
    );
    const restored = parsePersistedQueue(persistedRaw);
    assert.equal(restored.length, 2);
    assert.equal(restored[0]?.status, 'pending');

    const seenKeys: Array<{ type: string; idempotencyKey: string; bookId?: string }> = [];
    const summary = await flushOfflineQueue(restored, async (op) => {
      if (op.payload.type === 'book:create') {
        seenKeys.push({ type: op.payload.type, idempotencyKey: op.idempotencyKey });
        return {
          remappedId: {
            entityKind: 'book',
            tempId: op.payload.tempId,
            serverId: 'srv-book-99',
          },
        };
      }
      if (op.payload.type === 'book:update') {
        seenKeys.push({
          type: op.payload.type,
          idempotencyKey: op.idempotencyKey,
          bookId: op.payload.bookId,
        });
        return {};
      }
      return {};
    });

    assert.equal(summary.syncedCount, 2);
    assert.equal(summary.queue.length, 0);
    assert.deepEqual(summary.remaps, [
      { entityKind: 'book', tempId: tempBookId, serverId: 'srv-book-99' },
    ]);
    assert.equal(seenKeys[0]?.idempotencyKey, originalCreateKey);
    assert.equal(seenKeys[1]?.bookId, 'srv-book-99');
  });

  it('drops unsynced pending create and updates when deleted offline', () => {
    const tempMediaId = createPendingEntityId('media');
    let queue: OfflineQueueOperation[] = [];

    queue = enqueueOfflineOperation(queue, {
      entityKind: 'media',
      entityId: tempMediaId,
      label: 'Adicionar série',
      payload: {
        type: 'media:create',
        tempId: tempMediaId,
        input: {
          title: 'The Chosen',
          type: 'series',
          status: 'in_progress',
          tags: [],
          notes: '',
        },
      },
    }).queue;

    queue = enqueueOfflineOperation(queue, {
      entityKind: 'media',
      entityId: tempMediaId,
      label: 'Avançar episódio',
      payload: {
        type: 'media:update',
        itemId: tempMediaId,
        patch: { currentEpisode: 2 },
      },
    }).queue;

    const afterDelete = enqueueOfflineOperation(queue, {
      entityKind: 'media',
      entityId: tempMediaId,
      label: 'Remover série',
      payload: { type: 'media:delete', itemId: tempMediaId },
    });

    assert.equal(afterDelete.droppedPendingCreate, true);
    assert.equal(afterDelete.operation, null);
    assert.equal(afterDelete.queue.length, 0);
  });

  it('preserves Idempotency-Key across intermittent server errors and expired auth, and supports conflict resolution', async () => {
    let queue: OfflineQueueOperation[] = [];
    const fixedKey = generateIdempotencyKey('bible');

    queue = enqueueOfflineOperation(queue, {
      idempotencyKey: fixedKey,
      entityKind: 'bible_plan',
      entityId: 'plan-1',
      label: 'Marcar Gênesis 1',
      payload: {
        type: 'bible:toggle_chapters',
        planId: 'plan-1',
        bookCode: 'GEN',
        chapters: [1],
        completed: true,
      },
    }).queue;

    // 1. Intermittent 500 -> marked failed, key preserved
    const failRun = await flushOfflineQueue(queue, async () => {
      throw new SyncMutationError('Erro temporário', {
        kind: 'server',
        status: 500,
        recoverable: true,
      });
    });
    assert.equal(failRun.queue[0]?.status, 'failed');
    assert.equal(failRun.queue[0]?.attempts, 1);
    assert.equal(failRun.queue[0]?.idempotencyKey, fixedKey);
    assert.equal(
      getItemSyncState({
        mode: 'remote',
        entityKind: 'bible_plan',
        entityId: 'plan-1',
        queue: failRun.queue,
      }),
      'error',
    );

    // 2. Retry after auth expires -> halts with authExpired=true, same key kept
    const authRun = await flushOfflineQueue(
      prepareOperationForRetry(failRun.queue, failRun.queue[0]!.id),
      async () => {
        throw new SyncMutationError('Sessão expirada', {
          kind: 'auth',
          status: 401,
          recoverable: true,
        });
      },
    );
    assert.equal(authRun.authExpired, true);
    assert.equal(authRun.queue[0]?.idempotencyKey, fixedKey);

    // 3. Conflict 409 -> marked conflict, badge reflects conflict, explicit key regeneration or discard
    const conflictRun = await flushOfflineQueue(
      prepareOperationForRetry(authRun.queue, authRun.queue[0]!.id),
      async () => {
        throw new SyncMutationError('Conflito de idempotência', {
          kind: 'conflict',
          status: 409,
          recoverable: false,
        });
      },
    );
    assert.equal(conflictRun.queue[0]?.status, 'conflict');
    assert.equal(
      getItemSyncState({
        mode: 'remote',
        entityKind: 'bible_plan',
        entityId: 'plan-1',
        queue: conflictRun.queue,
      }),
      'conflict',
    );
    assert.deepEqual(getItemSyncBadgeCopy('conflict'), {
      label: 'Conflito',
      tone: 'destructive',
    });

    const regenerated = prepareOperationForRetry(conflictRun.queue, conflictRun.queue[0]!.id, {
      regenerateIdempotencyKey: true,
    });
    assert.notEqual(regenerated[0]?.idempotencyKey, fixedKey);
    assert.equal(regenerated[0]?.status, 'pending');

    const discarded = removeQueueOperation(regenerated, regenerated[0]!.id);
    assert.equal(discarded.length, 0);
  });

  it('initializes all on-demand query domains including recentBooks as idle', () => {
    const initial = createInitialQueriesState();
    assert.equal(initial.summary.status, 'idle');
    assert.equal(initial.recentBooks.status, 'idle');
    assert.equal(initial.books.status, 'idle');
    assert.equal(initial.media.status, 'idle');
    assert.equal(initial.plans.status, 'idle');
    assert.equal(initial.activity.status, 'idle');
    assert.equal(initial.reading.status, 'idle');
  });

  it('remaps queued reading_session:create bookId when pending book is synced', () => {
    const q1 = enqueueOfflineOperation([], {
      entityKind: 'book',
      entityId: 'pending-book-1',
      label: 'Criar livro',
      payload: {
        type: 'book:create',
        tempId: 'pending-book-1',
        input: {
          title: 'Confissões',
          author: 'Agostinho',
          totalPages: 400,
          currentPage: 0,
          status: 'in_progress',
          format: 'physical',
          tags: [],
          notes: '',
        },
      },
    }).queue;
    const q2 = enqueueOfflineOperation(q1, {
      entityKind: 'reading_session',
      entityId: 'pending-reading_session-1',
      label: 'Sessão de leitura',
      payload: {
        type: 'reading_session:create',
        tempId: 'pending-reading_session-1',
        input: {
          bookId: 'pending-book-1',
          kind: 'reading',
          source: 'manual',
          pagesDelta: 20,
          note: '',
          syncBookProgress: true,
        },
      },
    }).queue;

    const remapped = remapQueueEntityId(q2, 'book', 'pending-book-1', 'server-book-9');
    assert.equal(
      remapped[1]?.payload.type === 'reading_session:create' && remapped[1].payload.input.bookId,
      'server-book-9',
    );
  });
});
