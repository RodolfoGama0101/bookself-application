import { BookselfApiError, type BookselfClient, toBookselfApiError } from './client.ts';
import type { components } from './generated/schema.ts';

type CatalogMediaType = components['schemas']['CatalogMediaType'];
type MediaSuggestion = components['schemas']['MediaSearchSuggestion'];

export interface MediaCatalogOptions {
  limit?: number;
  signal?: AbortSignal;
  bypassCache?: boolean;
}

export const MEDIA_CATALOG_UNAVAILABLE = 'O catálogo está indisponível no momento.';

const DISCOVER_CACHE_TTL_MS = 5 * 60_000;
const SEARCH_CACHE_TTL_MS = 3 * 60_000;
const SEARCH_MAX_CACHE_ENTRIES = 60;

interface CacheEntry {
  items: MediaSuggestion[];
  fetchedLimit: number;
  expiresAt: number;
}

interface Flight {
  promise: Promise<MediaSuggestion[]>;
  controller: AbortController;
  fetchedLimit: number;
  waiters: number;
}

interface ClientCatalogCache {
  discover: Map<CatalogMediaType, CacheEntry>;
  discoverFlights: Map<CatalogMediaType, Flight>;
  search: Map<string, CacheEntry>;
  searchFlights: Map<string, Flight>;
}

const clientCaches = new WeakMap<BookselfClient, ClientCatalogCache>();

function getClientCache(client: BookselfClient): ClientCatalogCache {
  let cache = clientCaches.get(client);
  if (!cache) {
    cache = {
      discover: new Map(),
      discoverFlights: new Map(),
      search: new Map(),
      searchFlights: new Map(),
    };
    clientCaches.set(client, cache);
  }
  return cache;
}

function makeAbortError(): Error {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('The operation was aborted.', 'AbortError');
  }
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function toAbortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : makeAbortError();
}

function setBoundedEntry(map: Map<string, CacheEntry>, key: string, entry: CacheEntry) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= SEARCH_MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of map) {
      if (now >= v.expiresAt) {
        map.delete(k);
      }
    }
    if (map.size >= SEARCH_MAX_CACHE_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      }
    }
  }
  map.set(key, entry);
}

