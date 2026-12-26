import { formatUtcCivilDateIso, toCivilDateIso } from './civil-date.ts';
import type { MediaStatus } from './media.ts';
import {
  DEFAULT_LIBRARY_PAGE_SIZE,
  matchesSearchTokens,
  mergeUniqueById,
  paginateLocalSlice,
  tokenizeSearchQuery,
} from './pagination.ts';
import { getReadingPeriodPreset } from './reading.ts';
import type {
  CatalogMediaType,
  CreateBookInput,
  CreateMediaItemInput,
  ReadingSessionKind,
  UpdateBookInput,
  UpdateMediaItemInput,
} from './schemas.ts';
import { isPendingEntityId, type OfflineQueueOperation } from './sync.ts';

export interface ReadingFilter {
  bookId: string;
  kind: 'all' | ReadingSessionKind;
  from: string;
  to: string;
}

export interface BooksFilter {
  status: 'all' | MediaStatus;
  query: string;
  tag: string;
  collectionId: string;
}

export interface MediaFilter {
  type: 'all' | CatalogMediaType;
  status: 'all' | MediaStatus;
  query: string;
  collectionId: string;
}

export const DEFAULT_BOOKS_FILTER: BooksFilter = {
  status: 'all',
  query: '',
  tag: '',
  collectionId: '',
};

export const DEFAULT_MEDIA_FILTER: MediaFilter = {
  type: 'all',
  status: 'all',
  query: '',
  collectionId: '',
};

export function isBooksFilterActive(filter: BooksFilter): boolean {
  return (
    filter.status !== 'all' ||
    filter.query.trim().length > 0 ||
    filter.tag.trim().length > 0 ||
    filter.collectionId.trim().length > 0
  );
}

export function isMediaFilterActive(filter: MediaFilter): boolean {
  return (
    filter.type !== 'all' ||
    filter.status !== 'all' ||
    filter.query.trim().length > 0 ||
    filter.collectionId.trim().length > 0
  );
}

export interface FilterableBookLike {
  status: MediaStatus;
  title: string;
  tags: readonly string[];
  collectionIds: readonly string[];
  details: {
    author: string;
  };
}

export interface FilterableMediaLike {
  type: CatalogMediaType;
  status: MediaStatus;
  title: string;
  collectionIds: readonly string[];
  details: {
    creator?: string | null;
  };
}

export interface FilterableReadingSessionLike {
  id: string;
  bookId: string;
  kind: ReadingSessionKind;
  loggedDate: string;
  createdAt: string;
}

export function matchesBookFilter(book: FilterableBookLike, filter: BooksFilter): boolean {
  if (filter.status !== 'all' && book.status !== filter.status) {
    return false;
  }
  const tag = filter.tag.trim();
  if (tag && !book.tags.includes(tag)) {
    return false;
  }
  const colId = filter.collectionId.trim();
  if (colId && !book.collectionIds.includes(colId)) {
    return false;
  }
  const tokens = tokenizeSearchQuery(filter.query);
  if (tokens.length > 0 && !matchesSearchTokens(tokens, [book.title, book.details.author])) {
    return false;
  }
  return true;
}

export function matchesMediaFilter(item: FilterableMediaLike, filter: MediaFilter): boolean {
  if (filter.type !== 'all' && item.type !== filter.type) {
    return false;
  }
  if (filter.status !== 'all' && item.status !== filter.status) {
    return false;
  }
  const colId = filter.collectionId.trim();
  if (colId && !item.collectionIds.includes(colId)) {
    return false;
  }
  const tokens = tokenizeSearchQuery(filter.query);
  if (tokens.length > 0 && !matchesSearchTokens(tokens, [item.title, item.details.creator])) {
    return false;
  }
  return true;
}

export function shiftCivilDateIso(baseIso: string, deltaDays: number): string {
  const parts = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] ?? 2026, (parts[1] ?? 1) - 1, parts[2] ?? 1));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcCivilDateIso(dt);
}

export function getDefaultReadingFilter(
  referenceDateIso: string = toCivilDateIso(),
): ReadingFilter {
  const preset = getReadingPeriodPreset('28d', referenceDateIso);
  return {
    bookId: '',
    kind: 'all',
    from: preset.from,
    to: preset.to,
  };
}

