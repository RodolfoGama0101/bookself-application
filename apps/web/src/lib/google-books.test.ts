import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BookselfClient } from '@bookself/api-client';
import { resetGoogleBooksCooldownForTests } from '@bookself/shared';
import { searchGoogleBooks } from './google-books.ts';

describe('searchGoogleBooks', () => {
  it('falls back to Open Library when backend fails and Google Books returns 429', async () => {
    resetGoogleBooksCooldownForTests();

    const mockClient = {
      GET: async () => ({
        data: undefined,
        error: { error: { code: 'upstream_error', message: 'failed' } },
        response: new Response(null, { status: 502 }),
      }),
    } as unknown as BookselfClient;

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('https://www.googleapis.com/books/v1/volumes')) {
        return new Response(null, { status: 429 });
      }
      if (url.startsWith('https://openlibrary.org/search.json')) {
        return new Response(
          JSON.stringify({
            docs: [
              {
                key: '/works/OL34945508W',
                title: 'O Programador Pragmático',
                author_name: ['Andrew Hunt'],
                cover_i: 13770015,
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const items = await searchGoogleBooks('O Programador Pragmático', {
      client: mockClient,
      apiOnline: true,
      fetchFn: mockFetch,
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.title, 'O Programador Pragmático');
    resetGoogleBooksCooldownForTests();
  });

  it('propagates 400 validation errors from the backend instead of hiding them behind fallback', async () => {
    resetGoogleBooksCooldownForTests();

    const mockClient = {
      GET: async () => ({
        data: undefined,
        error: {
          error: { code: 'validation_error', message: 'isbn must have a valid check digit' },
        },
        response: new Response(null, { status: 400 }),
      }),
    } as unknown as BookselfClient;

    await assert.rejects(
      () =>
        searchGoogleBooks('isbn:1234567890', {
          client: mockClient,
          apiOnline: true,
        }),
      /isbn must have a valid check digit/,
    );
  });
});
