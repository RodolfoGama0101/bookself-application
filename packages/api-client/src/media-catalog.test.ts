import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBookselfClient } from './client.ts';
import {
  discoverMediaCatalog,
  MEDIA_CATALOG_UNAVAILABLE,
  searchMediaCatalog,
} from './media-catalog.ts';

describe('media catalog API', () => {
  it('distinguishes an unavailable catalog from an empty, successful retry', async () => {
    let calls = 0;
    const client = createBookselfClient({
      baseUrl: 'https://bookself.test',
      getAuthToken: () => 'dev:synthetic-user',
      fetch: async (input) => {
        const request = new Request(input);
        const url = new URL(request.url);
        assert.equal(url.pathname, '/v1/media/search');
        assert.equal(url.searchParams.get('type'), 'music');
        assert.equal(url.searchParams.get('q'), 'Synthetic title');
        assert.equal(url.searchParams.get('limit'), '12');
        assert.equal(request.headers.get('Authorization'), 'Bearer dev:synthetic-user');
        calls++;
        return calls === 1
          ? Response.json(
              { code: 'upstream_error', message: 'Catalog unavailable' },
              { status: 502 },
            )
          : Response.json({ items: [] });
      },
    });

    await assert.rejects(searchMediaCatalog(client, 'music', '  Synthetic title '), {
      message: MEDIA_CATALOG_UNAVAILABLE,
    });
    assert.deepEqual(await searchMediaCatalog(client, 'music', '  Synthetic title '), []);
    assert.equal(calls, 2);
  });

  it('passes cancellation to discovery and reports an unavailable local catalog', async () => {
    const controller = new AbortController();
    const client = createBookselfClient({
      baseUrl: 'https://bookself.test',
      fetch: async (input) => {
        const request = new Request(input);
        assert.equal(new URL(request.url).pathname, '/v1/media/discover');
        controller.abort();
        request.signal.throwIfAborted();
        throw new Error('discovery request did not receive the abort signal');
      },
    });

    await assert.rejects(discoverMediaCatalog(client, 'movie', { signal: controller.signal }), {
      name: 'AbortError',
    });
    await assert.rejects(discoverMediaCatalog(null, 'movie'), {
      message: MEDIA_CATALOG_UNAVAILABLE,
    });
  });
});
