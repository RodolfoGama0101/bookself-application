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
}
