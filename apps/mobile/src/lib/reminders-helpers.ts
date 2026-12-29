import {
  buildReadingAlertNotificationCopy,
  DEFAULT_DAILY_REMINDER_TIME,
  normalizeReadingAlerts,
  parseReminderTime,
  type ReadingAlert,
  type UserPreferencesData,
} from '@bookself/shared';

export const LEGACY_DAILY_BIBLE_REMINDER_ID = 'bookself-daily-bible-reminder';
export const LEGACY_WEEKLY_GOALS_REMINDER_ID = 'bookself-weekly-goals-reminder';
export const ALERT_NOTIFICATION_PREFIX = 'bookself-alert-';
export const REMINDER_CHANNEL_ID = 'reading-reminders';

export interface ReadingAlertNotificationSpec {
  identifier: string;
  alertId: string;
  title: string;
  body: string;
  route: '/(tabs)/bible' | '/(tabs)/books';
  bookId: string | null;
  trigger:
    | { kind: 'daily'; hour: number; minute: number }
    | { kind: 'weekly'; weekday: number; hour: number; minute: number };
}

export interface BookLookupForAlerts {
  id: string;
  title: string;
}

export function toExpoWeekday(day: number): number {
  if (!Number.isInteger(day) || day < 0 || day > 6) {
    return 1;
  }
  return day + 1;
}

export function buildReadingAlertSchedulePlan(
  rawAlerts?: readonly Partial<ReadingAlert>[] | null,
  options?: {
    bibleTranslation?: string;
    books?: readonly BookLookupForAlerts[];
  },
): ReadingAlertNotificationSpec[] {
  const alerts = normalizeReadingAlerts(rawAlerts);
  const bookTitleMap = new Map<string, string>();
  for (const book of options?.books ?? []) {
    bookTitleMap.set(book.id, book.title);
  }

  const specs: ReadingAlertNotificationSpec[] = [];

  for (const alert of alerts) {
    if (!alert.enabled) continue;
    const parsedTime =
      parseReminderTime(alert.time) ?? parseReminderTime(DEFAULT_DAILY_REMINDER_TIME)!;
    const linkedBookTitle = alert.bookId ? (bookTitleMap.get(alert.bookId) ?? null) : null;
    const copy = buildReadingAlertNotificationCopy(alert, {
      bibleTranslation: options?.bibleTranslation,
      bookTitle: linkedBookTitle,
    });
    const route = alert.target === 'bible' ? '/(tabs)/bible' : '/(tabs)/books';
    const uniqueDays = Array.from(new Set(alert.daysOfWeek)).sort((a, b) => a - b);

    if (uniqueDays.length === 7) {
      specs.push({
        identifier: `${ALERT_NOTIFICATION_PREFIX}${alert.id}-daily`,
        alertId: alert.id,
        title: copy.title,
        body: copy.body,
        route,
        bookId: alert.bookId ?? null,
        trigger: {
          kind: 'daily',
          hour: parsedTime.hour,
          minute: parsedTime.minute,
        },
      });
    } else {
      for (const day of uniqueDays) {
        specs.push({
          identifier: `${ALERT_NOTIFICATION_PREFIX}${alert.id}-d${day}`,
          alertId: alert.id,
          title: copy.title,
          body: copy.body,
          route,
          bookId: alert.bookId ?? null,
          trigger: {
            kind: 'weekly',
            weekday: toExpoWeekday(day),
            hour: parsedTime.hour,
            minute: parsedTime.minute,
          },
        });
      }
    }
  }

  return specs;
}

export function buildReadingAlertSchedulePlanFromPreferences(
  rawPrefs?: Partial<UserPreferencesData> | null,
  books?: readonly BookLookupForAlerts[],
): ReadingAlertNotificationSpec[] {
  return buildReadingAlertSchedulePlan(rawPrefs?.readingAlerts ?? [], {
    bibleTranslation: rawPrefs?.bibleTranslation,
    books,
  });
}
