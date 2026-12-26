import type { BookselfClient } from './client.ts';
import type { components } from './generated/schema.ts';

type BookSuggestion = components['schemas']['GoogleBookSuggestion'];

export interface SearchGoogleBooksOptions<T = BookSuggestion> {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  fallbackSearch?: (
    query: string,
    options: { limit: number; signal?: AbortSignal; fetchFn?: typeof fetch },
  ) => Promise<T[]>;
  extractErrorMessage?: (error: unknown, fallback: string) => string;
}

const BOOK_SEARCH_CACHE_TTL_MS = 3 * 60_000;
const BOOK_SEARCH_MAX_ENTRIES = 50;

interface BookCacheEntry<T> {
  items: T[];
  expiresAt: number;
}

interface BookCacheStore {
  entries: Map<string, BookCacheEntry<unknown>>;
  inFlight: Map<string, Promise<unknown[]>>;
}

const clientBookCaches = new WeakMap<BookselfClient, BookCacheStore>();

function getBookCache(client: BookselfClient): BookCacheStore {
  let store = clientBookCaches.get(client);
  if (!store) {
    store = { entries: new Map(), inFlight: new Map() };
    clientBookCaches.set(client, store);
  }
  return store;
}

export function clearBookSearchCache(client: BookselfClient): void {
  const store = clientBookCaches.get(client);
  if (store) {
    store.entries.clear();
    store.inFlight.clear();
  }
}

function defaultExtractErrorMessage(error: unknown, fallback: string): string {
  if (error && typeof error === 'object') {
    const record = error as { error?: { message?: unknown }; message?: unknown };
    if (typeof record.error?.message === 'string' && record.error.message.trim()) {
      return record.error.message;
    }
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message;
    }
  }
  return fallback;
}

function setBoundedBookEntry(
  map: Map<string, BookCacheEntry<unknown>>,
  key: string,
  entry: BookCacheEntry<unknown>,
) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= BOOK_SEARCH_MAX_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of map) {
      if (now >= v.expiresAt) {
        map.delete(k);
      }
    }
    if (map.size >= BOOK_SEARCH_MAX_ENTRIES) {
      const oldestKey = map.keys().next().value;
      if (oldestKey !== undefined) {
        map.delete(oldestKey);
      }
    }
  }
  map.set(key, entry);
}

export async function searchGoogleBooks<T = BookSuggestion>(
  query: string,
  options: SearchGoogleBooksOptions<T> = {},
): Promise<T[]> {
  const trimmed = query.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 8));
  const key = `${trimmed.toLowerCase()}|${limit}`;
  const cache = options.client ? getBookCache(options.client) : null;

  if (cache) {
    const cached = cache.entries.get(key);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.items as T[];
    }
    const existing = cache.inFlight.get(key);
    if (existing && !options.signal) {
      return existing as Promise<T[]>;
    }
  }

  const extractMessage = options.extractErrorMessage ?? defaultExtractErrorMessage;

  const execute = async (): Promise<T[]> => {
    if (options.apiOnline && options.client) {
      let validationError: Error | null = null;
      try {
        const { data, error, response } = await options.client.GET('/v1/books/search', {
          params: { query: { q: trimmed, limit } },
          ...(options.signal ? { signal: options.signal } : {}),
        });
        if (!error && data?.items) {
          return data.items as unknown as T[];
        }
        if (response.status === 400) {
          validationError = new Error(
            extractMessage(error, 'Consulta inválida para busca de livros.'),
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          throw err;
        }
        // Fallback direto para provedores públicos caso o backend esteja indisponível
      }
      if (validationError) {
        throw validationError;
      }
    }

    if (!options.fallbackSearch) {
      return [];
    }

    return options.fallbackSearch(trimmed, {
      limit,
      ...(options.signal ? { signal: options.signal } : {}),
      ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
    });
  };

  if (!cache || options.signal) {
    const items = await execute();
    if (cache) {
      setBoundedBookEntry(cache.entries, key, {
        items,
        expiresAt: Date.now() + BOOK_SEARCH_CACHE_TTL_MS,
      });
    }
    return items;
  }

  const promise = execute()
    .then((items) => {
      setBoundedBookEntry(cache.entries, key, {
        items,
        expiresAt: Date.now() + BOOK_SEARCH_CACHE_TTL_MS,
      });
      return items;
    })
    .finally(() => {
      if (cache.inFlight.get(key) === promise) {
        cache.inFlight.delete(key);
      }
    });
  cache.inFlight.set(key, promise);
  return promise;
}
