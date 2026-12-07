import { extractApiErrorMessage } from './destructive-actions.ts';
import type {
  CreateBookInput,
  CreateMediaItemInput,
  CreateReadingSessionInput,
  UpdateBookInput,
  UpdateMediaItemInput,
} from './schemas.ts';

export type SyncMode = 'demo' | 'remote';
export type ConnectivityState = 'checking' | 'online' | 'offline';
export type SessionAuthState = 'local' | 'checking' | 'authenticated' | 'expired';

export type SyncErrorKind =
  'network' | 'auth' | 'validation' | 'conflict' | 'rate_limit' | 'server' | 'unknown';

export type QueryDomain =
  'plans' | 'activity' | 'summary' | 'recentBooks' | 'books' | 'media' | 'collections' | 'reading';
export type QueryStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface QueryState {
  status: QueryStatus;
  error: string | null;
  errorKind: SyncErrorKind | null;
  fromCache: boolean;
  lastSyncedAt: string | null;
}

export type QueriesState = Record<QueryDomain, QueryState>;

export type ItemSyncState = 'saved' | 'saving' | 'pending' | 'conflict' | 'error' | 'local';
export type MutationResultStatus = 'saved' | 'queued' | 'local';

export interface MutationOutcome<T = void> {
  status: MutationResultStatus;
  data?: T;
  operationId?: string;
  message?: string;
}

export type SyncEntityKind = 'book' | 'media' | 'bible_plan' | 'collection' | 'reading_session';
export type OfflineOperationStatus = 'pending' | 'syncing' | 'failed' | 'conflict';

export type OfflineOperationPayload =
  | { type: 'book:create'; tempId: string; input: CreateBookInput }
  | { type: 'book:update'; bookId: string; patch: UpdateBookInput }
  | { type: 'book:delete'; bookId: string }
  | {
      type: 'bible:toggle_chapters';
      planId: string;
      bookCode: string;
      chapters: number[];
      completed: boolean;
    }
  | {
      type: 'bible:toggle_chapters_batch';
      planId: string;
      items: Array<{ bookCode: string; chapters: number[] }>;
      completed: boolean;
    }
  | { type: 'media:create'; tempId: string; input: CreateMediaItemInput }
  | { type: 'media:update'; itemId: string; patch: UpdateMediaItemInput }
  | { type: 'media:delete'; itemId: string }
  | { type: 'reading_session:create'; tempId: string; input: CreateReadingSessionInput };

export interface OfflineQueueOperation {
  id: string;
  idempotencyKey: string;
  entityKind: SyncEntityKind;
  entityId: string;
  label: string;
  payload: OfflineOperationPayload;
  status: OfflineOperationStatus;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  lastError: string | null;
  errorKind: SyncErrorKind | null;
  recoverable: boolean;
}

export type OverallSyncCode =
  | 'local'
  | 'checking'
  | 'synced'
  | 'syncing'
  | 'pending'
  | 'offline'
  | 'auth_expired'
  | 'conflict'
  | 'sync_error'
  | 'partial_error';

export type OverallSyncTone = 'muted' | 'info' | 'success' | 'warning' | 'destructive';

export interface OverallSyncSummary {
  code: OverallSyncCode;
  label: string;
  detail: string;
  tone: OverallSyncTone;
  pendingCount: number;
  failedCount: number;
  conflictCount: number;
  failedQueries: QueryDomain[];
}

export interface SyncMutationErrorOptions {
  kind: SyncErrorKind;
  status?: number;
  code?: string;
  recoverable: boolean;
  retryAfterSeconds?: number;
}

export class SyncMutationError extends Error {
  readonly kind: SyncErrorKind;
  readonly status?: number;
  readonly code?: string;
  readonly recoverable: boolean;
  readonly retryAfterSeconds?: number;

  constructor(message: string, options: SyncMutationErrorOptions) {
    super(message);
    this.name = 'SyncMutationError';
    this.kind = options.kind;
    this.recoverable = options.recoverable;
    if (options.status !== undefined) {
      this.status = options.status;
    }
    if (options.code !== undefined) {
      this.code = options.code;
    }
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
  }
}

export function createInitialQueryState(overrides?: Partial<QueryState>): QueryState {
  return {
    status: 'idle',
    error: null,
    errorKind: null,
    fromCache: false,
    lastSyncedAt: null,
    ...overrides,
  };
}

