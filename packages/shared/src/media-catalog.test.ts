import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildCreateMediaInputFromSuggestion,
  computeMediaTypeCounts,
  computeNextEpisodeUpdate,
  filterRecommendedDiscoveries,
  formatSeriesPosition,
  getExternalMediaKey,
  pickWatchingNowSeries,
  resolveDiscoverRecommendationContext,
} from './media-catalog.ts';
import type { MediaSearchSuggestion } from './media-search.ts';

const baseSuggestion = (overrides: Partial<MediaSearchSuggestion> = {}): MediaSearchSuggestion => ({
  id: '100',
  type: 'movie',
  kind: 'movie',
  source: 'tmdb',
  title: 'Interestelar',
  creator: 'Christopher Nolan',
  releaseYear: 2014,
  runtimeMinutes: 169,
  totalEpisodes: null,
  genres: ['Ficção científica'],
  description: 'Uma jornada pelo espaço.',
  coverUrl: 'https://image.tmdb.org/t/p/w500/example.jpg',
  externalRating: 8.7,
  ...overrides,
});

describe('computeNextEpisodeUpdate', () => {
  it('returns null for non-series or already completed series', () => {
    assert.equal(
      computeNextEpisodeUpdate({
        type: 'movie',
        status: 'planned',
        details: {},
      }),
      null,
    );
    assert.equal(
      computeNextEpisodeUpdate({
        type: 'series',
        status: 'completed',
        details: { currentEpisode: 10, totalEpisodes: 10 },
      }),
      null,
    );
  });

  it('initializes series at T1 · E1 when starting from zero', () => {
    const next = computeNextEpisodeUpdate({
      type: 'series',
      status: 'planned',
      details: { currentEpisode: 0, totalEpisodes: 10, seriesProgress: null },
    });
    assert.deepEqual(next, {
      patch: {
        currentEpisode: 1,
        seriesProgress: { season: 1, episode: 1 },
        status: 'in_progress',
      },
      displayLabel: 'T1 · E1',
      completed: false,
    });
  });

  it('advances both seriesProgress and currentEpisode when both are tracked', () => {
    const next = computeNextEpisodeUpdate({
      type: 'series',
      status: 'in_progress',
      details: {
        currentEpisode: 11,
        totalEpisodes: 12,
        seriesProgress: { season: 2, episode: 3 },
      },
    });
    assert.deepEqual(next, {
      patch: {
        currentEpisode: 12,
        seriesProgress: { season: 2, episode: 4 },
        status: 'completed',
      },
      displayLabel: 'T2 · E4',
      completed: true,
    });
  });

  it('advances seriesProgress alone when currentEpisode is not tracked', () => {
    const next = computeNextEpisodeUpdate({
      type: 'series',
      status: 'in_progress',
      details: {
        currentEpisode: null,
        totalEpisodes: null,
        seriesProgress: { season: 3, episode: 7 },
      },
    });
    assert.deepEqual(next, {
      patch: {
        seriesProgress: { season: 3, episode: 8 },
        status: 'in_progress',
      },
      displayLabel: 'T3 · E8',
      completed: false,
    });
  });

  it('advances legacy currentEpisode counter without inventing season/episode', () => {
    const next = computeNextEpisodeUpdate({
      type: 'series',
      status: 'in_progress',
      details: { currentEpisode: 5, totalEpisodes: 24, seriesProgress: null },
    });
    assert.deepEqual(next, {
      patch: {
        currentEpisode: 6,
        status: 'in_progress',
      },
      displayLabel: 'Ep. 6',
      completed: false,
    });
  });
});

describe('formatSeriesPosition', () => {
  it('formats season/episode badge and total episode progress', () => {
    assert.deepEqual(
      formatSeriesPosition({
        currentEpisode: 4,
        totalEpisodes: 10,
        seriesProgress: { season: 1, episode: 4 },
      }),
      {
        badge: 'T1 · E4',
        progressLabel: 'Ep. 4 de 10',
        percentage: 40,
        currentEpisode: 4,
        totalEpisodes: 10,
      },
    );
  });

  it('falls back to Ep. N badge when seriesProgress is absent and totalEpisodes is unknown', () => {
    assert.deepEqual(
      formatSeriesPosition({
        currentEpisode: 9,
        totalEpisodes: null,
        seriesProgress: null,
      }),
      {
        badge: 'Ep. 9',
        progressLabel: null,
        percentage: null,
        currentEpisode: 9,
        totalEpisodes: 0,
      },
    );
  });
});

describe('pickWatchingNowSeries', () => {
  it('returns only in_progress series sorted by updatedAt descending', () => {
    const items = [
      {
        id: 'm1',
        type: 'movie' as const,
        status: 'in_progress' as const,
        updatedAt: '2026-12-15T10:00:00Z',
      },
      {
        id: 's1',
        type: 'series' as const,
        status: 'planned' as const,
        updatedAt: '2026-12-15T12:00:00Z',
      },
      {
        id: 's2',
        type: 'series' as const,
        status: 'in_progress' as const,
        updatedAt: '2026-12-14T10:00:00Z',
      },
      {
        id: 's3',
        type: 'series' as const,
        status: 'in_progress' as const,
        updatedAt: '2026-12-15T11:00:00Z',
      },
    ];
    assert.deepEqual(
      pickWatchingNowSeries(items).map((item) => item.id),
      ['s3', 's2'],
    );
  });
});

