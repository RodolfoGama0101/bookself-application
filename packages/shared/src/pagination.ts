export const DEFAULT_LIBRARY_PAGE_SIZE = 20;

export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Mn}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) {
    return [];
  }
  return Array.from(new Set(normalized.split(' ').filter(Boolean)));
}

export function matchesSearchTokens(
  queryTokens: readonly string[],
  fields: ReadonlyArray<string | null | undefined>,
): boolean {
  if (queryTokens.length === 0) {
    return true;
  }

  const words: string[] = [];
  for (const field of fields) {
    if (!field) continue;
    const normalized = normalizeSearchText(field);
    if (!normalized) continue;
    words.push(...normalized.split(' ').filter(Boolean));
  }

  if (words.length === 0) {
    return false;
  }

  return queryTokens.every((token) => words.some((word) => word.startsWith(token)));
}

export function mergeUniqueById<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];

  for (const item of existing) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    merged.push(item);
  }

  return merged;
}

export function sortLibraryItemsDesc<T extends { id: string; updatedAt: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => {
    const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (timeDiff !== 0 && !Number.isNaN(timeDiff)) {
      return timeDiff;
    }
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.id.localeCompare(a.id);
  });
}

export function paginateLocalSlice<T extends { id: string; updatedAt: string }>(
  items: readonly T[],
  limit = DEFAULT_LIBRARY_PAGE_SIZE,
  cursor: string | null = null,
): { items: T[]; nextCursor: string | null } {
  const safeLimit = Math.max(1, Math.min(50, Math.trunc(limit)));
  const sorted = sortLibraryItemsDesc(items);

  let startIndex = 0;
  if (cursor) {
    const idx = sorted.findIndex((item) => item.id === cursor);
    if (idx >= 0) {
      startIndex = idx + 1;
    } else {
      return { items: [], nextCursor: null };
    }
  }

  const pageItems = sorted.slice(startIndex, startIndex + safeLimit);
  const hasMore = startIndex + pageItems.length < sorted.length;
  const last = pageItems[pageItems.length - 1];

  return {
    items: pageItems,
    nextCursor: hasMore && last ? last.id : null,
  };
}
