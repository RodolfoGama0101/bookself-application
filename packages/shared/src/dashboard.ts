import {
  BIBLE_BOOKS,
  type BibleProgressSummary,
  calculateBibleProgress,
  TOTAL_BIBLE_CHAPTERS,
} from './bible-books.ts';
import type { BookFormat, MediaStatus } from './media.ts';
import type { QueryDomain } from './sync.ts';

export const DASHBOARD_RECENT_BOOKS_LIMIT = 4;

export const TOTAL_OLD_TESTAMENT_CHAPTERS = 929;
export const TOTAL_NEW_TESTAMENT_CHAPTERS = 260;

export interface DashboardBooksSummaryData {
  total: number;
  planned: number;
  inProgress: number;
  completed: number;
  pagesReadTotal: number;
}

export interface DashboardMediaSummaryData {
  total: number;
  movies: number;
  series: number;
  music: number;
  planned: number;
  inProgress: number;
  completed: number;
}

export interface DashboardBibleSummaryData {
  activePlanId: string | null;
  activePlanName: string | null;
  chaptersRead: number;
  totalChapters: number;
  completedBooks: number;
  oldTestamentChaptersRead: number;
  newTestamentChaptersRead: number;
  bookChapterCounts: Record<string, number>;
  currentStreakDays: number;
  longestStreakDays: number;
  today: string;
  recentDays: Record<string, number>;
}

export interface DashboardReadingActivityItem {
  id: string;
  kind: string;
  title: string;
  detail: string;
  occurredAt: string;
}

export interface DashboardFeaturedQuote {
  text: string;
  sourceTitle: string;
  sourceAuthor: string;
}

export interface DashboardReadingSummaryData {
  currentStreakDays: number;
  longestStreakDays: number;
  today: string;
  recentDays: Record<string, number>;
  weeklyPagesRead: number;
  recentActivity: DashboardReadingActivityItem[];
  featuredQuote: DashboardFeaturedQuote | null;
}

export interface DashboardSummaryData {
  books: DashboardBooksSummaryData;
  media: DashboardMediaSummaryData;
  bible: DashboardBibleSummaryData;
  reading?: DashboardReadingSummaryData;
  updatedAt: string;
}

export interface BookSummaryInput {
  status: MediaStatus;
  details: {
    currentPage: number;
    format?: BookFormat;
  };
}

export interface MediaSummaryInput {
  type: 'movie' | 'series' | 'music';
  status: MediaStatus;
}

export function calculateBooksSummaryFromItems(
  books: readonly BookSummaryInput[],
): DashboardBooksSummaryData {
  let planned = 0;
  let inProgress = 0;
  let completed = 0;
  let pagesReadTotal = 0;

  for (const book of books) {
    pagesReadTotal += book.details.currentPage;
    if (book.status === 'planned') planned += 1;
    else if (book.status === 'in_progress') inProgress += 1;
    else if (book.status === 'completed') completed += 1;
  }

  return {
    total: books.length,
    planned,
    inProgress,
    completed,
    pagesReadTotal,
  };
}

export function calculateMediaSummaryFromItems(
  mediaItems: readonly MediaSummaryInput[],
): DashboardMediaSummaryData {
  let movies = 0;
  let series = 0;
  let music = 0;
  let planned = 0;
  let inProgress = 0;
  let completed = 0;

  for (const item of mediaItems) {
    if (item.type === 'movie') movies += 1;
    else if (item.type === 'series') series += 1;
    else if (item.type === 'music') music += 1;

    if (item.status === 'planned') planned += 1;
    else if (item.status === 'in_progress') inProgress += 1;
    else if (item.status === 'completed') completed += 1;
  }

  return {
    total: mediaItems.length,
    movies,
    series,
    music,
    planned,
    inProgress,
    completed,
  };
}

export function calculateBibleSummaryMetrics(
  bibleSummary: DashboardBibleSummaryData | null | undefined,
  fallbackPlan?: { completedChapters: Record<string, number[]> } | null,
): BibleProgressSummary {
  if (bibleSummary) {
    const totalChapters =
      bibleSummary.totalChapters > 0 ? bibleSummary.totalChapters : TOTAL_BIBLE_CHAPTERS;
    const completedChapters = Math.max(0, Math.min(totalChapters, bibleSummary.chaptersRead));
    const otCompleted = Math.max(
      0,
      Math.min(TOTAL_OLD_TESTAMENT_CHAPTERS, bibleSummary.oldTestamentChaptersRead),
    );
    const ntCompleted = Math.max(
      0,
      Math.min(TOTAL_NEW_TESTAMENT_CHAPTERS, bibleSummary.newTestamentChaptersRead),
    );

    return {
      completedChapters,
      totalChapters,
      percentage: Number(((completedChapters / totalChapters) * 100).toFixed(1)),
      completedBooks: Math.max(0, Math.min(BIBLE_BOOKS.length, bibleSummary.completedBooks)),
      oldTestament: {
        completed: otCompleted,
        total: TOTAL_OLD_TESTAMENT_CHAPTERS,
        percentage: Number(((otCompleted / TOTAL_OLD_TESTAMENT_CHAPTERS) * 100).toFixed(1)),
      },
      newTestament: {
        completed: ntCompleted,
        total: TOTAL_NEW_TESTAMENT_CHAPTERS,
        percentage: Number(((ntCompleted / TOTAL_NEW_TESTAMENT_CHAPTERS) * 100).toFixed(1)),
      },
    };
  }

  return calculateBibleProgress(fallbackPlan?.completedChapters ?? {});
}

