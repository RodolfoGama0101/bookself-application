import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractQueryIsbn,
  normalizeBookIsbn,
  normalizeGoogleBooksCoverUrl,
  parseGoogleBooksResponse,
  rankAndDedupeGoogleBooks,
  resetGoogleBooksCooldownForTests,
  searchPublicBooksFallback,
} from './google-books.ts';

describe('normalizeGoogleBooksCoverUrl', () => {
  it('upgrades http to https and removes edge=curl parameter', () => {
    const normalized = normalizeGoogleBooksCoverUrl(
      'http://books.google.com/books/content?id=abc123&printsec=frontcover&img=1&zoom=1&edge=curl&source=gbs_api',
    );
    assert.equal(
      normalized,
      'https://books.google.com/books/content?id=abc123&printsec=frontcover&img=1&zoom=1&source=gbs_api',
    );
  });

  it('returns null for empty or invalid URLs', () => {
    assert.equal(normalizeGoogleBooksCoverUrl(''), null);
    assert.equal(normalizeGoogleBooksCoverUrl(null), null);
    assert.equal(normalizeGoogleBooksCoverUrl('not-a-url'), null);
  });
});

describe('parseGoogleBooksResponse', () => {
  it('normalizes complete Google Books items preferring ISBN_13 and best cover', () => {
    const results = parseGoogleBooksResponse({
      items: [
        {
          id: 'vol-1',
          volumeInfo: {
            title: 'Cristianismo Puro e Simples',
            subtitle: 'Edição especial',
            authors: ['C. S. Lewis'],
            publisher: 'Thomas Nelson Brasil',
            publishedDate: '2017-05-10',
            pageCount: 288,
            categories: ['Religion', 'Christian Theology'],
            description: '<p>Clássico da apologética <b>cristã</b>.</p>',
            language: 'pt-BR',
            industryIdentifiers: [
              { type: 'ISBN_10', identifier: '857860184X' },
              { type: 'ISBN_13', identifier: '9788578601843' },
            ],
            imageLinks: {
              smallThumbnail: 'http://books.google.com/books/content?id=1&zoom=5',
              thumbnail: 'http://books.google.com/books/content?id=1&zoom=1&edge=curl',
              medium: 'http://books.google.com/books/content?id=1&zoom=3&edge=curl',
            },
          },
        },
      ],
    });

    assert.equal(results.length, 1);
    const book = results[0];
    assert.ok(book);
    assert.equal(book.id, 'vol-1');
    assert.equal(book.title, 'Cristianismo Puro e Simples');
    assert.equal(book.subtitle, 'Edição especial');
    assert.equal(book.author, 'C. S. Lewis');
    assert.equal(book.isbn, '9788578601843');
    assert.equal(book.publishYear, 2017);
    assert.equal(book.totalPages, 288);
    assert.equal(book.description, 'Clássico da apologética cristã.');
    assert.equal(book.coverUrl, 'https://books.google.com/books/content?id=1&zoom=3');
    assert.deepEqual(book.categories, ['Religion', 'Christian Theology']);
  });

  it('discards invalid library identifiers such as OCLC/IND/VAND and keeps null isbn', () => {
    const results = parseGoogleBooksResponse({
      items: [
        {
          id: 'vol-2',
          volumeInfo: {
            title: 'Livro Sem ISBN',
            industryIdentifiers: [
              { type: 'OTHER', identifier: 'OCLC:71308668' },
              { type: 'OTHER', identifier: 'IND:30000131728184' },
            ],
          },
        },
        {
          id: 'vol-no-title',
          volumeInfo: {},
        },
      ],
    });

    assert.equal(results.length, 1);
    assert.equal(results[0]?.author, 'Autor desconhecido');
    assert.equal(results[0]?.isbn, null);
    assert.equal(results[0]?.coverUrl, null);
    assert.equal(results[0]?.totalPages, null);
  });
});

