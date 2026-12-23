import { BIBLE_BOOKS } from './bible-books.ts';

export const BIBLE_TOGGLE_MAX_ITEMS = 66;
export const BIBLE_TOGGLE_MAX_CHAPTERS_PER_REQUEST = 150;
export const BIBLE_TOGGLE_DEBOUNCE_MS = 350;

export type PendingChapterMap = Record<string, Record<number, boolean>>;

export type ChapterToggleBatchChunk =
  | {
      kind: 'single';
      bookCode: string;
      chapters: number[];
      completed: boolean;
    }
  | {
      kind: 'batch';
      items: Array<{ bookCode: string; chapters: number[] }>;
      completed: boolean;
    };

export interface ApplyPendingChaptersResult {
  completedChapters: Record<string, number[]>;
  completedCount: number;
  addedDelta: number;
  removedDelta: number;
  lastAdded: { bookCode: string; chapter: number } | null;
  modifiedBooks: string[];
}

const BOOK_ORDER = new Map(BIBLE_BOOKS.map((book, idx) => [book.code, idx]));

function compareBookCodes(a: string, b: string): number {
  const orderA = BOOK_ORDER.get(a);
  const orderB = BOOK_ORDER.get(b);
  if (orderA !== undefined && orderB !== undefined) {
    return orderA - orderB;
  }
  if (orderA !== undefined) return -1;
  if (orderB !== undefined) return 1;
  return a.localeCompare(b);
}

export function clonePendingChapterMap(map: PendingChapterMap): PendingChapterMap {
  const next: PendingChapterMap = {};
  for (const [bookCode, chapters] of Object.entries(map)) {
    const entries = Object.entries(chapters);
    if (entries.length === 0) continue;
    next[bookCode] = { ...chapters };
  }
  return next;
}

export function countPendingChapters(map: PendingChapterMap | null | undefined): number {
  if (!map) return 0;
  let total = 0;
  for (const chapters of Object.values(map)) {
    total += Object.keys(chapters).length;
  }
  return total;
}

/**
 * Records chapter toggle intents into an immutable pending map.
 * When baselineCompletedChapters is supplied and a toggle returns a chapter
 * to its confirmed baseline state, the entry is removed (canceling out).
 */
export function recordChapterToggles(
  pending: PendingChapterMap,
  items: ReadonlyArray<{ bookCode: string; chapters: readonly number[] }>,
  completed: boolean,
  baselineCompletedChapters?: Record<string, readonly number[]>,
): PendingChapterMap {
  const next = clonePendingChapterMap(pending);

  for (const item of items) {
    if (item.chapters.length === 0) continue;
    const baselineSet = baselineCompletedChapters
      ? new Set(baselineCompletedChapters[item.bookCode] ?? [])
      : null;

    let bookPending = next[item.bookCode] ? { ...next[item.bookCode] } : undefined;

    for (const chapter of item.chapters) {
      if (baselineSet && baselineSet.has(chapter) === completed) {
        if (bookPending) {
          delete bookPending[chapter];
        }
        continue;
      }
      if (!bookPending) {
        bookPending = {};
      }
      bookPending[chapter] = completed;
    }

    if (bookPending && Object.keys(bookPending).length > 0) {
      next[item.bookCode] = bookPending;
    } else {
      delete next[item.bookCode];
    }
  }

  return next;
}

export function mergePendingChapterMaps(
  base: PendingChapterMap,
  overlay: PendingChapterMap,
): PendingChapterMap {
  const next = clonePendingChapterMap(base);
  for (const [bookCode, chapters] of Object.entries(overlay)) {
    const entries = Object.entries(chapters);
    if (entries.length === 0) continue;
    const merged: Record<number, boolean> = next[bookCode] ? { ...next[bookCode] } : {};
    for (const [chapterKey, value] of entries) {
      merged[Number(chapterKey)] = value;
    }
    next[bookCode] = merged;
  }
  return next;
}

export function pendingMapToChunk(
  items: ReadonlyArray<{ bookCode: string; chapters: readonly number[] }>,
  completed: boolean,
): ChapterToggleBatchChunk[] {
  const map = recordChapterToggles({}, items, completed);
  return buildChapterToggleChunks(map);
}

export function chunkToPendingMap(chunk: ChapterToggleBatchChunk): PendingChapterMap {
  if (chunk.kind === 'single') {
    return recordChapterToggles(
      {},
      [{ bookCode: chunk.bookCode, chapters: chunk.chapters }],
      chunk.completed,
    );
  }
  return recordChapterToggles({}, chunk.items, chunk.completed);
}