export function sortReadingSessionsDesc<T extends FilterableReadingSessionLike>(
  sessions: readonly T[],
): T[] {
  return [...sessions].sort((a, b) => {
    if (a.loggedDate !== b.loggedDate) {
      return b.loggedDate.localeCompare(a.loggedDate);
    }
    const timeDiff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
    if (timeDiff !== 0) return timeDiff;
    return b.id.localeCompare(a.id);
  });
}

export function matchesReadingFilter(
  session: FilterableReadingSessionLike,
  filter: ReadingFilter,
): boolean {
  if (filter.bookId && session.bookId !== filter.bookId) {
    return false;
  }
  if (filter.kind !== 'all' && session.kind !== filter.kind) {
    return false;
  }
  if (filter.from && session.loggedDate < filter.from) {
    return false;
  }
  if (filter.to && session.loggedDate > filter.to) {
    return false;
  }
  return true;
}

export function paginateAccumulatedLocal<T extends { id: string; updatedAt: string }>(
  items: readonly T[],
  pageCount: number,
  pageSize: number = DEFAULT_LIBRARY_PAGE_SIZE,
): { items: T[]; hasMore: boolean } {
  const accumulated: T[] = [];
  let cursor: string | null = null;
  let hasMore = false;

  for (let page = 0; page < pageCount; page += 1) {
    const res: { items: T[]; nextCursor: string | null } = paginateLocalSlice(
      items,
      pageSize,
      cursor,
    );
    accumulated.push(...res.items);
    hasMore = res.nextCursor !== null;
    if (!res.nextCursor) {
      break;
    }
    cursor = res.nextCursor;
  }

  return { items: accumulated, hasMore };
}

