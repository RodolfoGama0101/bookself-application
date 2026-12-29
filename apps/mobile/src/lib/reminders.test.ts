import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ALERT_NOTIFICATION_PREFIX,
  buildReadingAlertSchedulePlan,
  toExpoWeekday,
} from './reminders-helpers.ts';

describe('mobile reading alert schedule helpers', () => {
  it('maps 0..6 domain weekdays to 1..7 Expo weekday numbers', () => {
    assert.equal(toExpoWeekday(0), 1);
    assert.equal(toExpoWeekday(3), 4);
    assert.equal(toExpoWeekday(6), 7);
    assert.equal(toExpoWeekday(-1), 1);
    assert.equal(toExpoWeekday(7), 1);
  });

  it('returns empty schedule when no alerts are enabled', () => {
    const plan = buildReadingAlertSchedulePlan([
      {
        id: 'off-1',
        target: 'bible',
        label: 'Manhã',
        time: '07:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: false,
      },
    ]);
    assert.deepEqual(plan, []);
  });

  it('uses a single DAILY trigger when all 7 days are selected', () => {
    const plan = buildReadingAlertSchedulePlan(
      [
        {
          id: 'bible-all',
          target: 'bible',
          label: 'Bíblia pela manhã',
          time: '07:15',
          daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
          enabled: true,
        },
      ],
      { bibleTranslation: 'NVI' },
    );

    assert.equal(plan.length, 1);
    assert.equal(plan[0]?.identifier, `${ALERT_NOTIFICATION_PREFIX}bible-all-daily`);
    assert.equal(plan[0]?.route, '/(tabs)/bible');
    assert.deepEqual(plan[0]?.trigger, { kind: 'daily', hour: 7, minute: 15 });
    assert.match(plan[0]?.body ?? '', /NVI/);
  });

  it('creates one WEEKLY trigger per day and includes bookId deep link', () => {
    const plan = buildReadingAlertSchedulePlan(
      [
        {
          id: 'book-night',
          target: 'books',
          label: 'Leitura noturna',
          time: '21:30',
          daysOfWeek: [1, 3, 5],
          enabled: true,
          bookId: 'book-42',
          message: 'Ler 1 capítulo com calma.',
        },
      ],
      { books: [{ id: 'book-42', title: 'Confissões' }] },
    );

    assert.equal(plan.length, 3);
    assert.equal(plan[0]?.route, '/(tabs)/books');
    assert.equal(plan[0]?.bookId, 'book-42');
    assert.deepEqual(
      plan.map((item) => item.trigger),
      [
        { kind: 'weekly', weekday: 2, hour: 21, minute: 30 },
        { kind: 'weekly', weekday: 4, hour: 21, minute: 30 },
        { kind: 'weekly', weekday: 6, hour: 21, minute: 30 },
      ],
    );
    assert.equal(plan[0]?.title, 'Leitura noturna');
    assert.equal(plan[0]?.body, 'Confissões: Ler 1 capítulo com calma.');
  });
});
