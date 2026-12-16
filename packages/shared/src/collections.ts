import type { MediaStatus, MediaType } from './media.ts';
import { matchesSearchTokens, normalizeSearchText, tokenizeSearchQuery } from './pagination.ts';

export interface CollectionPreviewSlot {
  id: string;
  type: MediaType;
  title: string;
  coverUrl: string | null;
}

export interface CollectionLibraryItemLike {
  id: string;
  type: MediaType;
  title: string;
  coverUrl?: string | null;
  status: MediaStatus;
  rating?: number | null;
  collectionIds: readonly string[];
  updatedAt?: string | null;
}

export interface CollectionLike {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  allowedTypes: readonly MediaType[];
  itemCount: number;
  previewItems?: readonly CollectionPreviewSlot[];
  shareId?: string | null;
  sharedAt?: string | null;
  updatedAt?: string;
}

export interface CollectionTypeCountsData {
  book: number;
  movie: number;
  series: number;
  music: number;
}

export type CollectionMediaTypeFilter = 'all' | MediaType;

export interface CollectionComputedStats {
  totalItems: number;
  knownItemsCount: number;
  completedCount: number;
  completionPercent: number;
  ratedCount: number;
  averageRating: number | null;
  typeCounts: CollectionTypeCountsData;
  mosaicItems: CollectionPreviewSlot[];
  isPartialSample: boolean;
}

const MAX_MOSAIC_SLOTS = 4;

const ORDERED_MEDIA_TYPES: readonly MediaType[] = ['book', 'movie', 'series', 'music'];

const TYPE_BREAKDOWN_LABELS: Record<MediaType, { singular: string; plural: string }> = {
  book: { singular: 'livro', plural: 'livros' },
  movie: { singular: 'filme', plural: 'filmes' },
  series: { singular: 'série', plural: 'séries' },
  music: { singular: 'música', plural: 'músicas' },
};

function compareUpdatedDesc(a: CollectionLibraryItemLike, b: CollectionLibraryItemLike): number {
  const ta = a.updatedAt ? Date.parse(a.updatedAt) : Number.NaN;
  const tb = b.updatedAt ? Date.parse(b.updatedAt) : Number.NaN;
  const validA = !Number.isNaN(ta);
  const validB = !Number.isNaN(tb);
  if (validA && validB && tb !== ta) {
    return tb - ta;
  }
  if (validA !== validB) {
    return validB ? 1 : -1;
  }
  return b.id.localeCompare(a.id);
}

export function computeCollectionStats(
  collection: CollectionLike,
  libraryItems: readonly CollectionLibraryItemLike[],
  explicitMembers?: readonly CollectionLibraryItemLike[],
): CollectionComputedStats {
  const memberById = new Map<string, CollectionLibraryItemLike>();
  const orderedMembers: CollectionLibraryItemLike[] = [];

  if (explicitMembers) {
    for (const member of explicitMembers) {
      if (!member.id || memberById.has(member.id)) continue;
      memberById.set(member.id, member);
      orderedMembers.push(member);
    }
  }

  const libraryMembers = libraryItems
    .filter((item) => item.collectionIds.includes(collection.id) && !memberById.has(item.id))
    .sort(compareUpdatedDesc);

  for (const item of libraryMembers) {
    if (!item.id || memberById.has(item.id)) continue;
    memberById.set(item.id, item);
    orderedMembers.push(item);
  }

  const typeCounts: CollectionTypeCountsData = {
    book: 0,
    movie: 0,
    series: 0,
    music: 0,
  };

  let completedCount = 0;
  let ratedCount = 0;
  let ratingSum = 0;

  for (const member of orderedMembers) {
    typeCounts[member.type] += 1;
    if (member.status === 'completed') {
      completedCount += 1;
    }
    if (typeof member.rating === 'number' && member.rating >= 1 && member.rating <= 5) {
      ratedCount += 1;
      ratingSum += member.rating;
    }
  }

  const knownItemsCount = orderedMembers.length;
  const totalItems = Math.max(0, Math.max(collection.itemCount, knownItemsCount));
  const completionPercent =
    knownItemsCount > 0 ? Math.round((completedCount / knownItemsCount) * 100) : 0;
  const averageRating = ratedCount > 0 ? Math.round((ratingSum / ratedCount) * 10) / 10 : null;
  const isPartialSample = totalItems > knownItemsCount;

  const mosaicItems: CollectionPreviewSlot[] = [];
  const seenMosaicIds = new Set<string>();

  for (const member of orderedMembers) {
    if (mosaicItems.length >= MAX_MOSAIC_SLOTS) break;
    if (seenMosaicIds.has(member.id)) continue;
    seenMosaicIds.add(member.id);
    mosaicItems.push({
      id: member.id,
      type: member.type,
      title: member.title,
      coverUrl: member.coverUrl ?? null,
    });
  }

  for (const preview of collection.previewItems ?? []) {
    if (mosaicItems.length >= MAX_MOSAIC_SLOTS) break;
    if (!preview.id || seenMosaicIds.has(preview.id)) continue;
    seenMosaicIds.add(preview.id);
    mosaicItems.push({
      id: preview.id,
      type: preview.type,
      title: preview.title,
      coverUrl: preview.coverUrl ?? null,
    });
  }

  return {
    totalItems,
    knownItemsCount,
    completedCount,
    completionPercent,
    ratedCount,
    averageRating,
    typeCounts,
    mosaicItems,
    isPartialSample,
  };
}

