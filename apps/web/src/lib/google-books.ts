import type { BookselfClient } from '@bookself/api-client';
import { type GoogleBookSuggestion, parseGoogleBooksResponse } from '@bookself/shared';

export interface SearchGoogleBooksOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
  signal?: AbortSignal;
}

export async function searchGoogleBooks(
  query: string,
  options: SearchGoogleBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 8));

  if (options.apiOnline && options.client) {
    try {
      const { data, error } = await options.client.GET('/v1/books/search', {
        params: { query: { q: trimmed, limit } },
        ...(options.signal ? { signal: options.signal } : {}),
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fallback direto para a Google Books API caso o backend esteja indisponível
    }
  }

  const params = new URLSearchParams({
    q: trimmed,
    maxResults: String(limit),
    printType: 'books',
  });
  const response = await fetch(
    `https://www.googleapis.com/books/v1/volumes?${params.toString()}`,
    options.signal ? { signal: options.signal } : undefined,
  );
  if (!response.ok) {
    throw new Error(`Erro ao consultar Google Books (${response.status})`);
  }

  const json: unknown = await response.json();
  return parseGoogleBooksResponse(json);
}