export interface LocalBookShape {
  id: string;
  type: 'book';
  title: string;
  coverUrl?: string | null;
  status: MediaStatus;
  rating?: number | null;
  tags: string[];
  collectionIds: string[];
  notes: string;
  quotesCount?: number;
  details: {
    author: string;
    isbn?: string | null;
    publisher?: string | null;
    totalPages: number;
    currentPage: number;
    format: CreateBookInput['format'];
  };
  startedAt?: string | null;
  finishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export function buildLocalBook<T extends LocalBookShape = LocalBookShape>(
  id: string,
  input: CreateBookInput,
  now: string,
): T {
  return {
    id,
    type: 'book',
    title: input.title,
    coverUrl: input.coverUrl ?? null,
    status: input.status,
    rating: null,
    tags: input.tags,
    collectionIds: [],
    notes: input.notes,
    quotesCount: 0,
    details: {
      author: input.author,
      isbn: input.isbn ?? null,
      publisher: input.publisher ?? null,
      totalPages: input.totalPages,
      currentPage: input.currentPage,
      format: input.format,
    },
    startedAt: input.status === 'in_progress' || input.status === 'completed' ? now : null,
    finishedAt: input.status === 'completed' ? now : null,
    createdAt: now,
    updatedAt: now,
  } as unknown as T;
}

export function applyBookPatchLocally<T extends LocalBookShape>(
  book: T,
  patch: UpdateBookInput,
  now: string,
): T {
  const nextTotalPages = patch.totalPages ?? book.details.totalPages;
  const nextPage =
    patch.currentPage !== undefined
      ? Math.max(0, Math.min(nextTotalPages, patch.currentPage))
      : Math.min(nextTotalPages, book.details.currentPage);
  const nextStatus = patch.status ?? book.status;

  return {
    ...book,
    title: patch.title ?? book.title,
    coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : book.coverUrl,
    status: nextStatus,
    rating: patch.rating !== undefined ? patch.rating : book.rating,
    tags: patch.tags !== undefined ? patch.tags : book.tags,
    notes: patch.notes !== undefined ? patch.notes : book.notes,
    details: {
      ...book.details,
      author: patch.author ?? book.details.author,
      isbn: patch.isbn !== undefined ? patch.isbn : book.details.isbn,
      publisher: patch.publisher !== undefined ? patch.publisher : book.details.publisher,
      totalPages: nextTotalPages,
      currentPage: nextPage,
      format: patch.format ?? book.details.format,
    },
    startedAt:
      (nextStatus === 'in_progress' || nextStatus === 'completed') && !book.startedAt
        ? now
        : book.startedAt,
    finishedAt: nextStatus === 'completed' ? (book.finishedAt ?? now) : null,
    updatedAt: now,
  };
}

export interface LocalMediaShape {
  id: string;
  type: CatalogMediaType;
  title: string;
  externalSource?: { provider: string; id: string } | string | null;
  coverUrl?: string | null;
  status: MediaStatus;
  rating?: number | null;
  tags: string[];
  collectionIds: string[];
  notes: string;
  quotesCount?: number;
  details: {
    creator?: string | null;
    releaseYear?: number | null;
    runtimeMinutes?: number | null;
    totalEpisodes?: number | null;
    currentEpisode?: number | null;
    seriesProgress?: unknown;
  };
  createdAt: string;
  updatedAt: string;
}

export function buildLocalMediaItem<T extends LocalMediaShape = LocalMediaShape>(
  id: string,
  input: CreateMediaItemInput,
  now: string,
): T {
  return {
    id,
    type: input.type,
    title: input.title,
    ...(input.externalSource ? { externalSource: input.externalSource } : {}),
    coverUrl: input.coverUrl ?? null,
    status: input.status,
    rating: null,
    tags: input.tags,
    collectionIds: [],
    notes: input.notes,
    quotesCount: 0,
    details: {
      creator: input.creator ?? null,
      releaseYear: input.releaseYear ?? null,
      runtimeMinutes: input.runtimeMinutes ?? null,
      totalEpisodes: input.totalEpisodes ?? null,
      currentEpisode: input.currentEpisode ?? null,
    },
    createdAt: now,
    updatedAt: now,
  } as unknown as T;
}

export function applyMediaPatchLocally<T extends LocalMediaShape>(
  item: T,
  patch: UpdateMediaItemInput,
  now: string,
): T {
  const totalEp =
    patch.totalEpisodes !== undefined ? patch.totalEpisodes : item.details.totalEpisodes;
  const nextEp =
    patch.currentEpisode !== undefined
      ? patch.currentEpisode !== null && totalEp !== null && totalEp !== undefined
        ? Math.max(0, Math.min(totalEp, patch.currentEpisode))
        : patch.currentEpisode
      : item.details.currentEpisode;

  return {
    ...item,
    title: patch.title ?? item.title,
    coverUrl: patch.coverUrl !== undefined ? patch.coverUrl : item.coverUrl,
    status: patch.status ?? item.status,
    rating: patch.rating !== undefined ? patch.rating : item.rating,
    tags: patch.tags !== undefined ? patch.tags : item.tags,
    notes: patch.notes !== undefined ? patch.notes : item.notes,
    details: {
      ...item.details,
      creator: patch.creator !== undefined ? patch.creator : item.details.creator,
      releaseYear: patch.releaseYear !== undefined ? patch.releaseYear : item.details.releaseYear,
      runtimeMinutes:
        patch.runtimeMinutes !== undefined ? patch.runtimeMinutes : item.details.runtimeMinutes,
      totalEpisodes: totalEp,
      currentEpisode: nextEp,
      seriesProgress:
        patch.seriesProgress !== undefined
          ? patch.seriesProgress
          : patch.currentEpisode !== undefined
            ? null
            : (item.details.seriesProgress ?? null),
    },
    updatedAt: now,
  };
}

export function mergeServerItemsWithPending<T extends { id: string }>(
  serverItems: readonly T[],
  prevItems: readonly T[],
  entityKind: 'book' | 'media',
  queue: readonly OfflineQueueOperation[],
): T[] {
  const queuedIds = new Set(
    queue.filter((op) => op.entityKind === entityKind).map((op) => op.entityId),
  );
  const deletedIds = new Set(
    queue
      .filter(
        (op) =>
          (op.payload.type === 'book:delete' || op.payload.type === 'media:delete') &&
          op.entityKind === entityKind,
      )
      .map((op) => op.entityId),
  );

  const pendingCreated = prevItems.filter(
    (item) => isPendingEntityId(item.id) && queuedIds.has(item.id),
  );

  const prevById = new Map(prevItems.map((item) => [item.id, item]));
  const mergedServer = serverItems
    .filter((item) => !deletedIds.has(item.id))
    .map((item) => {
      if (queuedIds.has(item.id)) {
        return prevById.get(item.id) ?? item;
      }
      return item;
    });

  return mergeUniqueById(pendingCreated, mergedServer);
}
