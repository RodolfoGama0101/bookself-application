import type { UserPreferencesData } from '@bookself/shared';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  buildReminderSchedulePlan,
  DAILY_BIBLE_REMINDER_ID,
  REMINDER_CHANNEL_ID,
  WEEKLY_GOALS_REMINDER_ID,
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
  message?: string;
}

async function ensureReminderChannelAsync() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: 'Lembretes de leitura',
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#15803D',
  });
}

async function cancelExistingReminders() {
  await Promise.allSettled([
    Notifications.cancelScheduledNotificationAsync(DAILY_BIBLE_REMINDER_ID),
    Notifications.cancelScheduledNotificationAsync(WEEKLY_GOALS_REMINDER_ID),
  ]);
}

function hasNotificationPermission(settings: Notifications.NotificationPermissionsStatus): boolean {
  return (
    settings.granted || settings.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
  );
}

export async function syncMobileReminderNotifications(
  prefs: Partial<UserPreferencesData> | null | undefined,
  options?: { requestPermission?: boolean },
): Promise<ReminderSyncResult> {
  if (Platform.OS === 'web') {
    return {
      status: 'unsupported',
      message: 'Notificações locais estão disponíveis nos aplicativos iOS e Android.',
    };
  }

  ensureNotificationHandlerConfigured();

  try {
    const plan = buildReminderSchedulePlan(prefs);
    await cancelExistingReminders();

    if (!plan.daily && !plan.weekly) {
      return { status: 'disabled' };
    }

    await ensureReminderChannelAsync();

    let permissions = await Notifications.getPermissionsAsync();
    if (!hasNotificationPermission(permissions) && options?.requestPermission) {
      permissions = await Notifications.requestPermissionsAsync();
    }

    if (!hasNotificationPermission(permissions)) {
      return {
        status: 'permission_denied',
        message:
          'Permita notificações nas configurações do aparelho para receber lembretes locais.',
      };
    }

    if (plan.daily) {
      await Notifications.scheduleNotificationAsync({
        identifier: plan.daily.identifier,
        content: {
          title: plan.daily.title,
          body: plan.daily.body,
          sound: 'default',
          data: { route: '/(tabs)/bible' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DAILY,
          hour: plan.daily.hour,
          minute: plan.daily.minute,
          ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
        },
      });
    }

    if (plan.weekly) {
      await Notifications.scheduleNotificationAsync({
        identifier: plan.weekly.identifier,
        content: {
          title: plan.weekly.title,
          body: plan.weekly.body,
          sound: 'default',
          data: { route: '/reading' },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: plan.weekly.weekday,
          hour: plan.weekly.hour,
          minute: plan.weekly.minute,
          ...(Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {}),
        },
      });
    }

    return { status: 'synced' };
  } catch (err) {
    return {
      status: 'error',
      message:
        err instanceof Error
          ? err.message
          : 'Não foi possível agendar os lembretes neste aparelho.',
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
