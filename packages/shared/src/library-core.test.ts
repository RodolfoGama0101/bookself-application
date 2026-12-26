import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyBookPatchLocally,
  applyMediaPatchLocally,
  buildLocalBook,
  buildLocalMediaItem,
  DEFAULT_BOOKS_FILTER,
  DEFAULT_MEDIA_FILTER,
  isBooksFilterActive,
  isMediaFilterActive,
  matchesBookFilter,
  matchesMediaFilter,
  mergeServerItemsWithPending,
  paginateAccumulatedLocal,
  sortReadingSessionsDesc,
} from './library-core.ts';
import { createPendingEntityId, type OfflineQueueOperation } from './sync.ts';

describe('shared library-core helpers', () => {
  it('detects active books and media filters accurately', () => {
    assert.equal(isBooksFilterActive(DEFAULT_BOOKS_FILTER), false);
    assert.equal(isBooksFilterActive({ ...DEFAULT_BOOKS_FILTER, query: '   ' }), false);
    assert.equal(isBooksFilterActive({ ...DEFAULT_BOOKS_FILTER, query: 'duna' }), true);
    assert.equal(isBooksFilterActive({ ...DEFAULT_BOOKS_FILTER, status: 'completed' }), true);
    assert.equal(isBooksFilterActive({ ...DEFAULT_BOOKS_FILTER, tag: 'ficção' }), true);

    assert.equal(isMediaFilterActive(DEFAULT_MEDIA_FILTER), false);
    assert.equal(isMediaFilterActive({ ...DEFAULT_MEDIA_FILTER, type: 'series' }), true);
    assert.equal(isMediaFilterActive({ ...DEFAULT_MEDIA_FILTER, collectionId: 'col-1' }), true);
  });

  it('builds and patches books and media items clamping progress bounds', () => {
    const now = '2026-12-25T12:00:00.000Z';
    const book = buildLocalBook(
      'book-1',
      {
        title: 'Duna',
        author: 'Frank Herbert',
        totalPages: 680,
        currentPage: 100,
        status: 'in_progress',
        format: 'physical',
        tags: ['sci-fi'],
        notes: '',
      },
      now,
    );
    assert.equal(book.startedAt, now);
    assert.equal(book.finishedAt, null);
    assert.equal(matchesBookFilter(book, { ...DEFAULT_BOOKS_FILTER, query: 'herbert' }), true);
    assert.equal(matchesBookFilter(book, { ...DEFAULT_BOOKS_FILTER, status: 'completed' }), false);

    const updated = applyBookPatchLocally(
      book,
      { currentPage: 999, status: 'completed' },
      '2026-12-26T12:00:00.000Z',
    );
    assert.equal(updated.details.currentPage, 680);
    assert.equal(updated.finishedAt, '2026-12-26T12:00:00.000Z');

    const media = buildLocalMediaItem(
      'media-1',
      {
        type: 'series',
        title: 'Severance',
        creator: 'Dan Erickson',
        totalEpisodes: 10,
        currentEpisode: 2,
        status: 'in_progress',
        tags: [],
        notes: '',
      },
      now,
    );
    assert.equal(matchesMediaFilter(media, { ...DEFAULT_MEDIA_FILTER, type: 'series' }), true);
    const patchedMedia = applyMediaPatchLocally(media, { currentEpisode: 25 }, now);
    assert.equal(patchedMedia.details.currentEpisode, 10);
  });

  it('merges server items preserving pending creates, local updates and deletes', () => {
    const pendingId = createPendingEntityId('book');
    const pendingBook = buildLocalBook(
      pendingId,
      {
        title: 'Offline Book',
        author: 'Autor',
        totalPages: 100,
        currentPage: 0,
        status: 'planned',
        format: 'ebook',
        tags: [],
        notes: '',
      },
      '2026-12-25T10:00:00.000Z',
    );
    const serverKeep = { ...pendingBook, id: 'b1', title: 'Server Keep' };
    const localUpdated = { ...serverKeep, title: 'Local Pending Edit' };
    const serverDeleted = { ...pendingBook, id: 'b2', title: 'Deleted' };

    const queue: OfflineQueueOperation[] = [
      {
        id: 'op-1',
        idempotencyKey: 'k1',
        entityKind: 'book',
        entityId: pendingId,
        label: 'Criar livro offline',
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:00.000Z',
        attempts: 0,
        status: 'pending',
        lastError: null,
        errorKind: null,
        recoverable: true,
        payload: {
          type: 'book:create',
          tempId: pendingId,
          input: {
            title: 'Offline Book',
            author: 'Autor',
            totalPages: 100,
            currentPage: 0,
            status: 'planned',
            format: 'ebook',
            tags: [],
            notes: '',
          },
        },
      },
      {
        id: 'op-2',
        idempotencyKey: 'k2',
        entityKind: 'book',
        entityId: 'b1',
        label: 'Atualizar livro offline',
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:00.000Z',
        attempts: 0,
        status: 'pending',
        lastError: null,
        errorKind: null,
        recoverable: true,
        payload: { type: 'book:update', bookId: 'b1', patch: { title: 'Local Pending Edit' } },
      },
      {
        id: 'op-3',
        idempotencyKey: 'k3',
        entityKind: 'book',
        entityId: 'b2',
        label: 'Remover livro offline',
        createdAt: '2026-12-25T10:00:00.000Z',
        updatedAt: '2026-12-25T10:00:00.000Z',
        attempts: 0,
        status: 'pending',
        lastError: null,
        errorKind: null,
        recoverable: true,
        payload: { type: 'book:delete', bookId: 'b2' },
      },
    ];

    const merged = mergeServerItemsWithPending(
      [serverKeep, serverDeleted],
      [pendingBook, localUpdated],
      'book',
      queue,
    );
    assert.deepEqual(
      merged.map((item) => [item.id, item.title]),
      [
        [pendingId, 'Offline Book'],
        ['b1', 'Local Pending Edit'],
      ],
    );
  });

  it('sorts reading sessions descending and paginates accumulated local slices', () => {
    const sorted = sortReadingSessionsDesc([
      {
        id: '1',
        bookId: 'b1',
        kind: 'reading',
        loggedDate: '2026-12-20',
        createdAt: '2026-12-20T10:00:00Z',
      },
      {
        id: '2',
        bookId: 'b1',
        kind: 'reading',
        loggedDate: '2026-12-22',
        createdAt: '2026-12-22T09:00:00Z',
      },
      {
        id: '3',
        bookId: 'b1',
        kind: 'reading',
        loggedDate: '2026-12-22',
        createdAt: '2026-12-22T12:00:00Z',
      },
    ]);
    assert.deepEqual(
      sorted.map((s) => s.id),
      ['3', '2', '1'],
    );

    const items = Array.from({ length: 5 }, (_, i) => ({
      id: `item-${i}`,
      updatedAt: `2026-12-2${i}T12:00:00Z`,
    }));
    const page1 = paginateAccumulatedLocal(items, 1, 2);
    assert.equal(page1.items.length, 2);
    assert.equal(page1.hasMore, true);
    const page3 = paginateAccumulatedLocal(items, 3, 2);
    assert.equal(page3.items.length, 5);
    assert.equal(page3.hasMore, false);
  });
});