export function createInitialQueriesState(): QueriesState {
  return {
    plans: createInitialQueryState(),
    activity: createInitialQueryState(),
    summary: createInitialQueryState(),
    recentBooks: createInitialQueryState(),
    books: createInitialQueryState(),
    media: createInitialQueryState(),
    collections: createInitialQueryState(),
    reading: createInitialQueryState(),
  };
}

let idCounter = 0;

function nextUniqueSuffix(): string {
  const randomUuid =
    typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${(idCounter += 1)}`;
  return randomUuid;
}

export function generateIdempotencyKey(prefix = 'op'): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'op';
  const key = `${safePrefix}-${nextUniqueSuffix()}`;
  return key.slice(0, 128);
}

export function createPendingEntityId(kind: 'book' | 'media' | 'reading_session'): string {
  return `pending-${kind}-${nextUniqueSuffix()}`;
}

export function isPendingEntityId(id: string): boolean {
  return (
    id.startsWith('pending-book-') ||
    id.startsWith('pending-media-') ||
    id.startsWith('pending-reading_session-')
  );
}

export function buildIdentityStorageKeys(
  platform: 'web' | 'mobile',
  authMode: string,
  identity: string,
): { libraryKey: string; queueKey: string } {
  const safeIdentity = identity.trim();
  return {
    libraryKey: `bookself.${platform}.v2:${authMode}:${safeIdentity}`,
    queueKey: `bookself.${platform}.queue.v1:${authMode}:${safeIdentity}`,
  };
}

function extractApiErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code.trim()) {
    return record.code.trim();
  }
  const nested = record.error;
  if (typeof nested === 'object' && nested !== null) {
    const nestedCode = (nested as Record<string, unknown>).code;
    if (typeof nestedCode === 'string' && nestedCode.trim()) {
      return nestedCode.trim();
    }
  }
  return undefined;
}

function parseRetryAfterSeconds(headers?: Headers | null): number | undefined {
  if (!headers) return undefined;
  const raw = headers.get('Retry-After');
  if (!raw) return undefined;
  const seconds = Number(raw.trim());
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.ceil(seconds);
  }
  return undefined;
}

export function classifyHttpError(input: {
  status?: number;
  error?: unknown;
  responseHeaders?: Headers | null;
  fallbackMessage: string;
  isUpdateOrDelete?: boolean;
}): SyncMutationError {
  const status = input.status;
  const code = extractApiErrorCode(input.error);

  if (status === 401 || status === 403) {
    return new SyncMutationError(
      'Sessão expirada ou recusada pela API. Entre novamente para continuar sincronizando.',
      {
        kind: 'auth',
        status,
        ...(code ? { code } : {}),
        recoverable: true,
      },
    );
  }

  if (status === 400 || status === 413 || status === 422) {
    const message = extractApiErrorMessage(input.error, input.fallbackMessage);
    return new SyncMutationError(message, {
      kind: 'validation',
      status,
      ...(code ? { code } : {}),
      recoverable: false,
    });
  }

  if (status === 409) {
    const message = extractApiErrorMessage(
      input.error,
      'Conflito de sincronização com os dados salvos no servidor.',
    );
    return new SyncMutationError(message, {
      kind: 'conflict',
      status,
      ...(code ? { code } : {}),
      recoverable: false,
    });
  }

  if (status === 404 && input.isUpdateOrDelete) {
    return new SyncMutationError(
      'Este registro não existe mais no servidor (pode ter sido excluído em outro dispositivo).',
      {
        kind: 'conflict',
        status,
        ...(code ? { code } : {}),
        recoverable: false,
      },
    );
  }

  if (status === 429) {
    const retryAfterSeconds = parseRetryAfterSeconds(input.responseHeaders);
    const message = retryAfterSeconds
      ? `Muitas requisições em sequência. Aguarde ${retryAfterSeconds}s e tente novamente.`
      : 'Muitas requisições em sequência. Aguarde um instante e tente novamente.';
    return new SyncMutationError(message, {
      kind: 'rate_limit',
      status,
      ...(code ? { code } : {}),
      recoverable: true,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
    });
  }

  if (status === 502 || status === 503 || status === 504) {
    return new SyncMutationError(
      'API temporariamente indisponível. Suas alterações podem ser reenviadas em seguida.',
      {
        kind: 'network',
        status,
        ...(code ? { code } : {}),
        recoverable: true,
      },
    );
  }

  if (status !== undefined && status >= 500) {
    return new SyncMutationError(
      extractApiErrorMessage(input.error, 'Erro interno no servidor. Tente novamente.'),
      {
        kind: 'server',
        status,
        ...(code ? { code } : {}),
        recoverable: true,
      },
    );
  }

  return new SyncMutationError(extractApiErrorMessage(input.error, input.fallbackMessage), {
    kind: 'unknown',
    ...(status !== undefined ? { status } : {}),
    ...(code ? { code } : {}),
    recoverable: true,
  });
}

export function classifyThrownError(err: unknown, fallbackMessage: string): SyncMutationError {
  if (err instanceof SyncMutationError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : '';
  const code =
    typeof err === 'object' && err !== null && 'code' in err && typeof err.code === 'string'
      ? err.code
      : undefined;

  if (code?.startsWith('auth/') || /token|unauthoriz|autentica|sess[aã]o/i.test(rawMessage)) {
    return new SyncMutationError(
      'Sessão expirada ou recusada pela API. Entre novamente para continuar sincronizando.',
      {
        kind: 'auth',
        ...(code ? { code } : {}),
        recoverable: true,
      },
    );
  }

  if (
    err instanceof TypeError ||
    /fetch|network|offline|timed out|timeout|econnrefused|load failed|failed to fetch/i.test(
      rawMessage,
    )
  ) {
    return new SyncMutationError(
      'Sem conexão com a API no momento. Verifique sua rede ou tente novamente.',
      {
        kind: 'network',
        ...(code ? { code } : {}),
        recoverable: true,
      },
    );
  }

  return new SyncMutationError(extractApiErrorMessage(err, fallbackMessage), {
    kind: 'unknown',
    ...(code ? { code } : {}),
    recoverable: true,
  });
}

export function shouldQueueOfflineError(err: SyncMutationError): boolean {
  return err.kind === 'network';
}

export interface EnqueueOperationInput {
  idempotencyKey?: string;
  entityKind: SyncEntityKind;
  entityId: string;
  label: string;
  payload: OfflineOperationPayload;
  nowIso?: string;
}

export function enqueueOfflineOperation(
  queue: readonly OfflineQueueOperation[],
  input: EnqueueOperationInput,
): {
  queue: OfflineQueueOperation[];
  operation: OfflineQueueOperation | null;
  droppedPendingCreate: boolean;
} {
  if (input.payload.type === 'book:delete' && isPendingEntityId(input.payload.bookId)) {
    const targetId = input.payload.bookId;
    const next = queue.filter((op) => !(op.entityKind === 'book' && op.entityId === targetId));
    return {
      queue: next,
      operation: null,
      droppedPendingCreate: next.length < queue.length,
    };
  }

  if (input.payload.type === 'media:delete' && isPendingEntityId(input.payload.itemId)) {
    const targetId = input.payload.itemId;
    const next = queue.filter((op) => !(op.entityKind === 'media' && op.entityId === targetId));
    return {
      queue: next,
      operation: null,
      droppedPendingCreate: next.length < queue.length,
    };
  }

  const now = input.nowIso ?? new Date().toISOString();
  const operation: OfflineQueueOperation = {
    id: `qop-${nextUniqueSuffix()}`,
    idempotencyKey: input.idempotencyKey ?? generateIdempotencyKey(input.entityKind),
    entityKind: input.entityKind,
    entityId: input.entityId,
    label: input.label,
    payload: input.payload,
    status: 'pending',
    attempts: 0,
    createdAt: now,
    updatedAt: now,
    lastError: null,
    errorKind: null,
    recoverable: true,
  };

  return {
    queue: [...queue, operation],
    operation,
    droppedPendingCreate: false,
  };
}

export function remapQueueEntityId(
  queue: readonly OfflineQueueOperation[],
  entityKind: 'book' | 'media',
  tempId: string,
  serverId: string,
): OfflineQueueOperation[] {
  return queue.map((op) => {
    if (
      entityKind === 'book' &&
      op.payload.type === 'reading_session:create' &&
      op.payload.input.bookId === tempId
    ) {
      return {
        ...op,
        payload: {
          ...op.payload,
          input: {
            ...op.payload.input,
            bookId: serverId,
          },
        },
      };
    }

    if (op.entityKind !== entityKind || op.entityId !== tempId) {
      return op;
    }

    let nextPayload = op.payload;
    if (entityKind === 'book') {
      if (op.payload.type === 'book:update') {
        nextPayload = { ...op.payload, bookId: serverId };
      } else if (op.payload.type === 'book:delete') {
        nextPayload = { ...op.payload, bookId: serverId };
      }
    } else if (entityKind === 'media') {
      if (op.payload.type === 'media:update') {
        nextPayload = { ...op.payload, itemId: serverId };
      } else if (op.payload.type === 'media:delete') {
        nextPayload = { ...op.payload, itemId: serverId };
      }
    }

    return {
      ...op,
      entityId: serverId,
      payload: nextPayload,
    };
  });
}

export function markOperationFailed(
  queue: readonly OfflineQueueOperation[],
  opId: string,
  err: SyncMutationError,
  nowIso = new Date().toISOString(),
): OfflineQueueOperation[] {
  const nextStatus: OfflineOperationStatus = err.kind === 'conflict' ? 'conflict' : 'failed';
  return queue.map((op) =>
    op.id === opId
      ? {
          ...op,
          status: nextStatus,
          attempts: op.attempts + 1,
          updatedAt: nowIso,
          lastError: err.message,
          errorKind: err.kind,
          recoverable: err.recoverable,
        }
      : op,
  );
}

export function prepareOperationForRetry(
  queue: readonly OfflineQueueOperation[],
  opId: string,
  options?: { regenerateIdempotencyKey?: boolean; nowIso?: string },
): OfflineQueueOperation[] {
  const now = options?.nowIso ?? new Date().toISOString();
  return queue.map((op) => {
    if (op.id !== opId) return op;
    return {
      ...op,
      status: 'pending',
      updatedAt: now,
      lastError: null,
      errorKind: null,
      recoverable: true,
      ...(options?.regenerateIdempotencyKey
        ? { idempotencyKey: generateIdempotencyKey(op.entityKind) }
        : {}),
    };
  });
}

export function removeQueueOperation(
  queue: readonly OfflineQueueOperation[],
  opId: string,
): OfflineQueueOperation[] {
  const target = queue.find((op) => op.id === opId);
  if (!target) return [...queue];

  if (target.payload.type === 'book:create') {
    const tempId = target.payload.tempId;
    return queue.filter(
      (op) =>
        op.id !== opId &&
        !(op.entityKind === 'book' && op.entityId === tempId) &&
        !(op.payload.type === 'reading_session:create' && op.payload.input.bookId === tempId),
    );
  }
  if (target.payload.type === 'media:create') {
    const tempId = target.payload.tempId;
    return queue.filter(
      (op) => op.id !== opId && !(op.entityKind === 'media' && op.entityId === tempId),
    );
  }

  return queue.filter((op) => op.id !== opId);
}

function isValidQueueOperation(value: unknown): value is OfflineQueueOperation {
  if (typeof value !== 'object' || value === null) return false;
  const op = value as Record<string, unknown>;
  return (
    typeof op.id === 'string' &&
    typeof op.idempotencyKey === 'string' &&
    typeof op.entityKind === 'string' &&
    typeof op.entityId === 'string' &&
    typeof op.label === 'string' &&
    typeof op.payload === 'object' &&
    op.payload !== null &&
    typeof (op.payload as Record<string, unknown>).type === 'string'
  );
}

export function parsePersistedQueue(raw: string | null): OfflineQueueOperation[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidQueueOperation).map((op) => ({
      ...op,
      status: op.status === 'syncing' ? 'pending' : op.status,
    }));
  } catch {
    return [];
  }
}

export interface FlushExecutionResult {
  remappedId?: {
    entityKind: 'book' | 'media';
    tempId: string;
    serverId: string;
  };
}

export interface FlushQueueSummary {
  queue: OfflineQueueOperation[];
  syncedCount: number;
  remaps: Array<{ entityKind: 'book' | 'media'; tempId: string; serverId: string }>;
  authExpired: boolean;
  offline: boolean;
  stoppedError: SyncMutationError | null;
}

export async function flushOfflineQueue(
  initialQueue: readonly OfflineQueueOperation[],
  executor: (op: OfflineQueueOperation) => Promise<FlushExecutionResult>,
  options?: { nowIso?: () => string; onProgress?: (queue: OfflineQueueOperation[]) => void },
): Promise<FlushQueueSummary> {
  const now = options?.nowIso ?? (() => new Date().toISOString());
  let currentQueue = initialQueue.map((op) => ({ ...op }));
  const blockedEntities = new Set<string>();
  const remaps: Array<{ entityKind: 'book' | 'media'; tempId: string; serverId: string }> = [];
  let syncedCount = 0;
  let authExpired = false;
  let offline = false;
  let stoppedError: SyncMutationError | null = null;

  for (const op of initialQueue) {
    const currentOp = currentQueue.find((item) => item.id === op.id);
    if (!currentOp) continue;

    const entityKey = `${currentOp.entityKind}:${currentOp.entityId}`;
    if (blockedEntities.has(entityKey)) {
      continue;
    }

    if (
      currentOp.status === 'conflict' ||
      (currentOp.status === 'failed' && !currentOp.recoverable)
    ) {
      blockedEntities.add(entityKey);
      continue;
    }

    currentQueue = currentQueue.map((item) =>
      item.id === currentOp.id ? { ...item, status: 'syncing', updatedAt: now() } : item,
    );
    options?.onProgress?.(currentQueue);

    try {
      const result = await executor(currentOp);
      syncedCount += 1;
      currentQueue = currentQueue.filter((item) => item.id !== currentOp.id);
      if (result.remappedId) {
        remaps.push(result.remappedId);
        currentQueue = remapQueueEntityId(
          currentQueue,
          result.remappedId.entityKind,
          result.remappedId.tempId,
          result.remappedId.serverId,
        );
      }
      options?.onProgress?.(currentQueue);
    } catch (err) {
      const classified = classifyThrownError(err, 'Falha ao sincronizar alteração pendente.');
      if (classified.kind === 'auth') {
        authExpired = true;
        stoppedError = classified;
        currentQueue = markOperationFailed(currentQueue, currentOp.id, classified, now());
        options?.onProgress?.(currentQueue);
        break;
      }
      if (classified.kind === 'network') {
        offline = true;
        stoppedError = classified;
        currentQueue = currentQueue.map((item) =>
          item.id === currentOp.id
            ? {
                ...item,
                status: 'pending',
                attempts: item.attempts + 1,
                updatedAt: now(),
                lastError: classified.message,
                errorKind: 'network',
                recoverable: true,
              }
            : item,
        );
        options?.onProgress?.(currentQueue);
        break;
      }

      blockedEntities.add(entityKey);
      currentQueue = markOperationFailed(currentQueue, currentOp.id, classified, now());
      options?.onProgress?.(currentQueue);
    }
  }

  return {
    queue: currentQueue,
    syncedCount,
    remaps,
    authExpired,
    offline,
    stoppedError,
  };
}

export function getItemSyncState(params: {
  mode: SyncMode;
  entityKind: SyncEntityKind;
  entityId: string;
  queue: readonly OfflineQueueOperation[];
  savingKeys?: ReadonlySet<string>;
}): ItemSyncState {
  if (params.mode === 'demo') {
    return 'local';
  }

  const key = `${params.entityKind}:${params.entityId}`;
  if (params.savingKeys?.has(key)) {
    return 'saving';
  }

  const related = params.queue.filter(
    (op) => op.entityKind === params.entityKind && op.entityId === params.entityId,
  );

  if (related.some((op) => op.status === 'conflict')) {
    return 'conflict';
  }
  if (related.some((op) => op.status === 'failed')) {
    return 'error';
  }
  if (
    related.some((op) => op.status === 'pending' || op.status === 'syncing') ||
    isPendingEntityId(params.entityId)
  ) {
    return 'pending';
  }

  return 'saved';
}

export function getItemSyncBadgeCopy(state: ItemSyncState): {
  label: string;
  tone: 'muted' | 'info' | 'warning' | 'destructive' | 'success';
} | null {
  switch (state) {
    case 'saving':
      return { label: 'Salvando…', tone: 'info' };
    case 'pending':
      return { label: 'Pendente', tone: 'warning' };
    case 'conflict':
      return { label: 'Conflito', tone: 'destructive' };
    case 'error':
      return { label: 'Erro ao sincronizar', tone: 'destructive' };
    case 'local':
      return { label: 'Local', tone: 'muted' };
    case 'saved':
      return null;
  }
}

export function deriveOverallSyncStatus(input: {
  mode: SyncMode;
  connectivity: ConnectivityState;
  authState: SessionAuthState;
  queries: QueriesState;
  queue: readonly OfflineQueueOperation[];
  syncingQueue: boolean;
}): OverallSyncSummary {
  const pendingCount = input.queue.filter(
    (op) => op.status === 'pending' || op.status === 'syncing',
  ).length;
  const conflictCount = input.queue.filter((op) => op.status === 'conflict').length;
  const failedCount = input.queue.filter((op) => op.status === 'failed').length;
  const failedQueries = (Object.entries(input.queries) as Array<[QueryDomain, QueryState]>)
    .filter(([, query]) => query.status === 'error')
    .map(([domain]) => domain);
  const anyLoading = Object.values(input.queries).some((query) => query.status === 'loading');

  if (input.mode === 'demo') {
    return {
      code: 'local',
      label: 'Local',
      detail: 'Modo demonstração salvo apenas neste dispositivo.',
      tone: 'muted',
      pendingCount: 0,
      failedCount: 0,
      conflictCount: 0,
      failedQueries: [],
    };
  }

  if (input.authState === 'expired') {
    return {
      code: 'auth_expired',
      label: 'Sessão expirada',
      detail:
        pendingCount + failedCount + conflictCount > 0
          ? 'Entre novamente para retomar a sincronização das alterações pendentes.'
          : 'A API recusou a sessão atual. Entre novamente para sincronizar.',
      tone: 'destructive',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (conflictCount > 0) {
    return {
      code: 'conflict',
      label: conflictCount === 1 ? '1 conflito' : `${conflictCount} conflitos`,
      detail: 'Há alterações em conflito com o servidor que precisam da sua revisão.',
      tone: 'destructive',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (failedCount > 0) {
    return {
      code: 'sync_error',
      label: failedCount === 1 ? 'Falha ao salvar' : `${failedCount} falhas`,
      detail: 'Algumas alterações não foram confirmadas pelo servidor.',
      tone: 'destructive',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (input.syncingQueue) {
    return {
      code: 'syncing',
      label: 'Sincronizando',
      detail: 'Enviando alterações pendentes para a API…',
      tone: 'info',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (input.connectivity === 'offline') {
    if (pendingCount > 0) {
      return {
        code: 'pending',
        label: pendingCount === 1 ? '1 pendente' : `${pendingCount} pendentes`,
        detail: 'Sem conexão com a API. As alterações serão enviadas ao reconectar.',
        tone: 'warning',
        pendingCount,
        failedCount,
        conflictCount,
        failedQueries,
      };
    }

    return {
      code: 'offline',
      label: 'Offline',
      detail: 'Sem conexão com a API no momento. Dados em cache disponíveis.',
      tone: 'muted',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (pendingCount > 0) {
    return {
      code: 'pending',
      label: pendingCount === 1 ? '1 pendente' : `${pendingCount} pendentes`,
      detail: 'Alterações aguardando confirmação da API.',
      tone: 'warning',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (input.connectivity === 'checking' || anyLoading) {
    return {
      code: 'checking',
      label: 'Sincronizando',
      detail: 'Verificando sessão e dados mais recentes com a API…',
      tone: 'info',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  if (failedQueries.length > 0) {
    return {
      code: 'partial_error',
      label: 'Sincronização parcial',
      detail: 'API conectada, mas algumas consultas falharam ao carregar.',
      tone: 'warning',
      pendingCount,
      failedCount,
      conflictCount,
      failedQueries,
    };
  }

  return {
    code: 'synced',
    label: 'Salvo',
    detail: 'Todos os dados estão sincronizados com a API.',
    tone: 'success',
    pendingCount,
    failedCount,
    conflictCount,
    failedQueries,
  };
}
