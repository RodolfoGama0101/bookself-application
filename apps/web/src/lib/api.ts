import { createBookselfClient } from '@bookself/api-client';

const DEFAULT_API_URL = 'http://localhost:8080';

export function getApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (configured !== undefined) {
    return configured.trim();
  }
  return process.env.NODE_ENV === 'production' ? '' : DEFAULT_API_URL;
}

export function isApiConfigured(): boolean {
  return getApiBaseUrl().length > 0;
}

export function createWebApiClient(getAuthToken?: () => Promise<string | null> | string | null) {
  return createBookselfClient({
    baseUrl: getApiBaseUrl(),
    ...(getAuthToken ? { getAuthToken } : {}),
  });
}
