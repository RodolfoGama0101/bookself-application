import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBookselfClient } from './client.ts';

describe('createBookselfClient', () => {
  it('calls GET /health without auth header when no token provider is configured', async () => {
    let capturedUrl = '';
    let capturedAuth: string | null = null;

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedUrl = req.url;
      capturedAuth = req.headers.get('Authorization');

      return new Response(JSON.stringify({ status: 'ok', service: 'bookself-api' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      fetch: mockFetch,
    });

    const { data, error } = await client.GET('/health');
    assert.equal(error, undefined);
    assert.equal(capturedUrl, 'http://localhost:8080/health');
    assert.equal(capturedAuth, null);
    assert.deepEqual(data, { status: 'ok', service: 'bookself-api' });
  });

  it('injects Authorization Bearer header when getAuthToken returns a token', async () => {
    let capturedAuth: string | null = null;

    const mockFetch: typeof globalThis.fetch = async (input) => {
      const req = input instanceof Request ? input : new Request(input);
      capturedAuth = req.headers.get('Authorization');

      return new Response(
        JSON.stringify({
          uid: 'user-123',
          email: 'user@example.com',
          displayName: 'Rodolfo',
          timezone: 'America/Sao_Paulo',
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      );
    };

    const client = createBookselfClient({
      baseUrl: 'http://localhost:8080',
      getAuthToken: async () => 'dev:user-123',
      fetch: mockFetch,
    });

    const { data, error } = await client.GET('/v1/me');
    assert.equal(error, undefined);
    assert.equal(capturedAuth, 'Bearer dev:user-123');
    assert.equal(data?.uid, 'user-123');
  });
});
