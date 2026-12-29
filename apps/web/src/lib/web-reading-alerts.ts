'use client';

import {
  buildReadingAlertNotificationCopy,
  buildReadingAlertsIcs,
  calculateBookProgress,
  normalizeUserPreferences,
  type ReadingAlert,
} from '@bookself/shared';
import { useEffect, useRef } from 'react';
import { useAccountProfile } from '@/lib/account-profile-provider';
import { type BookItem, useBookself } from '@/lib/bookself-provider';

export type WebNotificationPermissionState = NotificationPermission | 'unsupported';

const FIRED_STORAGE_KEY = 'bookself.web.alerts.fired.v1';

export function getWebNotificationPermission(): WebNotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestWebNotificationPermission(): Promise<WebNotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.requestPermission();
}

export function showWebReadingNotification(
  alert: ReadingAlert,
  context: {
    bibleTranslation?: string;
    bibleStreakDays?: number;
    books?: readonly BookItem[];
  } = {},
): boolean {
  if (getWebNotificationPermission() !== 'granted') return false;

  const book = alert.bookId ? context.books?.find((b) => b.id === alert.bookId) : undefined;
  const bookProgress = book
    ? calculateBookProgress(book.details.currentPage, book.details.totalPages)
    : null;
  const copy = buildReadingAlertNotificationCopy(alert, {
    bibleTranslation: context.bibleTranslation,
    bibleStreakDays: context.bibleStreakDays,
    bookTitle: book?.title ?? null,
    bookProgressLabel: bookProgress
      ? `${bookProgress.currentPage}/${bookProgress.totalPages} págs.`
      : null,
  });

  const route =
    alert.target === 'bible'
      ? '/bible'
      : alert.bookId
        ? `/books?book=${encodeURIComponent(alert.bookId)}`
        : '/books';

  try {
    const notification = new window.Notification(copy.title, {
      body: copy.body,
      icon: '/icon.png',
      tag: `bookself-alert-${alert.id}`,
    });
    notification.onclick = () => {
      window.focus();
      window.location.assign(route);
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function downloadReadingAlertsIcs(
  alerts: readonly ReadingAlert[],
  context: {
    bibleTranslation?: string;
    books?: readonly BookItem[];
  } = {},
): boolean {
  if (typeof window === 'undefined') return false;
  const activeAlerts = alerts.filter((a) => a.enabled);
  if (activeAlerts.length === 0) return false;

  const booksById: Record<string, { title: string }> = {};
  for (const book of context.books ?? []) {
    booksById[book.id] = { title: book.title };
  }

  const ics = buildReadingAlertsIcs(activeAlerts, {
    bibleTranslation: context.bibleTranslation,
    booksById,
  });

  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'bookself-alertas-leitura.ics';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

function readFiredKeys(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(FIRED_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function writeFiredKeys(map: Record<string, string>): void {
  try {
    window.localStorage.setItem(FIRED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function useWebReadingAlertsScheduler(): void {
  const { profile } = useAccountProfile();
  const { books, bibleSummary } = useBookself();
  const booksRef = useRef(books);
  const bibleSummaryRef = useRef(bibleSummary);
  booksRef.current = books;
  bibleSummaryRef.current = bibleSummary;

  useEffect(() => {
    if (typeof window === 'undefined' || !profile) return;
    const prefs = normalizeUserPreferences(profile.preferences);
    const activeAlerts = prefs.readingAlerts.filter((a) => a.enabled);
    if (activeAlerts.length === 0) return;

    const tick = () => {
      if (getWebNotificationPermission() !== 'granted') return;
      const now = new Date();
      const currentDay = now.getDay();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const currentTime = `${hh}:${mm}`;
      const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${currentTime}`;

      const fired = readFiredKeys();
      let changed = false;

      for (const alert of activeAlerts) {
        if (alert.time !== currentTime) continue;
        if (!alert.daysOfWeek.includes(currentDay)) continue;
        if (fired[alert.id] === dateKey) continue;

        const shown = showWebReadingNotification(alert, {
          bibleTranslation: prefs.bibleTranslation,
          bibleStreakDays: bibleSummaryRef.current?.currentStreakDays,
          books: booksRef.current,
        });
        if (shown) {
          fired[alert.id] = dateKey;
          changed = true;
        }
      }

      if (changed) {
        writeFiredKeys(fired);
      }
    };

    tick();
    const timer = window.setInterval(tick, 30_000);
    return () => window.clearInterval(timer);
  }, [profile]);
}
