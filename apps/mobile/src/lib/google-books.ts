import type { BookselfClient } from '@bookself/api-client';
import { type GoogleBookSuggestion, parseGoogleBooksResponse } from '@bookself/shared';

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
    try {
      const { data, error } = await options.client.GET('/v1/books/search', {
        params: { query: { q: trimmed, limit } },
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch {
      // Fallback direto para Google Books API em modo offline/local
    }
  }

  const params = new URLSearchParams({
    q: trimmed,
    maxResults: String(limit),
    printType: 'books',
  });
  const response = await fetch(`https://www.googleapis.com/books/v1/volumes?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`Erro ao consultar Google Books (${response.status})`);
  }

  const json: unknown = await response.json();
  return parseGoogleBooksResponse(json);
}
