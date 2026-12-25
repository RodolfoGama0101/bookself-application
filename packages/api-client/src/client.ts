import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './generated/schema.ts';

export class BookselfApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;

  constructor(message: string, options: { status: number; code?: string; requestId?: string }) {
    super(message);
    this.name = 'BookselfApiError';
    this.status = options.status;
    this.code = options.code ?? 'api_error';
    if (options.requestId) {
      this.requestId = options.requestId;
    }
  }
}

export async function toBookselfApiError(
  response: Response,
  errorBody: unknown,
  fallbackMessage: string,
): Promise<BookselfApiError> {
  let payload = errorBody;
  if (payload === undefined) {
    try {
      payload = await response.clone().json();
    } catch {
      payload = undefined;
    }
  }

  let message = fallbackMessage;
  let code = `http_${response.status}`;
  if (payload && typeof payload === 'object') {
    const rec = payload as Record<string, unknown>;
    if (typeof rec.error === 'object' && rec.error !== null) {
      const inner = rec.error as Record<string, unknown>;
      if (typeof inner.message === 'string' && inner.message.trim()) {
        message = inner.message.trim();
      }
      if (typeof inner.code === 'string' && inner.code.trim()) {
        code = inner.code.trim();
      }
    } else {
      if (typeof rec.message === 'string' && rec.message.trim()) {
        message = rec.message.trim();
      }
      if (typeof rec.code === 'string' && rec.code.trim()) {
        code = rec.code.trim();
      }
    }
  }

  const requestId = response.headers.get('X-Request-ID') ?? undefined;
  return new BookselfApiError(message, {
    status: response.status,
    code,
    ...(requestId ? { requestId } : {}),
  });
}

export interface CreateBookselfClientOptions {
  baseUrl: string;
  getAuthToken?: (
    forceRefresh?: boolean,
  ) => Promise<string | null | undefined> | string | null | undefined;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  maxRetryDelayMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RETRY_DELAY_MS = 3_000;

function parseRetryAfterMs(headerValue: string | null, maxDelayMs: number): number {
  if (!headerValue) return 250;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.round(seconds * 1000), maxDelayMs);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(0, dateMs - Date.now()), maxDelayMs);
  }
  return 250;
}

function isRetryableMethod(request: Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  return request.headers.has('Idempotency-Key');
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildTimedSignal(
  baseSignal: AbortSignal | null | undefined,
  timeoutMs: number,
): AbortSignal | undefined {
  if (timeoutMs <= 0) return baseSignal ?? undefined;
  const timeoutSignal =
    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(timeoutMs)
      : undefined;
  if (!timeoutSignal) return baseSignal ?? undefined;
  if (!baseSignal) return timeoutSignal;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([baseSignal, timeoutSignal]);
  }
  return baseSignal;
}

export function createBookselfClient(options: CreateBookselfClientOptions) {
  const baseFetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetryDelayMs = options.maxRetryDelayMs ?? DEFAULT_MAX_RETRY_DELAY_MS;
  const getAuthToken = options.getAuthToken;

  const resilientFetch: typeof globalThis.fetch = async (input, init) => {
    const originalRequest = input instanceof Request ? input : new Request(input, init);
    const requestCloneForRetry = () => originalRequest.clone();

    const execute = async (req: Request): Promise<Response> => {
      const signal = buildTimedSignal(req.signal, timeoutMs);
      return baseFetch(req, signal ? { signal } : undefined);
    };

    const req1 = getAuthToken ? requestCloneForRetry() : originalRequest;
    let canRetryAuth = Boolean(getAuthToken);
    let canRetryRateLimit = isRetryableMethod(originalRequest);

    let currentReq = req1;
    let backupReq = canRetryAuth || canRetryRateLimit ? requestCloneForRetry() : null;
    let response = await execute(currentReq);

    if (response.status === 401 && canRetryAuth && getAuthToken && backupReq) {
      canRetryAuth = false;
      const refreshed = await getAuthToken(true);
      if (refreshed) {
        const retryReq = backupReq;
        retryReq.headers.set('Authorization', `Bearer ${refreshed}`);
        backupReq = canRetryRateLimit ? retryReq.clone() : null;
        response = await execute(retryReq);
      }
    }

    if ((response.status === 429 || response.status === 503) && canRetryRateLimit && backupReq) {
      canRetryRateLimit = false;
      const delayMs = parseRetryAfterMs(response.headers.get('Retry-After'), maxRetryDelayMs);
      await sleep(delayMs, originalRequest.signal);
      currentReq = backupReq;
      response = await execute(currentReq);
    }

    return response;
  };

  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    fetch: resilientFetch,
  });

  if (getAuthToken) {
    const authMiddleware: Middleware = {
      async onRequest({ request }) {
        const token = await getAuthToken(false);
        if (token) {
          request.headers.set('Authorization', `Bearer ${token}`);
        }
        return request;
      },
    };
    client.use(authMiddleware);
  }

  return client;
}

export type BookselfClient = ReturnType<typeof createBookselfClient>;
