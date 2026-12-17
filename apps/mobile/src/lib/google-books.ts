import type { BookselfClient } from '@bookself/api-client';
import {
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  searchPublicBooksFallback,
} from '@bookself/shared';

export interface SearchMobileGoogleBooksOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
}

export async function searchMobileGoogleBooks(
  query: string,
  options: SearchMobileGoogleBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 6));

  if (options.apiOnline && options.client) {
    let validationError: Error | null = null;
    try {
      const { data, error, response } = await options.client.GET('/v1/books/search', {
        params: { query: { q: trimmed, limit } },
      });
      if (!error && data?.items) {
        return data.items;
      }
      if (response.status === 400) {
        validationError = new Error(
          extractApiErrorMessage(error, 'Consulta inválida para busca de livros.'),
        );
      }
    } catch {
      // Fallback direto para provedores públicos em modo offline/local
    }
    if (validationError) {
      throw validationError;
    }
  }

  return searchPublicBooksFallback(trimmed, { limit });
}
