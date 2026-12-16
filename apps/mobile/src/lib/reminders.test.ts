import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_USER_PREFERENCES } from '@bookself/shared';
import {
  buildReminderSchedulePlan,
  DAILY_BIBLE_REMINDER_ID,
  toExpoWeekday,
  WEEKLY_GOALS_REMINDER_ID,
} from './reminders-helpers.ts';

describe('mobile reminder schedule helpers', () => {
  it('maps 0..6 domain weekdays to 1..7 Expo weekday numbers', () => {
    assert.equal(toExpoWeekday(0), 1);
    assert.equal(toExpoWeekday(3), 4);
    assert.equal(toExpoWeekday(6), 7);
    assert.equal(toExpoWeekday(-1), 1);
    assert.equal(toExpoWeekday(7), 1);
  });

  it('returns null schedules when reminders are disabled', () => {
    const plan = buildReminderSchedulePlan(DEFAULT_USER_PREFERENCES);
    assert.equal(plan.daily, null);
    assert.equal(plan.weekly, null);
  });

  it('builds deterministic daily and weekly notification schedules with fallback times', () => {
    const plan = buildReminderSchedulePlan({
      bibleTranslation: 'NVI',
      dailyBibleReminderEnabled: true,
      dailyBibleReminderTime: '07:15',
      weeklyGoalsSummaryEnabled: true,
      weeklyGoalsSummaryDay: 5,
      weeklyGoalsSummaryTime: '20:45',
    });

    assert.deepEqual(plan.daily, {
      identifier: DAILY_BIBLE_REMINDER_ID,
      title: 'Hora da leitura bíblica',
      body: 'Reserve alguns minutos hoje na tradução NVI para manter sua constância no Bookself.',
      hour: 7,
      minute: 15,
    });

    assert.deepEqual(plan.weekly, {
      identifier: WEEKLY_GOALS_REMINDER_ID,
      title: 'Resumo semanal de metas',
      body: 'Veja suas páginas lidas, capítulos concluídos e seu ritmo da semana em Leitura & Metas.',
      weekday: 6,
      hour: 20,
      minute: 45,
    });

    const invalidFallback = buildReminderSchedulePlan({
      dailyBibleReminderEnabled: true,
      dailyBibleReminderTime: '99:99',
      weeklyGoalsSummaryEnabled: true,
      weeklyGoalsSummaryDay: 9,
      weeklyGoalsSummaryTime: 'invalid',
    });
    assert.equal(invalidFallback.daily?.hour, 8);
    assert.equal(invalidFallback.daily?.minute, 0);
    assert.equal(invalidFallback.weekly?.weekday, 1);
    assert.equal(invalidFallback.weekly?.hour, 19);
    assert.equal(invalidFallback.weekly?.minute, 0);
  });
});
