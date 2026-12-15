import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createBookQuoteSchema, sortBooks, type SortableBook } from './books.ts';

describe('createBookQuoteSchema', () => {
  it('validates and normalizes optional fields', () => {
    const parsed = createBookQuoteSchema.safeParse({
      text: '  Aquele que teme a Deus não precisa temer mais ninguém.  ',
      page: 42,
      chapter: '  Capítulo 4  ',
      note: '   ',
    });

    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.text, 'Aquele que teme a Deus não precisa temer mais ninguém.');
      assert.equal(parsed.data.page, 42);
      assert.equal(parsed.data.chapter, 'Capítulo 4');
      assert.equal(parsed.data.note, null);
    }
  });

  it('rejects empty text and invalid page numbers', () => {
    assert.equal(createBookQuoteSchema.safeParse({ text: '   ' }).success, false);
    assert.equal(createBookQuoteSchema.safeParse({ text: 'Citação', page: 0 }).success, false);
    assert.equal(createBookQuoteSchema.safeParse({ text: 'Citação', page: 50001 }).success, false);
  });
});

describe('sortBooks', () => {
  const sample: SortableBook[] = [
    {
      id: 'b1',
      title: 'Zênite',
      rating: 4,
      updatedAt: '2026-12-10T10:00:00Z',
      details: { currentPage: 50, totalPages: 100 },
    },
    {
      id: 'b2',
      title: 'A Cidade de Deus',
      rating: null,
      updatedAt: '2026-12-12T10:00:00Z',
      details: { currentPage: 80, totalPages: 100 },
    },
    {
      id: 'b3',
      title: 'Confissões',
      rating: 5,
      updatedAt: '2026-12-11T10:00:00Z',
      details: { currentPage: 20, totalPages: 200 },
    },
  ];

  it('sorts by title ascending', () => {
    assert.deepEqual(
      sortBooks(sample, 'title_asc').map((item) => item.id),
      ['b2', 'b3', 'b1'],
    );
  });

  it('sorts by rating descending with unrated last', () => {
    assert.deepEqual(
      sortBooks(sample, 'rating_desc').map((item) => item.id),
      ['b3', 'b1', 'b2'],
    );
  });

  it('sorts by progress percentage descending', () => {
    assert.deepEqual(
      sortBooks(sample, 'progress_desc').map((item) => item.id),
      ['b2', 'b1', 'b3'],
    );
  });

  it('sorts by updatedAt descending by default', () => {
    assert.deepEqual(
      sortBooks(sample, 'updated_desc').map((item) => item.id),
      ['b2', 'b3', 'b1'],
    );
  });
});
