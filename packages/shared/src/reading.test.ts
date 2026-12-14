import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyReadingSessionToBookLocally,
  buildActiveGoalCards,
  buildReadingHeatmapWeeks,
  buildReadingSummaryFromSessions,
  computeReadingStreaks,
  deriveReadingMilestones,
  elapsedSecondsToDurationMinutes,
  formatFocusTimerClock,
  formatReadingGoalSummary,
  getReadingGoalWindow,
  getReadingHeatmapLevel,
  getReadingPeriodPreset,
  type LocalBookForSession,
  type ReadingDailyPointData,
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

  it('supports year preset, focus timer formatting, and duration clamping', () => {
    assert.deepEqual(getReadingPeriodPreset('year', '2026-12-14'), {
      from: '2026-01-01',
      to: '2026-12-14',
    });

    assert.equal(formatFocusTimerClock(0), '00:00');
    assert.equal(formatFocusTimerClock(75), '01:15');
    assert.equal(formatFocusTimerClock(3661), '01:01:01');

    assert.equal(elapsedSecondsToDurationMinutes(10), 1);
    assert.equal(elapsedSecondsToDurationMinutes(1500), 25);
    assert.equal(elapsedSecondsToDurationMinutes(90000), 1440);
  });

  it('computes reading streaks and 52-week / 12-week heatmap grids accurately', () => {
    assert.deepEqual(computeReadingStreaks([], '2026-12-14'), {
      currentStreak: 0,
      bestStreak: 0,
      activeDays: 0,
      totalPages: 0,
      totalDurationMinutes: 0,
    });

    const daily: ReadingDailyPointData[] = [
      // Run of 4 days: Dec 01..04
      {
        date: '2026-12-01',
        pagesRead: 10,
        sessionsCount: 1,
        booksCompleted: 0,
        durationMinutes: 15,
      },
      {
        date: '2026-12-02',
        pagesRead: 25,
        sessionsCount: 1,
        booksCompleted: 0,
        durationMinutes: 25,
      },
      {
        date: '2026-12-03',
        pagesRead: 40,
        sessionsCount: 2,
        booksCompleted: 0,
        durationMinutes: 45,
      },
      {
        date: '2026-12-04',
        pagesRead: 70,
        sessionsCount: 1,
        booksCompleted: 0,
        durationMinutes: 60,
      },
      // Gap on Dec 05..11, then Dec 12..13 (yesterday active -> grace period preserves streak!)
      {
        date: '2026-12-12',
        pagesRead: 15,
        sessionsCount: 1,
        booksCompleted: 0,
        durationMinutes: 20,
      },
      {
        date: '2026-12-13',
        pagesRead: 20,
        sessionsCount: 1,
        booksCompleted: 0,
        durationMinutes: 25,
      },
    ];

    const graceStreak = computeReadingStreaks(daily, '2026-12-14');
    assert.equal(graceStreak.currentStreak, 2);
    assert.equal(graceStreak.bestStreak, 4);
    assert.equal(graceStreak.activeDays, 6);
    assert.equal(graceStreak.totalPages, 180);
    assert.equal(graceStreak.totalDurationMinutes, 190);

    // Broken by Dec 15 if Dec 14 had no reading
    const brokenStreak = computeReadingStreaks(daily, '2026-12-15');
    assert.equal(brokenStreak.currentStreak, 0);
    assert.equal(brokenStreak.bestStreak, 4);

    assert.equal(getReadingHeatmapLevel(0, 0), 0);
    assert.equal(getReadingHeatmapLevel(10, 1), 1);
    assert.equal(getReadingHeatmapLevel(25, 1), 2);
    assert.equal(getReadingHeatmapLevel(40, 2), 3);
    assert.equal(getReadingHeatmapLevel(70, 1), 4);

    const grid52 = buildReadingHeatmapWeeks(daily, '2026-12-14', 52);
    assert.equal(grid52.weeks.length, 52);
    assert.equal(grid52.weeks[0]?.days.length, 7);
    assert.equal(grid52.streaks.currentStreak, 2);
    assert.equal(grid52.streaks.bestStreak, 4);
    assert.ok(grid52.monthLabels.length >= 11);

    // Last week starts Monday 2026-12-14 (Monday is inRange, Tue..Sun are after todayStr)
    const lastWeek = grid52.weeks[grid52.weeks.length - 1];
    assert.equal(lastWeek?.days[0]?.date, '2026-12-14');
    assert.equal(lastWeek?.days[0]?.inRange, true);
    assert.equal(lastWeek?.days[0]?.isToday, true);
    assert.equal(lastWeek?.days[1]?.inRange, false);

    const grid12 = buildReadingHeatmapWeeks(daily, '2026-12-14', 12);
    assert.equal(grid12.weeks.length, 12);
  });

  it('builds active goal cards and derives reading milestones without extra queries', () => {
    const summary = buildReadingSummaryFromSessions({
      sessions: [
        {
          id: 't1',
          bookId: 'b1',
          bookTitle: 'O Peregrino',
          bookAuthor: 'John Bunyan',
          mediaType: 'book',
          kind: 'reading',
          source: 'timer',
          amount: 40,
          unit: 'pages',
          fromPage: 0,
          toPage: 40,
          fromTotalPages: null,
          toTotalPages: null,
          durationMinutes: 30,
          completedBook: true,
          loggedDate: '2026-12-14',
          timezone: 'America/Sao_Paulo',
          note: '',
          createdAt: '2026-12-14T10:00:00Z',
        },
      ],
      goal: {
        metric: 'pages',
        period: 'weekly',
        target: 100,
        active: true,
        updatedAt: '2026-12-01T00:00:00Z',
      },
      today: '2026-12-14',
    });

    const goals = buildActiveGoalCards({
      goalProgress: summary.goal,
      readingSummary: summary,
      heatmapSummary: summary,
      booksCompletedTotal: 3,
      bibleMonthlyChapters: 35,
      bibleSchedule: null,
      todayStr: '2026-12-14',
    });
    assert.equal(goals.length, 3);
    assert.equal(goals[0]?.current, 40);
    assert.equal(goals[1]?.id, 'annual-books');
    assert.equal(goals[1]?.current, 1);
    assert.equal(goals[2]?.id, 'bible-monthly');
    assert.equal(goals[2]?.achieved, true);

    const goalsNoCustom = buildActiveGoalCards({
      goalProgress: null,
      readingSummary: summary,
      heatmapSummary: summary,
      booksCompletedTotal: 2,
      bibleMonthlyChapters: 10,
      bibleSchedule: {
        startDate: '2026-12-01',
        chaptersPerDay: 1,
        frequency: 'daily',
        catchUpPolicy: 'recalculate',
      },
      todayStr: '2026-12-14',
    });
    assert.equal(goalsNoCustom[0]?.title, 'Meta Personalizada');
    assert.equal(goalsNoCustom[2]?.target, 31);
    assert.equal(goalsNoCustom[2]?.achieved, false);

    const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
    const milestones = deriveReadingMilestones({
      bestStreak: 14,
      pagesReadTotal: 1500,
      booksTotal: 4,
      mediaTotal: 2,
      completedChapters: {
        GEN: range(50),
        EXO: range(40),
        LEV: range(27),
        NUM: range(36),
        DEU: range(34),
      },
      hasTimerSession: true,
    });
    assert.equal(milestones.length, 5);
    assert.equal(
      milestones.every((m) => m.unlocked),
      true,
    );

    const partialMilestones = deriveReadingMilestones({
      bestStreak: 3,
      pagesReadTotal: 420,
      booksTotal: 1,
      mediaTotal: 0,
      completedChapters: { GEN: [1, 2] },
      hasTimerSession: false,
    });
    assert.equal(
      partialMilestones.every((m) => !m.unlocked),
      true,
    );
    assert.equal(partialMilestones[1]?.progressLabel, '2/187 caps');
  });
});
