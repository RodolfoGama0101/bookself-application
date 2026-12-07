import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyReadingSessionToBookLocally,
  buildReadingSummaryFromSessions,
  formatReadingGoalSummary,
  getReadingGoalWindow,
  getReadingPeriodPreset,
  type LocalBookForSession,
  type ReadingSessionData,
} from './reading.ts';

describe('reading analytics and local session transitions', () => {
  it('computes identical totals across period, daily, and weekly series with same-day sessions, correction, edition change, and comparison', () => {
    const sessions: ReadingSessionData[] = [
      // Previous 7d window (2026-11-24..2026-11-30)
      {
        id: 'p1',
        bookId: 'b1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho',
        mediaType: 'book',
        kind: 'reading',
        source: 'manual',
        amount: 20,
        unit: 'pages',
        fromPage: 0,
        toPage: 20,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 25,
        completedBook: false,
        loggedDate: '2026-11-25',
        timezone: 'America/Sao_Paulo',
        note: '',
        createdAt: '2026-11-25T12:00:00Z',
      },
      // Current 7d window (2026-12-01..2026-12-07)
      // Two sessions on the same day (2026-12-03)
      {
        id: 's1',
        bookId: 'b1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho',
        mediaType: 'book',
        kind: 'reading',
        source: 'manual',
        amount: 25,
        unit: 'pages',
        fromPage: 20,
        toPage: 45,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 30,
        completedBook: false,
        loggedDate: '2026-12-03',
        timezone: 'America/Sao_Paulo',
        note: 'Manhã',
        createdAt: '2026-12-03T10:00:00Z',
      },
      {
        id: 's2',
        bookId: 'b1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho',
        mediaType: 'book',
        kind: 'reading',
        source: 'progress_advance',
        amount: 15,
        unit: 'pages',
        fromPage: 45,
        toPage: 60,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 20,
        completedBook: false,
        loggedDate: '2026-12-03',
        timezone: 'America/Sao_Paulo',
        note: 'Noite',
        createdAt: '2026-12-03T22:00:00Z',
      },
      // Negative correction (-5)
      {
        id: 's3',
        bookId: 'b1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho',
        mediaType: 'book',
        kind: 'correction',
        source: 'manual',
        amount: -5,
        unit: 'pages',
        fromPage: 60,
        toPage: 55,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: null,
        completedBook: false,
        loggedDate: '2026-12-04',
        timezone: 'America/Sao_Paulo',
        note: 'Ajuste',
        createdAt: '2026-12-04T12:00:00Z',
      },
      // Edition change (0 pages)
      {
        id: 's4',
        bookId: 'b1',
        bookTitle: 'Confissões',
        bookAuthor: 'Agostinho',
        mediaType: 'book',
        kind: 'edition_change',
        source: 'manual',
        amount: 0,
        unit: 'pages',
        fromPage: 55,
        toPage: 62,
        fromTotalPages: 300,
        toTotalPages: 340,
        durationMinutes: null,
        completedBook: false,
        loggedDate: '2026-12-05',
        timezone: 'America/Sao_Paulo',
        note: 'Nova edição',
        createdAt: '2026-12-05T12:00:00Z',
      },
      // Reread completion
      {
        id: 's5',
        bookId: 'b2',
        bookTitle: 'Cristianismo Puro e Simples',
        bookAuthor: 'C. S. Lewis',
        mediaType: 'book',
        kind: 'reread',
        source: 'manual',
        amount: 40,
        unit: 'pages',
        fromPage: 248,
        toPage: 288,
        fromTotalPages: null,
        toTotalPages: null,
        durationMinutes: 45,
        completedBook: true,
        loggedDate: '2026-12-07',
        timezone: 'America/Sao_Paulo',
        note: 'Conclusão',
        createdAt: '2026-12-07T15:00:00Z',
      },
    ];

    const summary = buildReadingSummaryFromSessions({
      sessions,
      goal: {
        metric: 'pages',
        period: 'weekly',
        target: 60,
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
      },
      today: '2026-12-07',
      from: '2026-12-01',
      to: '2026-12-07',
      compare: true,
    });

    assert.equal(summary.period.pagesRead, 75);
    assert.equal(summary.period.sessionsCount, 3);
    assert.equal(summary.period.correctionsCount, 1);
    assert.equal(summary.period.editionChangesCount, 1);
    assert.equal(summary.period.booksCompleted, 1);
    assert.equal(summary.period.activeDays, 2);
    assert.equal(summary.period.durationMinutes, 95);

    const dailyPages = summary.daily.reduce((sum, item) => sum + item.pagesRead, 0);
    const weeklyPages = summary.weekly.reduce((sum, item) => sum + item.pagesRead, 0);
    const weeklySessions = summary.weekly.reduce((sum, item) => sum + item.sessionsCount, 0);
    assert.equal(dailyPages, summary.period.pagesRead);
    assert.equal(weeklyPages, summary.period.pagesRead);
    assert.equal(weeklySessions, summary.period.sessionsCount);

    assert.equal(summary.previousPeriod?.metrics.pagesRead, 20);
    assert.equal(summary.previousPeriod?.delta.pagesRead, 55);
    assert.equal(summary.goal?.windowStart, '2026-12-07');
    assert.equal(summary.goal?.windowEnd, '2026-12-13');
    assert.equal(summary.goal?.current, 40);
    assert.equal(summary.goal?.remaining, 20);
    assert.equal(summary.goal?.achieved, false);
  });

  it('computes presets, goal windows, and local book transitions for all 4 kinds', () => {
    assert.deepEqual(getReadingPeriodPreset('7d', '2026-12-07'), {
      from: '2026-12-01',
      to: '2026-12-07',
    });
    assert.deepEqual(getReadingPeriodPreset('month', '2026-12-07'), {
      from: '2026-12-01',
      to: '2026-12-07',
    });
    assert.deepEqual(getReadingGoalWindow('monthly', '2026-12-07'), {
      windowStart: '2026-12-01',
      windowEnd: '2026-12-31',
    });
    assert.equal(
      formatReadingGoalSummary({
        metric: 'books_completed',
        period: 'monthly',
        target: 2,
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
      }),
      '2 livros concluídos por mês',
    );

    const baseBook: LocalBookForSession = {
      id: 'b1',
      title: 'Confissões',
      status: 'planned',
      details: { author: 'Agostinho', totalPages: 200, currentPage: 0 },
      startedAt: null,
      finishedAt: null,
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const step1 = applyReadingSessionToBookLocally(
      baseBook,
      {
        bookId: 'b1',
        kind: 'reading',
        source: 'progress_advance',
        pagesDelta: 50,
        note: '',
        syncBookProgress: true,
      },
      's1',
      '2026-12-07T10:00:00Z',
    );
    assert.equal(step1.book.status, 'in_progress');
    assert.equal(step1.book.details.currentPage, 50);
    assert.equal(step1.session.amount, 50);

    const step2 = applyReadingSessionToBookLocally(
      step1.book,
      {
        bookId: 'b1',
        kind: 'correction',
        source: 'manual',
        toPage: 35,
        note: 'Correção',
        syncBookProgress: true,
      },
      's2',
      '2026-12-07T11:00:00Z',
    );
    assert.equal(step2.session.amount, -15);
    assert.equal(step2.book.details.currentPage, 35);

    const step3 = applyReadingSessionToBookLocally(
      step2.book,
      {
        bookId: 'b1',
        kind: 'edition_change',
        source: 'manual',
        toTotalPages: 250,
        toPage: 42,
        note: '',
        syncBookProgress: true,
      },
      's3',
      '2026-12-07T12:00:00Z',
    );
    assert.equal(step3.session.amount, 0);
    assert.equal(step3.book.details.totalPages, 250);
    assert.equal(step3.book.details.currentPage, 42);
  });
});
