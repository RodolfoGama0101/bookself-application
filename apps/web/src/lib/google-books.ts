import {
  clearBookSearchCache,
  searchGoogleBooks as searchGoogleBooksCore,
  type SearchGoogleBooksOptions as CoreSearchGoogleBooksOptions,
} from '@bookself/api-client';
import {
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  searchPublicBooksFallback,
} from '@bookself/shared';

export { clearBookSearchCache };

export type SearchGoogleBooksOptions = Omit<
  CoreSearchGoogleBooksOptions<GoogleBookSuggestion>,
  'fallbackSearch' | 'extractErrorMessage'
>;

export function searchGoogleBooks(
  query: string,
  options: SearchGoogleBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  return searchGoogleBooksCore<GoogleBookSuggestion>(query, {
    ...options,
    fallbackSearch: searchPublicBooksFallback,
    extractErrorMessage: extractApiErrorMessage,
  });
}
