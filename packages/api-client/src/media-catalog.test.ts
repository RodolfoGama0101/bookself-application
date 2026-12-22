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

  it('caches discover responses, slices smaller limits, and supports bypassCache', async () => {
    let calls = 0;
    const makeItem = (n: number) => ({
      id: `m-${n}`,
      type: 'movie' as const,
      kind: 'movie',
      source: 'tmdb',
      title: `Movie ${n}`,
      creator: null,
      releaseYear: 2024,
      runtimeMinutes: null,
      album: null,
      totalTracks: null,
      totalEpisodes: null,
      genres: [],
      description: null,
      coverUrl: null,
      previewUrl: null,
      externalRating: null,
    });
    const client = createBookselfClient({
      baseUrl: 'https://bookself.test',
      fetch: async () => {
        calls += 1;
        return Response.json({
          items: [makeItem(1), makeItem(2), makeItem(3), makeItem(4)].map((item) => ({
            ...item,
            title: `${item.title} v${calls}`,
          })),
        });
      },
    });

    const full = await discoverMediaCatalog(client, 'movie', { limit: 12 });
    const sliced = await discoverMediaCatalog(client, 'movie', { limit: 2 });
    assert.equal(calls, 1);
    assert.equal(full.length, 4);
    assert.equal(sliced.length, 2);
    assert.equal(sliced[0]?.title, 'Movie 1 v1');

    const refreshed = await discoverMediaCatalog(client, 'movie', {
      limit: 2,
      bypassCache: true,
    });
    assert.equal(calls, 2);
    assert.equal(refreshed[0]?.title, 'Movie 1 v2');
  });

  it('caches normalized searches and coalesces concurrent identical callers with independent aborts', async () => {
    let calls = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = createBookselfClient({
      baseUrl: 'https://bookself.test',
      fetch: async () => {
        calls += 1;
        await gate;
        return Response.json({
          items: [
            {
              id: 's-1',
              type: 'series',
              kind: 'series',
              source: 'tvmaze',
              title: 'The Chosen',
              creator: null,
              releaseYear: 2019,
              runtimeMinutes: null,
              album: null,
              totalTracks: null,
              totalEpisodes: null,
              genres: [],
              description: null,
              coverUrl: null,
              previewUrl: null,
              externalRating: 9.1,
            },
          ],
        });
      },
    });

    const c1 = new AbortController();
    const p1 = searchMediaCatalog(client, 'series', '  The   Chosen ', { signal: c1.signal });
    const p2 = searchMediaCatalog(client, 'series', 'the chosen');
    c1.abort();
    await assert.rejects(p1, { name: 'AbortError' });
    release();
    const res2 = await p2;
    assert.equal(res2.length, 1);
    assert.equal(res2[0]?.title, 'The Chosen');
    assert.equal(calls, 1);

    const cached = await searchMediaCatalog(client, 'series', 'THE CHOSEN');
    assert.equal(cached.length, 1);
    assert.equal(calls, 1);
  });
});