function chunkGroupedItems(
  grouped: Array<{ bookCode: string; chapters: number[] }>,
  completed: boolean,
): ChapterToggleBatchChunk[] {
  const chunks: ChapterToggleBatchChunk[] = [];
  let currentItems: Array<{ bookCode: string; chapters: number[] }> = [];
  let currentChapterCount = 0;

  const flush = () => {
    if (currentItems.length === 0) return;
    if (currentItems.length === 1) {
      const only = currentItems[0]!;
      chunks.push({
        kind: 'single',
        bookCode: only.bookCode,
        chapters: only.chapters,
        completed,
      });
    } else {
      chunks.push({
        kind: 'batch',
        items: currentItems,
        completed,
      });
    }
    currentItems = [];
    currentChapterCount = 0;
  };

  for (const group of grouped) {
    let offset = 0;
    while (offset < group.chapters.length) {
      if (
        currentItems.length >= BIBLE_TOGGLE_MAX_ITEMS ||
        currentChapterCount >= BIBLE_TOGGLE_MAX_CHAPTERS_PER_REQUEST
      ) {
        flush();
      }
      const remainingCap = BIBLE_TOGGLE_MAX_CHAPTERS_PER_REQUEST - currentChapterCount;
      const slice = group.chapters.slice(offset, offset + remainingCap);
      currentItems.push({ bookCode: group.bookCode, chapters: slice });
      currentChapterCount += slice.length;
      offset += slice.length;
    }
  }

  flush();
  return chunks;
}

/**
 * Splits a pending toggle map into API-compatible chunks (max 66 books / 150 chapters
 * per request), putting completions before unmarks.
 */
export function buildChapterToggleChunks(pending: PendingChapterMap): ChapterToggleBatchChunk[] {
  const toComplete: Array<{ bookCode: string; chapters: number[] }> = [];
  const toUnmark: Array<{ bookCode: string; chapters: number[] }> = [];

  const sortedBooks = Object.keys(pending).sort(compareBookCodes);
  for (const bookCode of sortedBooks) {
    const chapterMap = pending[bookCode];
    if (!chapterMap) continue;
    const markList: number[] = [];
    const unmarkList: number[] = [];
    for (const [chapterStr, value] of Object.entries(chapterMap)) {
      const ch = Number(chapterStr);
      if (!Number.isInteger(ch) || ch <= 0) continue;
      if (value) {
        markList.push(ch);
      } else {
        unmarkList.push(ch);
      }
    }
    if (markList.length > 0) {
      markList.sort((a, b) => a - b);
      toComplete.push({ bookCode, chapters: markList });
    }
    if (unmarkList.length > 0) {
      unmarkList.sort((a, b) => a - b);
      toUnmark.push({ bookCode, chapters: unmarkList });
    }
  }

  return [...chunkGroupedItems(toComplete, true), ...chunkGroupedItems(toUnmark, false)];
}

/**
 * Applies a pending chapter map onto a completedChapters record immutably,
 * returning the updated map, total count, added/removed deltas, and last added chapter.
 */
export function applyPendingChaptersToMap(
  baseCompletedChapters: Record<string, readonly number[]>,
  pending: PendingChapterMap,
): ApplyPendingChaptersResult {
  const nextMap: Record<string, number[]> = {};
  for (const [bookCode, chapters] of Object.entries(baseCompletedChapters)) {
    if (chapters.length > 0) {
      nextMap[bookCode] = [...chapters];
    }
  }

  let addedDelta = 0;
  let removedDelta = 0;
  let lastAdded: { bookCode: string; chapter: number } | null = null;
  const modifiedBooks: string[] = [];

  for (const bookCode of Object.keys(pending).sort(compareBookCodes)) {
    const entries = pending[bookCode];
    if (!entries) continue;
    const chapterEntries = Object.entries(entries);
    if (chapterEntries.length === 0) continue;

    modifiedBooks.push(bookCode);
    const set = new Set(nextMap[bookCode] ?? []);
    let bookMaxAdded = 0;

    for (const [chapterStr, completed] of chapterEntries) {
      const ch = Number(chapterStr);
      if (!Number.isInteger(ch) || ch <= 0) continue;
      if (completed) {
        if (!set.has(ch)) {
          set.add(ch);
          addedDelta += 1;
          bookMaxAdded = Math.max(bookMaxAdded, ch);
        }
      } else if (set.has(ch)) {
        set.delete(ch);
        removedDelta += 1;
      }
    }

    if (bookMaxAdded > 0) {
      lastAdded = { bookCode, chapter: bookMaxAdded };
    }

    if (set.size === 0) {
      delete nextMap[bookCode];
    } else {
      nextMap[bookCode] = Array.from(set).sort((a, b) => a - b);
    }
  }

  let completedCount = 0;
  for (const list of Object.values(nextMap)) {
    completedCount += list.length;
  }

  return {
    completedChapters: nextMap,
    completedCount,
    addedDelta,
    removedDelta,
    lastAdded,
    modifiedBooks,
  };
}

export function applyChapterItemsToMap(
  baseCompletedChapters: Record<string, readonly number[]>,
  items: ReadonlyArray<{ bookCode: string; chapters: readonly number[] }>,
  completed: boolean,
): ApplyPendingChaptersResult {
  const pending = recordChapterToggles({}, items, completed);
  return applyPendingChaptersToMap(baseCompletedChapters, pending);
}
