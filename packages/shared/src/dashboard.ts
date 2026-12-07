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

export interface DashboardSummaryData {
  books: DashboardBooksSummaryData;
  media: DashboardMediaSummaryData;
  bible: DashboardBibleSummaryData;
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
