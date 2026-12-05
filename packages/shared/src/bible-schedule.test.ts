import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BIBLE_BOOKS, TOTAL_BIBLE_BOOKS, TOTAL_BIBLE_CHAPTERS } from './bible-books.ts';
import {
  buildBibleReadingGuidance,
  CHRONOLOGICAL_BIBLE_SEGMENTS,
  countScheduledReadingDays,
  findNextUnreadChapterForPlan,
  formatBibleReadingBatchLabel,
  getBiblePlanSequence,
  groupBibleChaptersForBatch,
  realignScheduleToToday,
  shiftScheduleForResume,
} from './bible-schedule.ts';

describe('Bible reading plan sequences (ARC)', () => {
  it('covers all 66 books and 1,189 chapters with zero duplicates or gaps in sequential and chronological plans', () => {
    const expectedKeys = new Set<string>();
    for (const book of BIBLE_BOOKS) {
      for (let ch = 1; ch <= book.chapters; ch += 1) {
        expectedKeys.add(`${book.code}:${ch}`);
      }
    }
    assert.equal(expectedKeys.size, TOTAL_BIBLE_CHAPTERS);

    for (const planType of ['sequential', 'chronological'] as const) {
      const sequence = getBiblePlanSequence(planType);
      assert.equal(sequence.length, TOTAL_BIBLE_CHAPTERS, `${planType} length`);

      const seen = new Set<string>();
      const booksSeen = new Set<string>();
      for (const entry of sequence) {
        const key = `${entry.bookCode}:${entry.chapter}`;
        assert.equal(seen.has(key), false, `duplicate ${key} in ${planType}`);
        assert.equal(expectedKeys.has(key), true, `unexpected ${key} in ${planType}`);
        seen.add(key);
        booksSeen.add(entry.bookCode);
      }

      assert.equal(seen.size, TOTAL_BIBLE_CHAPTERS);
      assert.equal(booksSeen.size, TOTAL_BIBLE_BOOKS);
    }

    assert.ok(CHRONOLOGICAL_BIBLE_SEGMENTS.length > 0);
  });

  it('transitions across chronological segments correctly (Gen 11 -> Job 1, Num 36 -> Ps 90 -> Deut 1, Acts 14 -> James 1)', () => {
    const gen11 = findNextUnreadChapterForPlan(
      { GEN: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
      'chronological',
      { bookCode: 'GEN', chapter: 11 },
    );
    assert.equal(gen11?.bookCode, 'JOB');
    assert.equal(gen11?.chapter, 1);

    const num36 = findNextUnreadChapterForPlan({ NUM: [36] }, 'chronological', {
      bookCode: 'NUM',
      chapter: 36,
    });
    assert.equal(num36?.bookCode, 'PSA');
    assert.equal(num36?.chapter, 90);

    const ps90 = findNextUnreadChapterForPlan({ PSA: [90] }, 'chronological', {
      bookCode: 'PSA',
      chapter: 90,
    });
    assert.equal(ps90?.bookCode, 'DEU');
    assert.equal(ps90?.chapter, 1);

    const act14 = findNextUnreadChapterForPlan({ ACT: [14] }, 'chronological', {
      bookCode: 'ACT',
      chapter: 14,
    });
    assert.equal(act14?.bookCode, 'JAS');
    assert.equal(act14?.chapter, 1);
  });

  it('resumes from lastRead saved on another device and preserves sequential vs chronological order', () => {
    const seqNext = findNextUnreadChapterForPlan({ JHN: [1, 2] }, 'sequential', {
      bookCode: 'JHN',
      chapter: 2,
    });
    assert.equal(seqNext?.bookCode, 'JHN');
    assert.equal(seqNext?.chapter, 3);

    const chronNext = findNextUnreadChapterForPlan({ JOB: [1, 2, 3] }, 'chronological', {
      bookCode: 'JOB',
      chapter: 3,
    });
    assert.equal(chronNext?.bookCode, 'JOB');
    assert.equal(chronNext?.chapter, 4);
  });
});

describe('Bible reading schedule & guidance', () => {
  it('guides a new sequential plan on day 1 with grouped daily batch', () => {
    const guidance = buildBibleReadingGuidance(
      {
        planType: 'sequential',
        status: 'active',
        completedCount: 0,
        completedChapters: {},
        startedAt: '2026-12-05T08:00:00Z',
        schedule: {
          startDate: '2026-12-05',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
      },
      '2026-12-05',
    );

    assert.equal(guidance.status, 'on_track');
    assert.equal(guidance.nextChapter?.bookCode, 'GEN');
    assert.equal(guidance.nextChapter?.chapter, 1);
    assert.equal(guidance.todayTargetCount, 3);
    assert.equal(guidance.todaySummaryLabel, 'Gênesis 1–3');
    assert.equal(guidance.behindChapters, 0);
    assert.equal(guidance.upcomingDays.length, 7);
  });

  it('computes cross-book daily batches in chronological plans', () => {
    const guidance = buildBibleReadingGuidance(
      {
        planType: 'chronological',
        status: 'active',
        completedCount: 10,
        completedChapters: { GEN: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
        lastRead: { bookCode: 'GEN', chapter: 10 },
        startedAt: '2026-12-01T08:00:00Z',
        schedule: {
          startDate: '2026-12-03',
          chaptersPerDay: 5,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
      },
      '2026-12-05',
    );

    assert.equal(guidance.status, 'on_track');
    assert.equal(guidance.todaySummaryLabel, 'Gênesis 11 · Jó 1–4');
    assert.deepEqual(
      guidance.todayGroups.map((g) => ({ code: g.bookCode, chapters: g.chapters })),
      [
        { code: 'GEN', chapters: [11] },
        { code: 'JOB', chapters: [1, 2, 3, 4] },
      ],
    );
  });

  it('handles missed days under recalculate vs keep_schedule and supports realignScheduleToToday', () => {
    const basePlan = {
      planType: 'sequential' as const,
      status: 'active',
      completedCount: 3,
      completedChapters: { GEN: [1, 2, 3] },
      lastRead: { bookCode: 'GEN', chapter: 3 },
      startedAt: '2026-12-01T08:00:00Z',
    };

    // Dec 1..4 = 4 missed/past days (12 expected before Dec 5), 3 read -> 9 behind
    const recalc = buildBibleReadingGuidance(
      {
        ...basePlan,
        schedule: {
          startDate: '2026-12-01',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: null,
        },
      },
      '2026-12-05',
    );
    assert.equal(recalc.status, 'behind');
    assert.equal(recalc.behindChapters, 9);
    assert.equal(recalc.todayTargetCount, 3);
    assert.equal(recalc.todaySummaryLabel, 'Gênesis 4–6');

    const keep = buildBibleReadingGuidance(
      {
        ...basePlan,
        schedule: {
          startDate: '2026-12-01',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'keep_schedule',
          pausedAt: null,
        },
      },
      '2026-12-05',
    );
    assert.equal(keep.status, 'behind');
    assert.equal(keep.behindChapters, 9);
    assert.equal(keep.todayTargetCount, 12);
    assert.equal(keep.todaySummaryLabel, 'Gênesis 4–15');

    const realigned = realignScheduleToToday(recalc.schedule, 3, '2026-12-05');
    assert.equal(realigned.startDate, '2026-12-04');
    const afterRealign = buildBibleReadingGuidance(
      { ...basePlan, schedule: realigned },
      '2026-12-05',
    );
    assert.equal(afterRealign.behindChapters, 0);
    assert.equal(afterRealign.status, 'on_track');
  });

  it('freezes progress while paused and shifts startDate cleanly when resumed', () => {
    const paused = buildBibleReadingGuidance(
      {
        planType: 'sequential',
        status: 'active',
        completedCount: 6,
        completedChapters: { GEN: [1, 2, 3, 4, 5, 6] },
        startedAt: '2026-12-01T00:00:00Z',
        schedule: {
          startDate: '2026-12-01',
          chaptersPerDay: 3,
          frequency: 'daily',
          catchUpPolicy: 'recalculate',
          pausedAt: '2026-12-03',
        },
      },
      '2026-12-10',
    );

    assert.equal(paused.status, 'paused');
    assert.equal(paused.todayTargetCount, 0);
    assert.equal(paused.behindChapters, 3); // Frozen at Dec 3 (9 expected - 6 read)

    const resumedSchedule = shiftScheduleForResume(paused.schedule, '2026-12-10');
    assert.equal(resumedSchedule.pausedAt, null);
    assert.equal(resumedSchedule.startDate, '2026-12-08'); // shifted +7 days
  });

  it('supports weekdays, weekends, custom weekdays, scheduled future dates, and completed plans', () => {
    // 2026-12-05 is Saturday, 2026-12-06 is Sunday, 2026-12-07 is Monday
    const weekdaySchedule = {
      startDate: '2026-12-01',
      chaptersPerDay: 3,
      frequency: 'weekdays' as const,
      catchUpPolicy: 'recalculate' as const,
      pausedAt: null,
    };
    assert.equal(countScheduledReadingDays('2026-12-01', '2026-12-07', weekdaySchedule), 5);

    const future = buildBibleReadingGuidance(
      {
        planType: 'sequential',
        status: 'active',
        completedCount: 0,
        completedChapters: {},
        startedAt: '2026-12-05T00:00:00Z',
        schedule: { ...weekdaySchedule, startDate: '2026-12-10' },
      },
      '2026-12-05',
    );
    assert.equal(future.status, 'scheduled');
    assert.equal(future.upcomingDays[0]?.date, '2026-12-10');

    const completedMap = Object.fromEntries(
      BIBLE_BOOKS.map((book) => [
        book.code,
        Array.from({ length: book.chapters }, (_, i) => i + 1),
      ]),
    );
    const done = buildBibleReadingGuidance(
      {
        planType: 'chronological',
        status: 'completed',
        completedCount: TOTAL_BIBLE_CHAPTERS,
        completedChapters: completedMap,
        startedAt: '2026-01-01T00:00:00Z',
        finishedAt: '2026-12-01T00:00:00Z',
      },
      '2026-12-05',
    );
    assert.equal(done.status, 'completed');
    assert.equal(done.nextChapter, null);
    assert.equal(done.remainingChapters, 0);
  });

  it('formats discontinuous and cross-book batches cleanly', () => {
    const seq = getBiblePlanSequence('sequential');
    const grouped = groupBibleChaptersForBatch([seq[0]!, seq[2]!, seq[3]!, seq[50]!]);
    assert.equal(formatBibleReadingBatchLabel(grouped), 'Gênesis 1, 3–4 · Êxodo 1');
  });
});