export function shouldLoadDashboardRecentBooks(
  summary: DashboardSummaryData | null | undefined,
): boolean {
  return (summary?.books.inProgress ?? 0) > 0;
}

const WEEKDAY_INITIALS_PT = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'] as const;

export interface DashboardWeekDay {
  iso: string;
  label: string;
  active: boolean;
  count: number;
  isToday: boolean;
}

export interface CombinedDashboardStreak {
  currentStreakDays: number;
  longestStreakDays: number;
  today: string;
  weekDays: DashboardWeekDay[];
}

export function estimateBookRemainingMinutes(
  currentPage: number,
  totalPages: number,
  pagesPerHour = 30,
): number | null {
  if (totalPages <= 0 || currentPage >= totalPages || pagesPerHour <= 0) {
    return null;
  }
  const remainingPages = totalPages - Math.max(0, currentPage);
  return Math.max(1, Math.round((remainingPages / pagesPerHour) * 60));
}

export function estimateBibleRemainingMinutes(
  chaptersCount: number,
  minutesPerChapter = 3,
): number {
  if (chaptersCount <= 0 || minutesPerChapter <= 0) {
    return 0;
  }
  return Math.max(1, Math.round(chaptersCount * minutesPerChapter));
}

export function formatRemainingReadingTime(minutes: number): string {
  if (minutes < 5) {
    return '< 5 min restantes';
  }
  const rounded = Math.round(minutes);
  if (rounded < 60) {
    return `~${rounded} min restantes`;
  }
  const hours = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (mins === 0) {
    return `~${hours}h restantes`;
  }
  return `~${hours}h ${mins}m restantes`;
}

export function combineDashboardStreaks(
  readingSummary: DashboardReadingSummaryData | null | undefined,
  bibleSummary: DashboardBibleSummaryData | null | undefined,
  fallbackToday?: string,
): CombinedDashboardStreak {
  const todayStr =
    readingSummary?.today ||
    bibleSummary?.today ||
    fallbackToday ||
    new Date().toISOString().slice(0, 10);
  const todayDate = new Date(`${todayStr}T00:00:00Z`);

  const weekDays: DashboardWeekDay[] = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(todayDate);
    date.setUTCDate(todayDate.getUTCDate() - (6 - index));
    const iso = date.toISOString().slice(0, 10);
    const count = (readingSummary?.recentDays?.[iso] ?? 0) + (bibleSummary?.recentDays?.[iso] ?? 0);
    return {
      iso,
      label: WEEKDAY_INITIALS_PT[date.getUTCDay()] ?? 'D',
      active: count > 0,
      count,
      isToday: iso === todayStr,
    };
  });

  let mergedTrailing = 0;
  const startIdx = weekDays[6]?.active ? 6 : weekDays[5]?.active ? 5 : -1;
  if (startIdx >= 0) {
    for (let idx = startIdx; idx >= 0; idx -= 1) {
      if (weekDays[idx]?.active) {
        mergedTrailing += 1;
      } else {
        break;
      }
    }
  }

  const currentStreakDays = Math.max(
    readingSummary?.currentStreakDays ?? 0,
    bibleSummary?.currentStreakDays ?? 0,
    mergedTrailing,
  );
  const longestStreakDays = Math.max(
    readingSummary?.longestStreakDays ?? 0,
    bibleSummary?.longestStreakDays ?? 0,
    currentStreakDays,
  );

  return {
    currentStreakDays,
    longestStreakDays,
    today: todayStr,
    weekDays,
  };
}

export interface FeaturedQuoteBookCandidate {
  title: string;
  notes?: string | null;
  updatedAt?: string;
  details: {
    author: string;
  };
}

export function pickFeaturedQuote(
  books: readonly FeaturedQuoteBookCandidate[],
  summaryQuote: DashboardFeaturedQuote | null | undefined,
): DashboardFeaturedQuote | null {
  if (summaryQuote && summaryQuote.text.trim().length > 0) {
    return {
      text: summaryQuote.text.trim(),
      sourceTitle: summaryQuote.sourceTitle,
      sourceAuthor: summaryQuote.sourceAuthor,
    };
  }

  const candidates = [...books]
    .filter((book) => Boolean(book.notes && book.notes.trim().length > 0))
    .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

  const first = candidates[0];
  if (!first || !first.notes) {
    return null;
  }

  return {
    text: first.notes.trim(),
    sourceTitle: first.title,
    sourceAuthor: first.details.author,
  };
}

export type MutationInvalidationKind =
  | 'book:create'
  | 'book:update'
  | 'book:delete'
  | 'media:create'
  | 'media:update'
  | 'media:delete'
  | 'bible:plan_change'
  | 'bible:toggle_chapters'
  | 'collection:change'
  | 'collection:membership'
  | 'reading:session_change'
  | 'reading:goal_change';

export function getInvalidatedDomainsForMutation(kind: MutationInvalidationKind): QueryDomain[] {
  switch (kind) {
    case 'book:create':
    case 'book:update':
    case 'book:delete':
      return ['summary', 'recentBooks', 'books'];
    case 'media:create':
    case 'media:update':
    case 'media:delete':
      return ['summary', 'media'];
    case 'bible:plan_change':
    case 'bible:toggle_chapters':
      return ['summary', 'plans', 'activity'];
    case 'collection:change':
      return ['collections'];
    case 'collection:membership':
      return ['collections', 'books', 'media'];
    case 'reading:session_change':
      return ['summary', 'recentBooks', 'books', 'reading'];
    case 'reading:goal_change':
      return ['reading'];
  }
}
