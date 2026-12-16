import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCollectionMonogram,
  buildCollectionSharePath,
  buildCollectionShareUrl,
  type CollectionLibraryItemLike,
  type CollectionLike,
  computeCollectionStats,
  filterCollections,
  formatCollectionShareText,
  formatCollectionTypeBreakdown,
} from './collections.ts';

function makeCollection(overrides: Partial<CollectionLike> = {}): CollectionLike {
  return {
    id: 'col-1',
    name: 'Favoritos 2026',
    description: 'Livros e filmes escolhidos',
    status: 'active',
    allowedTypes: [],
    itemCount: 0,
    previewItems: [],
    shareId: null,
    sharedAt: null,
    ...overrides,
  };
}

function makeItem(overrides: Partial<CollectionLibraryItemLike> = {}): CollectionLibraryItemLike {
  return {
    id: 'item-1',
    type: 'book',
    title: 'Cristianismo Puro e Simples',
    coverUrl: 'https://example.com/1.jpg',
    status: 'planned',
    rating: null,
    collectionIds: ['col-1'],
    updatedAt: '2026-12-10T10:00:00Z',
    ...overrides,
  };
}

describe('computeCollectionStats', () => {
  it('handles empty collections with zero stats and empty mosaic', () => {
    const col = makeCollection();
    const stats = computeCollectionStats(col, []);
    assert.equal(stats.totalItems, 0);
    assert.equal(stats.knownItemsCount, 0);
    assert.equal(stats.completedCount, 0);
    assert.equal(stats.completionPercent, 0);
    assert.equal(stats.ratedCount, 0);
    assert.equal(stats.averageRating, null);
    assert.deepEqual(stats.typeCounts, { book: 0, movie: 0, series: 0, music: 0 });
    assert.deepEqual(stats.mosaicItems, []);
    assert.equal(stats.isPartialSample, false);
  });

  it('aggregates counts, completion percentage, rounded rating, and up to 4 mosaic slots', () => {
    const col = makeCollection({ itemCount: 5 });
    const items: CollectionLibraryItemLike[] = [
      makeItem({
        id: 'b-1',
        type: 'book',
        status: 'completed',
        rating: 5,
        updatedAt: '2026-12-01T10:00:00Z',
      }),
      makeItem({
        id: 'b-2',
        type: 'book',
        status: 'in_progress',
        rating: 4,
        updatedAt: '2026-12-02T10:00:00Z',
      }),
      makeItem({
        id: 'm-1',
        type: 'movie',
        status: 'completed',
        rating: 5,
        updatedAt: '2026-12-03T10:00:00Z',
      }),
      makeItem({
        id: 's-1',
        type: 'series',
        status: 'planned',
        rating: null,
        updatedAt: '2026-12-04T10:00:00Z',
      }),
      makeItem({
        id: 'a-1',
        type: 'music',
        status: 'completed',
        rating: 4,
        updatedAt: '2026-12-05T10:00:00Z',
      }),
    ];

    const stats = computeCollectionStats(col, items);
    assert.equal(stats.totalItems, 5);
    assert.equal(stats.knownItemsCount, 5);
    assert.equal(stats.completedCount, 3);
    assert.equal(stats.completionPercent, 60);
    assert.equal(stats.ratedCount, 4);
    assert.equal(stats.averageRating, 4.5);
    assert.deepEqual(stats.typeCounts, { book: 2, movie: 1, series: 1, music: 1 });
    assert.deepEqual(
      stats.mosaicItems.map((slot) => slot.id),
      ['a-1', 's-1', 'm-1', 'b-2'],
    );
    assert.equal(stats.isPartialSample, false);
  });

  it('falls back to server previewItems when local library sample is partial', () => {
    const col = makeCollection({
      itemCount: 3,
      previewItems: [
        { id: 'srv-1', type: 'movie', title: 'Filme 1', coverUrl: 'https://example.com/s1.jpg' },
        { id: 'srv-2', type: 'book', title: 'Livro 2', coverUrl: 'https://example.com/s2.jpg' },
      ],
    });
    const stats = computeCollectionStats(col, [makeItem({ id: 'srv-1', type: 'movie' })]);
    assert.equal(stats.totalItems, 3);
    assert.equal(stats.knownItemsCount, 1);
    assert.equal(stats.isPartialSample, true);
    assert.deepEqual(
      stats.mosaicItems.map((slot) => slot.id),
      ['srv-1', 'srv-2'],
    );
  });
});

describe('filterCollections', () => {
  const activeMixed = makeCollection({
    id: 'c-1',
    name: 'Ficção & Fé',
    description: 'Obras para reler',
    allowedTypes: [],
    previewItems: [{ id: 'x1', type: 'book', title: 'Nárnia', coverUrl: null }],
  });
  const activeMoviesOnly = makeCollection({
    id: 'c-2',
    name: 'Cinema Clássico',
    description: 'Lista de sábado',
    allowedTypes: ['movie'],
  });
  const archivedSeries = makeCollection({
    id: 'c-3',
    name: 'Maratona Antiga',
    status: 'archived',
    allowedTypes: ['series'],
  });

  it('filters by status tab, accent-insensitive query, and media type', () => {
    const all = [activeMixed, activeMoviesOnly, archivedSeries];
    assert.deepEqual(
      filterCollections(all, { status: 'active' }).map((c) => c.id),
      ['c-1', 'c-2'],
    );
    assert.deepEqual(
      filterCollections(all, { status: 'archived' }).map((c) => c.id),
      ['c-3'],
    );
    assert.deepEqual(
      filterCollections(all, { status: 'active', query: 'ficcao' }).map((c) => c.id),
      ['c-1'],
    );
    assert.deepEqual(
      filterCollections(all, { status: 'active', mediaType: 'movie' }).map((c) => c.id),
      ['c-2'],
    );
    assert.deepEqual(
      filterCollections(all, { status: 'active', mediaType: 'book' }).map((c) => c.id),
      ['c-1'],
    );
  });
});

describe('collection formatting and share helpers', () => {
  it('formats multi-media breakdown in natural Portuguese singular/plural', () => {
    const entries = formatCollectionTypeBreakdown({ book: 1, movie: 3, series: 0, music: 2 });
    assert.deepEqual(
      entries.map((e) => e.label),
      ['1 livro', '3 filmes', '2 músicas'],
    );
  });

  it('builds 2-character monograms safely across empty, single, and multi-word titles', () => {
    assert.equal(buildCollectionMonogram('Favoritos 2026'), 'F2');
    assert.equal(buildCollectionMonogram('Teologia'), 'TE');
    assert.equal(buildCollectionMonogram('Áudio & Séries'), 'AS');
    assert.equal(buildCollectionMonogram('   '), 'BK');
  });

  it('formats share path, full URL, and summary text', () => {
    assert.equal(buildCollectionSharePath('tok_abc+1'), '/vitrine?id=tok_abc%2B1');
    assert.equal(
      buildCollectionShareUrl('tok_abc123', 'https://bookself.app/'),
      'https://bookself.app/vitrine?id=tok_abc123',
    );
    const summary = formatCollectionShareText(
      {
        name: 'Favoritos 2026',
        itemCount: 4,
        completedCount: 3,
        averageRating: 4.5,
        typeCounts: { book: 2, movie: 2, series: 0, music: 0 },
      },
      'https://bookself.app/vitrine?id=tok_abc123',
    );
    assert.match(summary, /Coleção "Favoritos 2026" no Bookself/);
    assert.match(summary, /4 itens \(2 livros, 2 filmes\)/);
    assert.match(summary, /75% concluído/);
    assert.match(summary, /★ 4\.5/);
  });
});
