import {
  buildReadingAlertNotificationCopy,
  type ReadingAlert,
  type UserPreferencesData,
} from '@bookself/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  ALERT_NOTIFICATION_PREFIX,
  type BookLookupForAlerts,
  buildReadingAlertSchedulePlanFromPreferences,
  LEGACY_DAILY_BIBLE_REMINDER_ID,
  LEGACY_WEEKLY_GOALS_REMINDER_ID,
  REMINDER_CHANNEL_ID,
} from './reminders-helpers';

let handlerConfigured = false;

function ensureNotificationHandlerConfigured() {
  if (handlerConfigured || Platform.OS === 'web') return;
  handlerConfigured = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export type ReminderSyncStatus =
  'synced' | 'disabled' | 'permission_denied' | 'unsupported' | 'error';

export interface ReminderSyncResult {
  status: ReminderSyncStatus;
  scheduledCount?: number;
  message?: string;
}

async function ensureReminderChannelAsync() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Alertas de leitura',
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#15803D',
  });
}

async function cancelExistingReminders() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => []);
  const ids = new Set<string>([LEGACY_DAILY_BIBLE_REMINDER_ID, LEGACY_WEEKLY_GOALS_REMINDER_ID]);
  for (const item of scheduled) {
    if (item.identifier.startsWith(ALERT_NOTIFICATION_PREFIX)) {
      ids.add(item.identifier);
    }
  }
  await Promise.allSettled(
    Array.from(ids).map((id) => Notifications.cancelScheduledNotificationAsync(id)),
  );
}

function hasNotificationPermission(settings: Notifications.NotificationPermissionsStatus): boolean {
  return (
    settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export async function syncMobileReminderNotifications(
  prefs: Partial<UserPreferencesData> | null | undefined,
  options?: { requestPermission?: boolean; books?: readonly BookLookupForAlerts[] },
): Promise<ReminderSyncResult> {
  if (Platform.OS === 'web') {
    return {
      status: 'unsupported',
      message: 'Notificações locais estão disponíveis nos aplicativos iOS e Android.',
    };
  }

  ensureNotificationHandlerConfigured();

  try {
    const specs = buildReadingAlertSchedulePlanFromPreferences(prefs, options?.books);
    await cancelExistingReminders();

    if (specs.length === 0) {
      return { status: 'disabled', scheduledCount: 0 };
    }

    await ensureReminderChannelAsync();

    let permissions = await Notifications.getPermissionsAsync();
    if (!hasNotificationPermission(permissions) && options?.requestPermission) {
      permissions = await Notifications.requestPermissionsAsync();
    }

    if (!hasNotificationPermission(permissions)) {
      return {
        status: 'permission_denied',
        scheduledCount: 0,
        message: 'Permita notificações nas configurações do aparelho para receber seus alertas.',
      };
    }

    for (const spec of specs) {
      const dataPayload: Record<string, string> = { route: spec.route };
      if (spec.bookId) {
        dataPayload.bookId = spec.bookId;
      }

      if (spec.trigger.kind === 'daily') {
        await Notifications.scheduleNotificationAsync({
          identifier: spec.identifier,
          content: {
            title: spec.title,
            body: spec.body,
            sound: 'default',
            data: dataPayload,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: spec.trigger.hour,
            minute: spec.trigger.minute,
            ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
          },
        });
      } else {
        await Notifications.scheduleNotificationAsync({
          identifier: spec.identifier,
          content: {
            title: spec.title,
            body: spec.body,
            sound: 'default',
            data: dataPayload,
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: spec.trigger.weekday,
            hour: spec.trigger.hour,
            minute: spec.trigger.minute,
            ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
          },
        });
      }
    }

    return { status: 'synced', scheduledCount: specs.length };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error ? err.message : 'Não foi possível agendar os alertas neste aparelho.',
    };
  }
}

export async function sendTestReadingAlertNotification(
  alert: ReadingAlert,
  options?: { bibleTranslation?: string; bookTitle?: string | null },
): Promise<ReminderSyncResult> {
  if (Platform.OS === 'web') {
    return {
      status: 'unsupported',
      message: 'Use o navegador desktop ou o app iOS/Android para testar notificações.',
    };
  }

  ensureNotificationHandlerConfigured();

  try {
    await ensureReminderChannelAsync();
    let permissions = await Notifications.getPermissionsAsync();
    if (!hasNotificationPermission(permissions)) {
      permissions = await Notifications.requestPermissionsAsync();
    }
    if (!hasNotificationPermission(permissions)) {
      return {
        status: 'permission_denied',
        message: 'Permita notificações nas configurações do aparelho para testar este alerta.',
      };
    }

    const copy = buildReadingAlertNotificationCopy(alert, {
      bibleTranslation: options?.bibleTranslation,
      bookTitle: options?.bookTitle,
    });
    const dataPayload: Record<string, string> = {
      route: alert.target === 'bible' ? '/(tabs)/bible' : '/(tabs)/books',
    };
    if (alert.bookId) {
      dataPayload.bookId = alert.bookId;
    }

    await Notifications.scheduleNotificationAsync({
      content: {
        title: copy.title,
        body: copy.body,
        sound: 'default',
        data: dataPayload,
      },
      trigger: null,
    });

    return { status: 'synced', scheduledCount: 1 };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error ? err.message : 'Não foi possível disparar a notificação de teste.',
    };
  }
}

export async function cancelAllBookselfReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await cancelExistingReminders();
  } catch {
    // Ignore cleanup errors on sign-out or restricted environments.
  }
}
