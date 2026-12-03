import createClient, { type Middleware } from 'openapi-fetch';
import type { paths } from './generated/schema.ts';

export interface CreateBookselfClientOptions {
  baseUrl: string;
  getAuthToken?: () => Promise<string | null | undefined> | string | null | undefined;
  fetch?: typeof globalThis.fetch;
}

export function createBookselfClient(options: CreateBookselfClientOptions) {
  const client = createClient<paths>({
    baseUrl: options.baseUrl,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  if (options.getAuthToken) {
    const getAuthToken = options.getAuthToken;
    const authMiddleware: Middleware = {
      async onRequest({ request }) {
        const token = await getAuthToken();
        if (token) {
          request.headers.set('Authorization', `Bearer ${token}`);
        }
        return request;
      },
    };
    client.use(authMiddleware);
  }

  return client;
}

export type BookselfClient = ReturnType<typeof createBookselfClient>;
