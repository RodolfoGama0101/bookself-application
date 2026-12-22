import type { BookselfClient } from '@bookself/api-client';
import {
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  searchPublicBooksFallback,
} from '@bookself/shared';

export interface SearchGoogleBooksOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
}

const BOOK_SEARCH_CACHE_TTL_MS = 3 * 60_000;
const BOOK_SEARCH_MAX_ENTRIES = 50;

interface BookCacheEntry {
  items: GoogleBookSuggestion[];
  expiresAt: number;
}

interface BookCacheStore {
  entries: Map<string, BookCacheEntry>;
  inFlight: Map<string, Promise<GoogleBookSuggestion[]>>;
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

function setBoundedBookEntry(map: Map<string, BookCacheEntry>, key: string, entry: BookCacheEntry) {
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

export async function searchGoogleBooks(
  query: string,
  options: SearchGoogleBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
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
      return cached.items;
    }
    const existing = cache.inFlight.get(key);
    if (existing && !options.signal) {
      return existing;
    }
  }

  const execute = async (): Promise<GoogleBookSuggestion[]> => {
    if (options.apiOnline && options.client) {
      let validationError: Error | null = null;
      try {
        const { data, error, response } = await options.client.GET('/v1/books/search', {
          params: { query: { q: trimmed, limit } },
          ...(options.signal ? { signal: options.signal } : {}),
        });
        if (!error && data?.items) {
          return data.items;
        }
        if (response.status === 400) {
          validationError = new Error(
            extractApiErrorMessage(error, 'Consulta inválida para busca de livros.'),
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

    return searchPublicBooksFallback(trimmed, {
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
