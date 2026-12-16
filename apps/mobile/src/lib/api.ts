import { createBookselfClient } from '@bookself/api-client';

const DEFAULT_API_URL = 'http://localhost:8080';
const DEFAULT_WEB_URL = 'http://localhost:3000';

export function getMobileApiBaseUrl(): string {
  return process.env.EXPO_PUBLIC_API_URL ?? DEFAULT_API_URL;
}

export function getMobileWebBaseUrl(): string {
  return (process.env.EXPO_PUBLIC_WEB_URL ?? DEFAULT_WEB_URL).replace(/\/+$/, '');
}

export function createMobileApiClient(getAuthToken?: () => Promise<string | null> | string | null) {
  return createBookselfClient({
    baseUrl: getMobileApiBaseUrl(),
    ...(getAuthToken ? { getAuthToken } : {}),
  });
}
