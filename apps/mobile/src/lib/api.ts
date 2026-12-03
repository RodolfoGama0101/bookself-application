import { createBookselfClient } from '@bookself/api-client';

const DEFAULT_API_URL = 'http://localhost:8080';

export function getMobileApiBaseUrl(): string {
  return process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL;
}

export function createMobileApiClient(getAuthToken?: () => Promise<string | null> | string | null) {
  return createBookselfClient({
    baseUrl: getMobileApiBaseUrl(),
    ...(getAuthToken ? { getAuthToken } : {}),
  });
}
