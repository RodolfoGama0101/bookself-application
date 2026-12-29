import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildReadingAlertNotificationCopy,
  buildReadingAlertsIcs,
  computeNextReadingAlert,
  formatReadingAlertDays,
  formatReadingAlertsSummary,
  normalizeReadingAlerts,
  readingAlertsListSchema,
} from './reading-alerts.ts';

describe('reading alerts helpers & schemas', () => {
  it('validates alert rules, sorts days, rejects duplicates and bookId on bible target', () => {
    const valid = readingAlertsListSchema.safeParse([
      {
        id: 'bible-1',
        target: 'bible',
        label: 'Devocional',
        time: '07:30',
        daysOfWeek: [5, 1, 3, 1],
        enabled: true,
      },
      {
        id: 'book-1',
        target: 'books',
        label: 'Livro à noite',
        time: '21:30',
        daysOfWeek: [0, 6],
        enabled: true,
        bookId: 'b-123',
        message: 'Ler 1 capítulo',
      },
    ]);
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.deepEqual(valid.data[0]?.daysOfWeek, [1, 3, 5]);
    }

    assert.equal(
      readingAlertsListSchema.safeParse([
        {
          id: 'bad-target',
          target: 'bible',
          label: 'Inválido',
          time: '08:00',
          daysOfWeek: [1],
          enabled: true,
          bookId: 'book-1',
        },
      ]).success,
      false,
    );

    assert.equal(
      readingAlertsListSchema.safeParse([
        {
          id: 'dup',
          target: 'bible',
          label: 'Um',
          time: '08:00',
          daysOfWeek: [1],
          enabled: true,
        },
        {
          id: 'dup',
          target: 'books',
          label: 'Dois',
          time: '20:00',
          daysOfWeek: [2],
          enabled: true,
        },
      ]).success,
      false,
    );

    assert.equal(
      readingAlertsListSchema.safeParse(
        Array.from({ length: 7 }, (_, i) => ({
          id: `a-${i}`,
          target: 'bible',
          label: `Alerta ${i}`,
          time: '08:00',
          daysOfWeek: [0],
          enabled: true,
        })),
      ).success,
      false,
    );
  });

  it('formats days cleanly', () => {
    assert.equal(formatReadingAlertDays([0, 1, 2, 3, 4, 5, 6]), 'Todos os dias');
    assert.equal(formatReadingAlertDays([1, 2, 3, 4, 5]), 'Seg–Sex');
    assert.equal(formatReadingAlertDays([0, 6]), 'Fim de semana');
    assert.equal(formatReadingAlertDays([5, 1, 3]), 'Seg, Qua, Sex');
  });

  it('computes next upcoming alert accurately', () => {
    // Tuesday 2026-12-29 10:00 local
    const now = new Date(2026, 11, 29, 10, 0, 0);
    const alerts = normalizeReadingAlerts([
      {
        id: 'morning',
        target: 'bible',
        label: 'Manhã',
        time: '07:30',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
      },
      {
        id: 'night',
        target: 'books',
        label: 'Noite',
        time: '21:30',
        daysOfWeek: [2],
        enabled: true,
      },
      {
        id: 'paused',
        target: 'bible',
        label: 'Pausado',
        time: '11:00',
        daysOfWeek: [2],
        enabled: false,
      },
    ]);

    const next = computeNextReadingAlert(alerts, now);
    assert.equal(next?.alert.id, 'night');
    assert.equal(next?.relativeLabel, 'Hoje às 21:30');
    assert.equal(
      formatReadingAlertsSummary(alerts, now),
      '2 alertas ativos · Próximo: Hoje às 21:30',
    );

    const laterToday = new Date(2026, 11, 29, 22, 0, 0);
    const nextTomorrow = computeNextReadingAlert(alerts, laterToday);
    assert.equal(nextTomorrow?.alert.id, 'morning');
    assert.equal(nextTomorrow?.relativeLabel, 'Amanhã às 07:30');
  });

  it('builds rich notification copy and valid recurring ICS calendar', () => {
    const bibleCopy = buildReadingAlertNotificationCopy(
      {
        id: 'b1',
        target: 'bible',
        label: 'Devocional',
        time: '07:30',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
      },
      { bibleTranslation: 'NVI', bibleStreakDays: 5 },
    );
    assert.match(bibleCopy.body, /NVI/);
    assert.match(bibleCopy.body, /5 dias/);

    const bookCopy = buildReadingAlertNotificationCopy(
      {
        id: 'k1',
        target: 'books',
        label: 'Leitura noturna',
        time: '21:30',
        daysOfWeek: [1, 3, 5],
        enabled: true,
        bookId: 'book-1',
      },
      { bookTitle: 'Confissões', bookProgressLabel: '120/400 págs.' },
    );
    assert.match(bookCopy.body, /Confissões/);
    assert.match(bookCopy.body, /120\/400/);

    const ics = buildReadingAlertsIcs(
      [
        {
          id: 'k1',
          target: 'books',
          label: 'Leitura noturna',
          time: '21:30',
          daysOfWeek: [1, 3, 5],
          enabled: true,
          bookId: 'book-1',
        },
      ],
      {
        booksById: { 'book-1': { title: 'Confissões' } },
        now: new Date(2026, 11, 29, 10, 0, 0),
      },
    );
    assert.match(ics, /BEGIN:VCALENDAR/);
    assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR/);
    assert.match(ics, /SUMMARY:Leitura noturna/);
    assert.match(ics, /BEGIN:VALARM/);
    assert.match(ics, /END:VCALENDAR/);
  });
});
