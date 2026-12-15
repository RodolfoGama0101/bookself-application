import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateBibleSummaryMetrics,
  calculateBooksSummaryFromItems,
  calculateMediaSummaryFromItems,
  combineDashboardStreaks,
  type DashboardBibleSummaryData,
  type DashboardReadingSummaryData,
  type DashboardSummaryData,
  estimateBibleRemainingMinutes,
  estimateBookRemainingMinutes,
  formatRemainingReadingTime,
  getInvalidatedDomainsForMutation,
  pickFeaturedQuote,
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

  it('estimates remaining reading time for books and bible chapters', () => {
    assert.equal(estimateBookRemainingMinutes(184, 270), 172);
    assert.equal(estimateBookRemainingMinutes(270, 270), null);
    assert.equal(estimateBookRemainingMinutes(10, 0), null);

    assert.equal(formatRemainingReadingTime(3), '< 5 min restantes');
    assert.equal(formatRemainingReadingTime(35), '~35 min restantes');
    assert.equal(formatRemainingReadingTime(120), '~2h restantes');
    assert.equal(formatRemainingReadingTime(105), '~1h 45m restantes');

    assert.equal(estimateBibleRemainingMinutes(3), 9);
    assert.equal(estimateBibleRemainingMinutes(0), 0);
  });

  it('combines reading and bible streaks across the 7-day window', () => {
    const reading: DashboardReadingSummaryData = {
      currentStreakDays: 2,
      longestStreakDays: 5,
      today: '2026-12-14',
      recentDays: {
        '2026-12-13': 15,
        '2026-12-14': 20,
      },
      weeklyPagesRead: 35,
      recentActivity: [],
      featuredQuote: null,
    };
    const bible: DashboardBibleSummaryData = {
      activePlanId: 'p1',
      activePlanName: 'Anual',
      chaptersRead: 10,
      totalChapters: 1189,
      completedBooks: 0,
      oldTestamentChaptersRead: 10,
      newTestamentChaptersRead: 0,
      bookChapterCounts: { GEN: 10 },
      currentStreakDays: 1,
      longestStreakDays: 6,
      today: '2026-12-14',
      recentDays: {
        '2026-12-12': 3,
      },
    };

    const combined = combineDashboardStreaks(reading, bible);
    assert.equal(combined.currentStreakDays, 3);
    assert.equal(combined.longestStreakDays, 6);
    assert.equal(combined.weekDays.length, 7);
    assert.equal(combined.weekDays[6]?.isToday, true);
    assert.equal(combined.weekDays[6]?.active, true);
    assert.equal(combined.weekDays[4]?.active, true);
    assert.equal(combined.weekDays[0]?.active, false);
  });

  it('prefers summary featured quote and falls back to most recent book note', () => {
    const summaryQuote = {
      text: 'A humildade não é pensar menos de si mesmo.',
      sourceTitle: 'Cristianismo Puro e Simples',
      sourceAuthor: 'C. S. Lewis',
    };
    const books = [
      {
        title: 'Livro Antigo',
        notes: 'Nota antiga',
        updatedAt: '2026-12-10T10:00:00Z',
        details: { author: 'Autor 1' },
      },
      {
        title: 'Livro Recente',
        notes: 'Nota recente',
        updatedAt: '2026-12-14T10:00:00Z',
        details: { author: 'Autor 2' },
      },
    ];

    assert.deepEqual(pickFeaturedQuote(books, summaryQuote), summaryQuote);
    assert.deepEqual(pickFeaturedQuote(books, null), {
      text: 'Nota recente',
      sourceTitle: 'Livro Recente',
      sourceAuthor: 'Autor 2',
    });
    assert.equal(pickFeaturedQuote([{ title: 'Sem nota', details: { author: 'A' } }], null), null);
  });
});
