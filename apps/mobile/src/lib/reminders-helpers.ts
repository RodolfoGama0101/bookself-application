import {
  DEFAULT_DAILY_REMINDER_TIME,
  DEFAULT_WEEKLY_SUMMARY_DAY,
  DEFAULT_WEEKLY_SUMMARY_TIME,
  normalizeUserPreferences,
  parseReminderTime,
  type UserPreferencesData,
} from '@bookself/shared';

export const DAILY_BIBLE_REMINDER_ID = 'bookself-daily-bible-reminder';
export const WEEKLY_GOALS_REMINDER_ID = 'bookself-weekly-goals-reminder';
export const REMINDER_CHANNEL_ID = 'reading-reminders';

export interface DailyReminderScheduleSpec {
  identifier: string;
  title: string;
  body: string;
  hour: number;
  minute: number;
}

export interface WeeklyReminderScheduleSpec {
  identifier: string;
  title: string;
  body: string;
  weekday: number;
  hour: number;
  minute: number;
}

export interface ReminderSchedulePlan {
  daily: DailyReminderScheduleSpec | null;
  weekly: WeeklyReminderScheduleSpec | null;
}

export function toExpoWeekday(day: number): number {
  if (!Number.isInteger(day) || day < 0 || day > 6) {
    return DEFAULT_WEEKLY_SUMMARY_DAY + 1;
  }
  return day + 1;
}

export function buildReminderSchedulePlan(
  rawPrefs?: Partial<UserPreferencesData> | null,
): ReminderSchedulePlan {
  const prefs = normalizeUserPreferences(rawPrefs);

  let daily: DailyReminderScheduleSpec | null = null;
  if (prefs.dailyBibleReminderEnabled) {
    const parsedDaily =
      parseReminderTime(prefs.dailyBibleReminderTime) ??
      parseReminderTime(DEFAULT_DAILY_REMINDER_TIME)!;
    daily = {
      identifier: DAILY_BIBLE_REMINDER_ID,
      title: 'Hora da leitura bíblica',
      body: `Reserve alguns minutos hoje na tradução ${prefs.bibleTranslation} para manter sua constância no Bookself.`,
      hour: parsedDaily.hour,
      minute: parsedDaily.minute,
    };
  }

  let weekly: WeeklyReminderScheduleSpec | null = null;
  if (prefs.weeklyGoalsSummaryEnabled) {
    const parsedWeekly =
      parseReminderTime(prefs.weeklyGoalsSummaryTime) ??
      parseReminderTime(DEFAULT_WEEKLY_SUMMARY_TIME)!;
    weekly = {
      identifier: WEEKLY_GOALS_REMINDER_ID,
      title: 'Resumo semanal de metas',
      body: 'Veja suas páginas lidas, capítulos concluídos e seu ritmo da semana em Leitura & Metas.',
      weekday: toExpoWeekday(prefs.weeklyGoalsSummaryDay),
      hour: parsedWeekly.hour,
      minute: parsedWeekly.minute,
    };
  }

  return { daily, weekly };
}