export function filterCollections<T extends CollectionLike>(
  collections: readonly T[],
  filters: {
    status: 'active' | 'archived';
    query?: string;
    mediaType?: CollectionMediaTypeFilter;
  },
  statsById?: ReadonlyMap<string, Pick<CollectionComputedStats, 'typeCounts' | 'mosaicItems'>>,
): T[] {
  const queryTokens = filters.query ? tokenizeSearchQuery(filters.query) : [];
  const mediaType = filters.mediaType ?? 'all';

  return collections.filter((col) => {
    if ((col.status ?? 'active') !== filters.status) {
      return false;
    }

    if (mediaType !== 'all') {
      const stats = statsById?.get(col.id);
      const hasInCounts = (stats?.typeCounts[mediaType] ?? 0) > 0;
      const hasInMosaic = Boolean(stats?.mosaicItems.some((item) => item.type === mediaType));
      const hasInPreviews = Boolean(col.previewItems?.some((item) => item.type === mediaType));
      const allowsType = col.allowedTypes.includes(mediaType);
      if (!hasInCounts && !hasInMosaic && !hasInPreviews && !allowsType) {
        return false;
      }
    }

    if (queryTokens.length > 0 && !matchesSearchTokens(queryTokens, [col.name, col.description])) {
      return false;
    }

    return true;
  });
}

export function formatCollectionTypeBreakdown(
  typeCounts: CollectionTypeCountsData,
): Array<{ type: MediaType; count: number; label: string }> {
  const out: Array<{ type: MediaType; count: number; label: string }> = [];
  for (const mediaType of ORDERED_MEDIA_TYPES) {
    const count = typeCounts[mediaType];
    if (count <= 0) continue;
    const labels = TYPE_BREAKDOWN_LABELS[mediaType];
    out.push({
      type: mediaType,
      count,
      label: `${count} ${count === 1 ? labels.singular : labels.plural}`,
    });
  }
  return out;
}

export function buildCollectionMonogram(name: string): string {
  const normalized = normalizeSearchText(name);
  if (!normalized) {
    return 'BK';
  }
  const words = normalized.split(' ').filter(Boolean);
  const firstWord = words[0];
  const secondWord = words[1];
  if (firstWord && secondWord) {
    const c1 = firstWord.charAt(0).toUpperCase();
    const c2 = secondWord.charAt(0).toUpperCase();
    return `${c1}${c2}`;
  }
  if (firstWord) {
    return firstWord.slice(0, 2).toUpperCase();
  }
  return 'BK';
}

export function buildCollectionSharePath(shareId: string): string {
  const trimmed = shareId.trim();
  if (!trimmed) {
    return '/vitrine';
  }
  return `/vitrine?id=${encodeURIComponent(trimmed)}`;
}

export function buildCollectionShareUrl(shareId: string, origin?: string | null): string {
  const path = buildCollectionSharePath(shareId);
  const cleanOrigin = origin?.trim().replace(/\/+$/, '');
  if (!cleanOrigin) {
    return path;
  }
  return `${cleanOrigin}${path}`;
}

export function formatCollectionShareText(
  showcase: {
    name: string;
    itemCount: number;
    completedCount: number;
    averageRating?: number | null;
    typeCounts: CollectionTypeCountsData;
  },
  url: string,
): string {
  const itemLabel = showcase.itemCount === 1 ? '1 item' : `${showcase.itemCount} itens`;
  const breakdown = formatCollectionTypeBreakdown(showcase.typeCounts)
    .map((entry) => entry.label)
    .join(', ');
  const pct =
    showcase.itemCount > 0 ? Math.round((showcase.completedCount / showcase.itemCount) * 100) : 0;

  const segments = [
    `Coleção "${showcase.name}" no Bookself`,
    breakdown ? `${itemLabel} (${breakdown})` : itemLabel,
    `${pct}% concluído`,
  ];
  if (typeof showcase.averageRating === 'number' && showcase.averageRating > 0) {
    segments.push(`nota média ★ ${showcase.averageRating.toFixed(1)}`);
  }

  return `${segments.join(' · ')}\n${url}`;
}
