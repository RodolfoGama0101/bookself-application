import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractQueryIsbn,
  normalizeBookIsbn,
  normalizeGoogleBooksCoverUrl,
  parseGoogleBooksResponse,
  parseOpenLibraryResponse,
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
  it('normalizes complete Google Books items preferring ISBN_13 and medium/thumbnail covers', () => {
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

  it('handles incomplete items safely with sensible fallbacks', () => {
    const results = parseGoogleBooksResponse({
      items: [
        {
          id: 'vol-2',
          volumeInfo: {
            title: 'Livro Sem Metadados',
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

describe('parseOpenLibraryResponse', () => {
  it('normalizes Open Library search docs and prefers queried ISBN when available', () => {
    const results = parseOpenLibraryResponse(
      {
        docs: [
          {
            key: '/works/OL34945508W',
            title: 'O Programador Pragmático',
            subtitle: 'De aprendiz a mestre',
            author_name: ['Andrew Hunt', 'David Thomas'],
            publisher: ['Bookman'],
            first_publish_year: 2010,
            number_of_pages_median: 352,
            isbn: ['020161622X', '9780201616224', '9788577807000'],
            cover_i: 13770015,
            subject: ['Computer science', 'Software engineering'],
            language: ['por'],
            first_sentence: ['Um guia prático para desenvolvimento de software.'],
          },
          {
            key: '/works/OL999W',
            title: '',
          },
        ],
      },
      { preferredIsbn: '9788577807000' },
    );

    assert.equal(results.length, 1);
    const book = results[0];
    assert.ok(book);
    assert.equal(book.id, 'ol:OL34945508W');
    assert.equal(book.title, 'O Programador Pragmático');
    assert.equal(book.subtitle, 'De aprendiz a mestre');
    assert.equal(book.author, 'Andrew Hunt, David Thomas');
    assert.equal(book.publisher, 'Bookman');
    assert.equal(book.publishYear, 2010);
    assert.equal(book.publishedDate, '2010');
    assert.equal(book.totalPages, 352);
    assert.equal(book.isbn, '9788577807000');
    assert.equal(book.coverUrl, 'https://covers.openlibrary.org/b/id/13770015-L.jpg?default=false');
    assert.deepEqual(book.categories, ['Computer science', 'Software engineering']);
    assert.equal(book.description, 'Um guia prático para desenvolvimento de software.');
    assert.equal(book.language, 'por');
  });
});

describe('searchPublicBooksFallback', () => {
  it('falls back to Open Library when Google Books returns 429 and skips Google Books during cooldown', async () => {
    resetGoogleBooksCooldownForTests();
    let now = 1_000_000;
    const requestedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      requestedUrls.push(url);

      if (url.startsWith('https://www.googleapis.com/books/v1/volumes')) {
        return new Response(JSON.stringify({ error: { code: 429 } }), { status: 429 });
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
                isbn: ['9788577807000'],
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const first = await searchPublicBooksFallback('O Programador Pragmático', {
      fetchFn: mockFetch,
      now: () => now,
    });
    assert.equal(first.length, 1);
    assert.equal(first[0]?.title, 'O Programador Pragmático');
    assert.equal(requestedUrls.length, 2);

    now += 10_000;
    const second = await searchPublicBooksFallback('9788577807000', {
      fetchFn: mockFetch,
      now: () => now,
    });
    assert.equal(second.length, 1);
    assert.equal(second[0]?.isbn, '9788577807000');
    assert.equal(requestedUrls.length, 3);
    assert.ok(requestedUrls[2]?.startsWith('https://openlibrary.org/search.json'));

    resetGoogleBooksCooldownForTests();
  });

  it('throws a friendly rate-limit message when both providers return 429', async () => {
    resetGoogleBooksCooldownForTests();

    const mockFetch: typeof fetch = async () => new Response(null, { status: 429 });

    await assert.rejects(
      () =>
        searchPublicBooksFallback('O Programador Pragmático', {
          fetchFn: mockFetch,
          now: () => 2_000_000,
        }),
      /Limite de consultas atingido/,
    );

    resetGoogleBooksCooldownForTests();
  });
});
