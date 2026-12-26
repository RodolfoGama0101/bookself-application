import { searchGoogleBooks, type SearchGoogleBooksOptions } from '@bookself/api-client';
import {
  extractApiErrorMessage,
  type GoogleBookSuggestion,
  searchPublicBooksFallback,
} from '@bookself/shared';

export type SearchMobileGoogleBooksOptions = Omit<
  SearchGoogleBooksOptions<GoogleBookSuggestion>,
  'fetchFn' | 'fallbackSearch' | 'extractErrorMessage'
>;

export function searchMobileGoogleBooks(
  query: string,
  options: SearchMobileGoogleBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  return searchGoogleBooks<GoogleBookSuggestion>(query, {
    ...options,
    limit: options.limit ?? 6,
    fallbackSearch: searchPublicBooksFallback,
    extractErrorMessage: extractApiErrorMessage,
  });
}
