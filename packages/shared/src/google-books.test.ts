import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeGoogleBooksCoverUrl, parseGoogleBooksResponse } from './google-books.ts';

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
