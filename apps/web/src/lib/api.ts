import { createBookselfClient } from '@bookself/api-client';

const DEFAULT_API_URL = 'http://localhost:8080';

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL;
}

export function createWebApiClient(getAuthToken?: () => Promise<string | null> | string | null) {
  return createBookselfClient({
    baseUrl: getApiBaseUrl(),
    ...(getAuthToken ? { getAuthToken } : {}),
  });
}
