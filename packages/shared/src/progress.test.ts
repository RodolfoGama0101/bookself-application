import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateBookProgress, calculateReadingStreak } from './progress.ts';

describe('calculateBookProgress', () => {
  it('calculates 0%, partial, 100% and clamps values safely', () => {
    const start = calculateBookProgress(0, 300);
    assert.deepEqual(start, {
      currentPage: 0,
      totalPages: 300,
      percentage: 0,
      remainingPages: 300,
      isCompleted: false,
    });

    const partial = calculateBookProgress(150, 400);
    assert.deepEqual(partial, {
      currentPage: 150,
      totalPages: 400,
      percentage: 37.5,
      remainingPages: 250,
      isCompleted: false,
    });

    const over = calculateBookProgress(500, 300);
    assert.deepEqual(over, {
      currentPage: 300,
      totalPages: 300,
      percentage: 100,
      remainingPages: 0,
      isCompleted: true,
    });

    const negative = calculateBookProgress(-10, 0);
    assert.deepEqual(negative, {
      currentPage: 0,
      totalPages: 0,
      percentage: 0,
      remainingPages: 0,
      isCompleted: false,
    });
  });
});

describe('calculateReadingStreak', () => {
  it('returns zero for empty activity', () => {
    assert.deepEqual(calculateReadingStreak([], '2026-12-03'), {
      currentStreakDays: 0,
      longestStreakDays: 0,
      lastReadDate: null,
    });
  });

  it('counts continuous streak including today', () => {
    const res = calculateReadingStreak(
      ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-03'],
      '2026-12-03',
    );
    assert.deepEqual(res, {
      currentStreakDays: 3,
      longestStreakDays: 3,
      lastReadDate: '2026-12-03',
    });
  });

  it('preserves active streak when last read was yesterday', () => {
    const res = calculateReadingStreak(['2026-12-01', '2026-12-02'], '2026-12-03');
    assert.deepEqual(res, {
      currentStreakDays: 2,
      longestStreakDays: 2,
      lastReadDate: '2026-12-02',
    });
  });

  it('resets current streak when broken while keeping longest streak', () => {
    const res = calculateReadingStreak(
      ['2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-20', '2026-11-21'],
      '2026-12-03',
    );
    assert.deepEqual(res, {
      currentStreakDays: 0,
      longestStreakDays: 4,
      lastReadDate: '2026-11-21',
    });
  });
});
