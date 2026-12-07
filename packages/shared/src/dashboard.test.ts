import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateBibleSummaryMetrics,
  calculateBooksSummaryFromItems,
  calculateMediaSummaryFromItems,
  type DashboardBibleSummaryData,
  type DashboardSummaryData,
  getInvalidatedDomainsForMutation,
  shouldLoadDashboardRecentBooks,
} from './dashboard.ts';

describe('dashboard summary helpers', () => {
  it('computes books and media aggregates accurately for large local slices', () => {
    const books = Array.from({ length: 60 }, (_, idx) => ({
      status: (idx % 3 === 0 ? 'in_progress' : idx % 3 === 1 ? 'completed' : 'planned') as
        'in_progress' | 'completed' | 'planned',
      details: { currentPage: idx + 1 },
    }));
    const booksSummary = calculateBooksSummaryFromItems(books);
    assert.deepEqual(booksSummary, {
      total: 60,
      planned: 20,
      inProgress: 20,
      completed: 20,
      pagesReadTotal: 1830,
    });

    const media = Array.from({ length: 55 }, (_, idx) => ({
      type: (idx % 3 === 0 ? 'movie' : idx % 3 === 1 ? 'series' : 'music') as
        'movie' | 'series' | 'music',
      status: (idx % 3 === 0 ? 'planned' : idx % 3 === 1 ? 'in_progress' : 'completed') as
        'planned' | 'in_progress' | 'completed',
    }));
    const mediaSummary = calculateMediaSummaryFromItems(media);
    assert.deepEqual(mediaSummary, {
      total: 55,
      movies: 19,
      series: 18,
      music: 18,
      planned: 19,
      inProgress: 18,
      completed: 18,
    });
  });

  it('computes bible progress metrics from single-doc summary without requiring full plan', () => {
    const bibleSummary: DashboardBibleSummaryData = {
      activePlanId: 'plan-1',
      activePlanName: 'Leitura Anual',
      chaptersRead: 100,
      totalChapters: 1189,
      completedBooks: 3,
      oldTestamentChaptersRead: 60,
      newTestamentChaptersRead: 40,
      bookChapterCounts: { GEN: 50, OBA: 1, JHN: 21, MAT: 28 },
      currentStreakDays: 4,
      longestStreakDays: 7,
      today: '2026-12-05',
      recentDays: { '2026-12-05': 2 },
    };

    const metrics = calculateBibleSummaryMetrics(bibleSummary, null);
    assert.equal(metrics.completedChapters, 100);
    assert.equal(metrics.completedBooks, 3);
    assert.equal(metrics.percentage, 8.4);
    assert.equal(metrics.oldTestament.completed, 60);
    assert.equal(metrics.newTestament.completed, 40);
  });

  it('decides conditional recent books fetch and targeted mutation invalidations', () => {
    const baseSummary: DashboardSummaryData = {
      books: { total: 10, planned: 5, inProgress: 0, completed: 5, pagesReadTotal: 1200 },
      media: {
        total: 4,
        movies: 2,
        series: 1,
        music: 1,
        planned: 1,
        inProgress: 1,
        completed: 2,
      },
      bible: {
        activePlanId: null,
        activePlanName: null,
        chaptersRead: 0,
        totalChapters: 1189,
        completedBooks: 0,
        oldTestamentChaptersRead: 0,
        newTestamentChaptersRead: 0,
        bookChapterCounts: {},
        currentStreakDays: 0,
        longestStreakDays: 0,
        today: '2026-12-05',
        recentDays: {},
      },
      updatedAt: '2026-12-05T10:00:00Z',
    };

    assert.equal(shouldLoadDashboardRecentBooks(baseSummary), false);
    assert.equal(
      shouldLoadDashboardRecentBooks({
        ...baseSummary,
        books: { ...baseSummary.books, inProgress: 2 },
      }),
      true,
    );

    assert.deepEqual(getInvalidatedDomainsForMutation('book:update'), [
      'summary',
      'recentBooks',
      'books',
    ]);
    assert.deepEqual(getInvalidatedDomainsForMutation('media:create'), ['summary', 'media']);
    assert.deepEqual(getInvalidatedDomainsForMutation('bible:toggle_chapters'), [
      'summary',
      'plans',
      'activity',
    ]);
    assert.deepEqual(getInvalidatedDomainsForMutation('collection:change'), ['collections']);
    assert.deepEqual(getInvalidatedDomainsForMutation('collection:membership'), [
      'collections',
      'books',
      'media',
    ]);
    assert.deepEqual(getInvalidatedDomainsForMutation('reading:session_change'), [
      'summary',
      'recentBooks',
      'books',
      'reading',
    ]);
    assert.deepEqual(getInvalidatedDomainsForMutation('reading:goal_change'), ['reading']);
  });
});
