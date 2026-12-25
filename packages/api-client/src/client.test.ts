import assert from 'node:assert/strict';
import test from 'node:test';
import { BookselfApiError, createBookselfClient } from './client.ts';
import { searchMediaCatalog } from './media-catalog.ts';

test('createBookselfClient retries once on 401 with forced token refresh', async () => {
  const tokens: string[] = [];
  const refreshCalls: boolean[] = [];

  const client = createBookselfClient({
    baseUrl: 'https://api.example.test',
    getAuthToken: (forceRefresh) => {
      refreshCalls.push(Boolean(forceRefresh));
      return forceRefresh ? 'fresh-token' : 'stale-token';
    },
    fetch: async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      const auth = req.headers.get('Authorization') ?? '';
      tokens.push(auth);
      if (auth === 'Bearer stale-token') {
        return new Response(
          JSON.stringify({ error: { code: 'unauthorized', message: 'expired' } }),
          {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      return new Response(JSON.stringify({ status: 'ok', service: 'bookself-api' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const { data, response } = await client.GET('/health');
  assert.equal(response.status, 200);
  assert.equal(data?.status, 'ok');
  assert.deepEqual(tokens, ['Bearer stale-token', 'Bearer fresh-token']);
  assert.deepEqual(refreshCalls, [false, true]);
});

test('createBookselfClient retries GET on 429 respecting Retry-After', async () => {
  let attempts = 0;

  const client = createBookselfClient({
    baseUrl: 'https://api.example.test',
    maxRetryDelayMs: 50,
    fetch: async () => {
      attempts += 1;
      if (attempts === 1) {
        return new Response(
          JSON.stringify({ error: { code: 'rate_limited', message: 'slow down' } }),
          {
            status: 429,
            headers: {
              'Content-Type': 'application/json',
              'Retry-After': '0',
            },
          },
        );
      }
      return new Response(JSON.stringify({ status: 'ok', service: 'bookself-api' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    },
  });

  const { data, response } = await client.GET('/health');
  assert.equal(attempts, 2);
  assert.equal(response.status, 200);
  assert.equal(data?.status, 'ok');
});

test('searchMediaCatalog preserves HTTP status in BookselfApiError', async () => {
  const client = createBookselfClient({
    baseUrl: 'https://api.example.test',
    maxRetryDelayMs: 10,
    fetch: async () =>
      new Response(
        JSON.stringify({ error: { code: 'rate_limited', message: 'Limite atingido' } }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '0',
            'X-Request-ID': 'req-429',
          },
        },
      ),
  });

  await assert.rejects(
    () => searchMediaCatalog(client, 'movie', 'Duna'),
    (err: unknown) => {
      assert.ok(err instanceof BookselfApiError);
      assert.equal(err.status, 429);
      assert.equal(err.code, 'rate_limited');
      assert.equal(err.requestId, 'req-429');
      assert.equal(err.message, 'Limite atingido');
      return true;
    },
  );
});