describe('computeMediaTypeCounts', () => {
  const summary = {
    total: 7,
    movies: 4,
    series: 3,
    planned: 2,
    inProgress: 2,
    completed: 3,
  };

  it('uses summary counts when unfiltered', () => {
    assert.deepEqual(
      computeMediaTypeCounts(
        [],
        summary,
        { type: 'all', status: 'all', query: '', collectionId: '' },
        true,
      ),
      { all: 7, movie: 4, series: 3 },
    );
  });

  it('recomputes counts from loaded items when filtered and fully loaded', () => {
    const items = [
      { type: 'movie' as const },
      { type: 'series' as const },
      { type: 'series' as const },
    ];
    assert.deepEqual(
      computeMediaTypeCounts(
        items,
        summary,
        { type: 'all', status: 'in_progress', query: '', collectionId: '' },
        false,
      ),
      { all: 3, movie: 1, series: 2 },
    );
  });

  it('returns null for other types when collection filter is active and more pages exist', () => {
    assert.deepEqual(
      computeMediaTypeCounts(
        [{ type: 'movie' }, { type: 'movie' }],
        summary,
        { type: 'movie', status: 'all', query: '', collectionId: 'col-1' },
        false,
      ),
      { all: null, movie: 2, series: null },
    );
  });
});

describe('resolveDiscoverRecommendationContext', () => {
  it('matches explicit active filter type', () => {
    const ctx = resolveDiscoverRecommendationContext([], 'series', null);
    assert.equal(ctx.mediaType, 'series');
  });

  it('prioritizes series when user has a series in progress', () => {
    const ctx = resolveDiscoverRecommendationContext(
      [
        { type: 'movie', status: 'completed' },
        { type: 'movie', status: 'completed' },
        { type: 'series', status: 'in_progress' },
      ],
      'all',
      { total: 3, movies: 2, series: 1, planned: 0, inProgress: 1, completed: 2 },
    );
    assert.equal(ctx.mediaType, 'series');
  });

  it('defaults to movies when library is empty', () => {
    const ctx = resolveDiscoverRecommendationContext([], 'all', null);
    assert.equal(ctx.mediaType, 'movie');
  });
});

describe('filterRecommendedDiscoveries', () => {
  it('places unsaved items first, deduplicates, and applies limit', () => {
    const s1 = baseSuggestion({ id: '1', source: 'tmdb', type: 'movie' });
    const s2 = baseSuggestion({ id: '2', source: 'tmdb', type: 'movie', title: 'Duna' });
    const s3 = baseSuggestion({ id: '3', source: 'tmdb', type: 'movie', title: 'Oppenheimer' });
    const saved = new Set([getExternalMediaKey('movie', 'tmdb', '1')]);

    const result = filterRecommendedDiscoveries([s1, s2, s2, s3], saved, 2);
    assert.deepEqual(
      result.map((item) => item.id),
      ['2', '3'],
    );
  });
});

describe('buildCreateMediaInputFromSuggestion', () => {
  it('maps series fields cleanly', () => {
    const series = buildCreateMediaInputFromSuggestion(
      baseSuggestion({
        id: 's1',
        type: 'series',
        kind: 'series',
        source: 'tvmaze',
        runtimeMinutes: 45,
        totalEpisodes: 24,
      }),
      'planned',
    );
    assert.equal(series.success, true);
    if (series.success) {
      assert.equal(series.data.totalEpisodes, 24);
      assert.equal(series.data.currentEpisode, 0);
      assert.equal(series.data.runtimeMinutes, null);
    }
  });

  it('preserves originalTitle when different from localized title', () => {
    const localized = buildCreateMediaInputFromSuggestion(
      baseSuggestion({
        title: 'Vingadores: Ultimato',
        originalTitle: 'Avengers: Endgame',
        source: 'cinemeta',
        id: 'cinemeta-tt4154796',
      }),
      'planned',
    );
    assert.equal(localized.success, true);
    if (localized.success) {
      assert.equal(localized.data.title, 'Vingadores: Ultimato');
      assert.equal(localized.data.originalTitle, 'Avengers: Endgame');
    }

    const same = buildCreateMediaInputFromSuggestion(
      baseSuggestion({
        title: 'Breaking Bad',
        originalTitle: 'breaking bad',
        type: 'series',
        kind: 'series',
        source: 'cinemeta',
        id: 'cinemeta-tt0903747',
      }),
      'planned',
    );
    assert.equal(same.success, true);
    if (same.success) {
      assert.equal(same.data.originalTitle, undefined);
    }
  });
});