describe('normalizeBookIsbn & extractQueryIsbn', () => {
  it('normalizes valid ISBN-10 and ISBN-13 into canonical ISBN-13', () => {
    assert.equal(normalizeBookIsbn('857860184X'), '9788578601843');
    assert.equal(normalizeBookIsbn('978-85-7780-700-0'), '9788577807000');
    assert.equal(normalizeBookIsbn('invalid'), null);
    assert.equal(extractQueryIsbn('isbn:857860184X'), '9788578601843');
    assert.equal(extractQueryIsbn('O Programador Pragmático'), null);
  });
});

describe('rankAndDedupeGoogleBooks', () => {
  it('ranks exact complete Brazilian editions first and drops unrelated noise', () => {
    const items = [
      {
        id: 'noise',
        title: 'Escalavra',
        subtitle: null,
        author: 'Marcelino Freire',
        authors: ['Marcelino Freire'],
        publisher: 'Amarcord',
        publishedDate: '2024',
        publishYear: 2024,
        totalPages: 150,
        isbn: '9786585854177',
        categories: [],
        description: null,
        coverUrl: 'https://example.com/noise.jpg',
        language: 'pt',
      },
      {
        id: 'empty-br',
        title: 'O duque e eu',
        subtitle: null,
        author: 'Julia Quinn',
        authors: ['Julia Quinn'],
        publisher: null,
        publishedDate: '2020',
        publishYear: 2020,
        totalPages: null,
        isbn: '9786555650006',
        categories: [],
        description: null,
        coverUrl: null,
        language: 'pt-BR',
      },
      {
        id: 'complete-br',
        title: 'O duque e eu',
        subtitle: null,
        author: 'Julia Quinn',
        authors: ['Julia Quinn'],
        publisher: 'Editora Arqueiro',
        publishedDate: '2013',
        publishYear: 2013,
        totalPages: 331,
        isbn: '9788580411478',
        categories: [],
        description: 'Um clássico romance.',
        coverUrl: 'https://example.com/duque.jpg',
        language: 'pt-BR',
      },
    ];

    const ranked = rankAndDedupeGoogleBooks(items, 'O Duque e Eu', 8);
    assert.equal(ranked.length, 2);
    assert.equal(ranked[0]?.id, 'complete-br');
    assert.equal(ranked[1]?.id, 'empty-br');
  });
});

describe('searchPublicBooksFallback', () => {
  it('queries Google Books only with langRestrict=pt and falls back to unrestricted when empty', async () => {
    resetGoogleBooksCooldownForTests();
    const requestedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);
      assert.ok(url.startsWith('https://www.googleapis.com/books/v1/volumes'));

      if (url.includes('langRestrict=pt')) {
        return new Response(JSON.stringify({ items: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'cc-1',
              volumeInfo: {
                title: 'Clean Code',
                authors: ['Robert C. Martin'],
                language: 'en',
                pageCount: 464,
              },
            },
          ],
        }),
        { status: 200 },
      );
    };

    const items = await searchPublicBooksFallback('Clean Code', {
      fetchFn: mockFetch,
      now: () => 1_000_000,
    });
    assert.equal(items.length, 1);
    assert.equal(items[0]?.id, 'cc-1');
    assert.equal(requestedUrls.length, 2);
    resetGoogleBooksCooldownForTests();
  });

  it('throws a friendly rate-limit message on 429 and skips repeat calls during cooldown', async () => {
    resetGoogleBooksCooldownForTests();
    let calls = 0;

    const mockFetch: typeof fetch = async () => {
      calls += 1;
      return new Response(null, { status: 429 });
    };

    await assert.rejects(
      () =>
        searchPublicBooksFallback('O Programador Pragmático', {
          fetchFn: mockFetch,
          now: () => 2_000_000,
        }),
      /Limite de consultas atingido no Google Books/,
    );
    await assert.rejects(
      () =>
        searchPublicBooksFallback('Dom Casmurro', {
          fetchFn: mockFetch,
          now: () => 2_010_000,
        }),
      /Limite de consultas atingido no Google Books/,
    );
    assert.equal(calls, 1);
    resetGoogleBooksCooldownForTests();
  });
});