function awaitFlightWithSignal(
  flight: Flight,
  signal: AbortSignal | undefined,
  onLastWaiterAbort: () => void,
  limit: number,
): Promise<MediaSuggestion[]> {
  if (!signal) {
    return flight.promise.then((items) => items.slice(0, limit));
  }
  if (signal.aborted) {
    flight.waiters -= 1;
    if (flight.waiters <= 0) {
      onLastWaiterAbort();
    }
    return Promise.reject(toAbortError(signal));
  }

  return new Promise<MediaSuggestion[]>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      flight.waiters -= 1;
      if (flight.waiters <= 0) {
        onLastWaiterAbort();
      }
      reject(toAbortError(signal));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    flight.promise.then(
      (items) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        resolve(items.slice(0, limit));
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function startAndAwaitFlight<K>(
  flights: Map<K, Flight>,
  key: K,
  limit: number,
  signal: AbortSignal | undefined,
  bypassCache: boolean,
  startRequest: (flightSignal: AbortSignal) => Promise<MediaSuggestion[]>,
): Promise<MediaSuggestion[]> {
  const controller = new AbortController();
  const flight: Flight = {
    controller,
    fetchedLimit: limit,
    waiters: 1,
    promise: Promise.resolve([]),
  };

  const cleanupFlight = () => {
    if (flights.get(key) === flight) {
      flights.delete(key);
    }
  };

  const abortIfLastWaiter = () => {
    cleanupFlight();
    controller.abort();
  };

  return new Promise<MediaSuggestion[]>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      flight.waiters -= 1;
      if (flight.waiters <= 0) {
        abortIfLastWaiter();
      }
      if (signal) {
        reject(toAbortError(signal));
      } else {
        reject(makeAbortError());
      }
    };

    // Register the caller abort listener before invoking startRequest so a synchronous
    // abort inside fetch immediately cancels flight.controller.signal.
    if (signal) {
      if (signal.aborted) {
        reject(toAbortError(signal));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    let requestPromise: Promise<MediaSuggestion[]>;
    try {
      requestPromise = startRequest(controller.signal).finally(cleanupFlight);
    } catch (err: unknown) {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      cleanupFlight();
      settled = true;
      reject(err);
      return;
    }

    flight.promise = requestPromise;
    // Prevent unhandledRejection if all waiters abort before the underlying request settles.
    flight.promise.catch(() => {});

    if (!bypassCache) {
      flights.set(key, flight);
    }

    flight.promise.then(
      (items) => {
        if (settled) return;
        settled = true;
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        resolve(items.slice(0, limit));
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
        reject(err);
      },
    );
  });
}

export async function discoverMediaCatalog(
  client: BookselfClient | null,
  type: CatalogMediaType,
  { limit = 12, signal, bypassCache = false }: MediaCatalogOptions = {},
): Promise<MediaSuggestion[]> {
  if (!client) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  if (signal?.aborted) {
    throw toAbortError(signal);
  }

  const cache = getClientCache(client);
  const now = Date.now();
  if (!bypassCache) {
    const cached = cache.discover.get(type);
    if (
      cached &&
      now < cached.expiresAt &&
      (cached.fetchedLimit >= limit || cached.items.length < cached.fetchedLimit)
    ) {
      return cached.items.slice(0, limit);
    }

    const existingFlight = cache.discoverFlights.get(type);
    if (existingFlight && existingFlight.fetchedLimit >= limit) {
      existingFlight.waiters += 1;
      return awaitFlightWithSignal(
        existingFlight,
        signal,
        () => {
          if (cache.discoverFlights.get(type) === existingFlight) {
            cache.discoverFlights.delete(type);
          }
          existingFlight.controller.abort();
        },
        limit,
      );
    }
  }

  return startAndAwaitFlight(
    cache.discoverFlights,
    type,
    limit,
    signal,
    bypassCache,
    (flightSignal) =>
      client
        .GET('/v1/media/discover', {
          params: { query: { type, limit } },
          signal: flightSignal,
        })
        .then(async ({ data, error, response }) => {
          if (!data) {
            const apiErr = await toBookselfApiError(response, error, MEDIA_CATALOG_UNAVAILABLE);
            if (response.status >= 500) {
              throw new BookselfApiError(MEDIA_CATALOG_UNAVAILABLE, {
                status: apiErr.status,
                code: apiErr.code,
                ...(apiErr.requestId ? { requestId: apiErr.requestId } : {}),
              });
            }
            throw apiErr;
          }
          if (!bypassCache) {
            cache.discover.set(type, {
              items: data.items,
              fetchedLimit: limit,
              expiresAt: Date.now() + DISCOVER_CACHE_TTL_MS,
            });
          } else {
            const prev = cache.discover.get(type);
            if (!prev || limit >= prev.fetchedLimit || Date.now() >= prev.expiresAt) {
              cache.discover.set(type, {
                items: data.items,
                fetchedLimit: limit,
                expiresAt: Date.now() + DISCOVER_CACHE_TTL_MS,
              });
            }
          }
          return data.items;
        }),
  );
}

export async function searchMediaCatalog(
  client: BookselfClient | null,
  type: CatalogMediaType,
  query: string,
  { limit = 12, signal, bypassCache = false }: MediaCatalogOptions = {},
): Promise<MediaSuggestion[]> {
  const q = query.trim().replace(/\s+/g, ' ');
  if ([...q].length < 2) return [];
  if (!client) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  if (signal?.aborted) {
    throw toAbortError(signal);
  }

  const key = `${type}|${q.toLowerCase()}|${limit}`;
  const cache = getClientCache(client);
  const now = Date.now();
  if (!bypassCache) {
    const cached = cache.search.get(key);
    if (cached && now < cached.expiresAt) {
      return cached.items.slice(0, limit);
    }

    const existingFlight = cache.searchFlights.get(key);
    if (existingFlight) {
      existingFlight.waiters += 1;
      return awaitFlightWithSignal(
        existingFlight,
        signal,
        () => {
          if (cache.searchFlights.get(key) === existingFlight) {
            cache.searchFlights.delete(key);
          }
          existingFlight.controller.abort();
        },
        limit,
      );
    }
  }

  return startAndAwaitFlight(cache.searchFlights, key, limit, signal, bypassCache, (flightSignal) =>
    client
      .GET('/v1/media/search', {
        params: { query: { type, q, limit } },
        signal: flightSignal,
      })
      .then(async ({ data, error, response }) => {
        if (!data) {
          const apiErr = await toBookselfApiError(response, error, MEDIA_CATALOG_UNAVAILABLE);
          if (response.status >= 500) {
            throw new BookselfApiError(MEDIA_CATALOG_UNAVAILABLE, {
              status: apiErr.status,
              code: apiErr.code,
              ...(apiErr.requestId ? { requestId: apiErr.requestId } : {}),
            });
          }
          throw apiErr;
        }
        setBoundedEntry(cache.search, key, {
          items: data.items,
          fetchedLimit: limit,
          expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
        });
        return data.items;
      }),
  );
}
