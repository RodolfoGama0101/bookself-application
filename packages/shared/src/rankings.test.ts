import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRankingId,
  buildRankingYearOptions,
  compareByRankSummary,
  formatAllTimeRankBadge,
  formatYearRankBadge,
  getPrimaryYearRank,
  moveItemInArray,
  parseRankingId,
  suggestRankingYear,
} from './rankings.ts';

test('buildRankingId and parseRankingId round-trip valid IDs', () => {
  assert.equal(buildRankingId('book', 'all_time'), 'book_all_time');
  assert.equal(buildRankingId('book', 'year', 2026), 'book_2026');
  assert.equal(buildRankingId('movie', 'all_time'), 'movie_all_time');
  assert.equal(buildRankingId('movie', 'year', 2024), 'movie_2024');

  assert.deepEqual(parseRankingId('book_all_time'), {
    mediaType: 'book',
    scope: 'all_time',
    year: null,
  });
  assert.deepEqual(parseRankingId('movie_2025'), {
    mediaType: 'movie',
    scope: 'year',
    year: 2025,
  });
  assert.equal(parseRankingId('series_2025'), null);
  assert.equal(parseRankingId('book_1800'), null);
  assert.equal(parseRankingId('invalid'), null);
});

test('getPrimaryYearRank picks the most recent year and formats badges', () => {
  const summary = {
    allTimePosition: 3,
    years: [
      { year: 2023, position: 5 },
      { year: 2026, position: 1 },
      { year: 2024, position: 2 },
    ],
  };

  const primary = getPrimaryYearRank(summary);
  assert.deepEqual(primary, { year: 2026, position: 1 });
  assert.equal(formatYearRankBadge(primary!), '#1 · 2026');
  assert.equal(formatAllTimeRankBadge(3), '#3 Geral');
});

test('compareByRankSummary prioritizes all-time, then latest year, then unranked', () => {
  const items = [
    { id: 'unranked', rankSummary: null },
    {
      id: 'year2024',
      rankSummary: { allTimePosition: null, years: [{ year: 2024, position: 1 }] },
    },
    {
      id: 'year2026-2',
      rankSummary: { allTimePosition: null, years: [{ year: 2026, position: 2 }] },
    },
    {
      id: 'year2026-1',
      rankSummary: { allTimePosition: null, years: [{ year: 2026, position: 1 }] },
    },
    { id: 'alltime-2', rankSummary: { allTimePosition: 2, years: [] } },
    { id: 'alltime-1', rankSummary: { allTimePosition: 1, years: [{ year: 2024, position: 4 }] } },
  ];

  items.sort((a, b) => compareByRankSummary(a.rankSummary, b.rankSummary));
  assert.deepEqual(
    items.map((item) => item.id),
    ['alltime-1', 'alltime-2', 'year2026-1', 'year2026-2', 'year2024', 'unranked'],
  );
});

test('suggestRankingYear falls back cleanly and moveItemInArray preserves elements', () => {
  assert.equal(suggestRankingYear('2024-08-15T12:00:00Z', 2026), 2024);
  assert.equal(suggestRankingYear(null, 2026), 2026);
  assert.equal(suggestRankingYear('not-a-date', 2025), 2025);

  assert.deepEqual(buildRankingYearOptions([2023, 2025], 2026), [2026, 2025, 2023]);
  assert.deepEqual(moveItemInArray(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveItemInArray(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveItemInArray(['a', 'b'], -1, 1), ['a', 'b']);
});
