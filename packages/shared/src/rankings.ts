import { z } from 'zod';

export const RANKING_MEDIA_TYPES = ['book', 'movie'] as const;
export type RankingMediaType = (typeof RANKING_MEDIA_TYPES)[number];

export const RANKING_SCOPES = ['year', 'all_time'] as const;
export type RankingScope = (typeof RANKING_SCOPES)[number];

export const RANKING_MIN_YEAR = 1900;
export const RANKING_MAX_YEAR = 2100;
export const RANKING_NOTE_MAX_LENGTH = 280;
export const RANKING_PODIUM_SIZE = 3;
export const RANKING_TOP_TIER_SIZE = 10;

export interface RankYearEntry {
  year: number;
  position: number;
}

export interface ItemRankSummary {
  allTimePosition: number | null;
  years: RankYearEntry[];
}

export interface RankingEntry {
  mediaItemId: string;
  position: number;
  title: string;
  creator: string | null;
  coverUrl: string | null;
  rating: number | null;
  sourceYear: number | null;
  note: string;
  addedAt: string;
  updatedAt: string;
}

export interface Ranking {
  id: string;
  mediaType: RankingMediaType;
  scope: RankingScope;
  year: number | null;
  entries: RankingEntry[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface RankingSummary {
  id: string;
  mediaType: RankingMediaType;
  scope: RankingScope;
  year: number | null;
  entryCount: number;
  topEntries: RankingEntry[];
  updatedAt: string | null;
}

export interface ParsedRankingId {
  mediaType: RankingMediaType;
  scope: RankingScope;
  year: number | null;
}

export const RANKING_MEDIA_LABELS: Record<
  RankingMediaType,
  { singular: string; plural: string; allTimeTitle: string; annualSubtitle: string }
> = {
  book: {
    singular: 'livro',
    plural: 'livros',
    allTimeTitle: 'Ranking da Vida',
    annualSubtitle: 'Os melhores livros que marcaram este ano.',
  },
  movie: {
    singular: 'filme',
    plural: 'filmes',
    allTimeTitle: 'Ranking da Vida',
    annualSubtitle: 'Os melhores filmes que marcaram este ano.',
  },
};

export function isValidRankingMediaType(value: string): value is RankingMediaType {
  return value === 'book' || value === 'movie';
}

export function isValidRankingYear(year: number): boolean {
  return Number.isInteger(year) && year >= RANKING_MIN_YEAR && year <= RANKING_MAX_YEAR;
}

export function buildRankingId(
  mediaType: RankingMediaType,
  scope: RankingScope,
  year?: number | null,
): string {
  if (scope === 'all_time') {
    return `${mediaType}_all_time`;
  }
  if (year === undefined || year === null || !isValidRankingYear(year)) {
    throw new Error(`Invalid ranking year: ${String(year)}`);
  }
  return `${mediaType}_${year}`;
}

export function parseRankingId(id: string): ParsedRankingId | null {
  const trimmed = id.trim();
  const match = /^(book|movie)_(all_time|\d{4})$/.exec(trimmed);
  if (!match) return null;
  const mediaType = match[1] as RankingMediaType;
  const suffix = match[2] as string;
  if (suffix === 'all_time') {
    return { mediaType, scope: 'all_time', year: null };
  }
  const year = Number(suffix);
  if (!isValidRankingYear(year)) return null;
  return { mediaType, scope: 'year', year };
}

export function getPrimaryYearRank(
  summary: ItemRankSummary | null | undefined,
): RankYearEntry | null {
  if (!summary || !Array.isArray(summary.years) || summary.years.length === 0) {
    return null;
  }
  let best: RankYearEntry | null = null;
  for (const entry of summary.years) {
    if (!best || entry.year > best.year) {
      best = entry;
    }
  }
  return best;
}

export function getYearRankForYear(
  summary: ItemRankSummary | null | undefined,
  year: number,
): RankYearEntry | null {
  if (!summary || !Array.isArray(summary.years)) return null;
  return summary.years.find((entry) => entry.year === year) ?? null;
}

export function formatYearRankBadge(entry: RankYearEntry): string {
  return `#${entry.position} · ${entry.year}`;
}

export function formatAllTimeRankBadge(position: number): string {
  return `#${position} Geral`;
}

export function hasAnyRank(summary: ItemRankSummary | null | undefined): boolean {
  if (!summary) return false;
  return summary.allTimePosition !== null || summary.years.length > 0;
}

/**
 * Comparator placing ranked items first:
 * 1) items in Ranking da Vida ordered by allTimePosition ASC
 * 2) items only in annual rankings ordered by latest year DESC, then position ASC
 * 3) unranked items last (returns 0 so caller breaks ties deterministically)
 */
export function compareByRankSummary(
  a: ItemRankSummary | null | undefined,
  b: ItemRankSummary | null | undefined,
): number {
  const aAll = a?.allTimePosition ?? null;
  const bAll = b?.allTimePosition ?? null;
  if (aAll !== null && bAll !== null) {
    if (aAll !== bAll) return aAll - bAll;
  } else if (aAll !== null) {
    return -1;
  } else if (bAll !== null) {
    return 1;
  }

  const aYear = getPrimaryYearRank(a);
  const bYear = getPrimaryYearRank(b);
  if (aYear !== null && bYear !== null) {
    if (aYear.year !== bYear.year) return bYear.year - aYear.year;
    if (aYear.position !== bYear.position) return aYear.position - bYear.position;
    return 0;
  }
  if (aYear !== null) return -1;
  if (bYear !== null) return 1;
  return 0;
}

export function suggestRankingYear(
  finishedAt: string | null | undefined,
  fallbackYear: number = new Date().getFullYear(),
): number {
  if (finishedAt) {
    const parsed = new Date(finishedAt);
    if (!Number.isNaN(parsed.getTime())) {
      const year = parsed.getUTCFullYear();
      if (isValidRankingYear(year)) {
        return year;
      }
    }
  }
  if (isValidRankingYear(fallbackYear)) {
    return fallbackYear;
  }
  return new Date().getFullYear();
}

export function buildRankingYearOptions(
  existingYears: readonly number[],
  currentYear: number = new Date().getFullYear(),
): number[] {
  const set = new Set<number>(existingYears);
  set.add(currentYear);
  return Array.from(set).sort((a, b) => b - a);
}

export function moveItemInArray<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    fromIndex >= items.length ||
    toIndex < 0 ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  if (moved === undefined) return [...items];
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function getRankingTierLabel(position: number): string | null {
  if (position === 1) return 'Favorito nº 1';
  if (position <= RANKING_PODIUM_SIZE) return 'Pódio';
  if (position <= RANKING_TOP_TIER_SIZE) return 'Top 10';
  return null;
}

export const rankingNoteSchema = z
  .string()
  .trim()
  .max(RANKING_NOTE_MAX_LENGTH, `A nota deve ter no máximo ${RANKING_NOTE_MAX_LENGTH} caracteres`);

export const createRankingEntrySchema = z
  .object({
    mediaItemId: z.string().trim().min(1, 'Selecione um item da biblioteca'),
    position: z.number().int().min(1).optional(),
    note: rankingNoteSchema.optional(),
    sourceYear: z.number().int().min(RANKING_MIN_YEAR).max(RANKING_MAX_YEAR).nullable().optional(),
  })
  .strict();

export type CreateRankingEntryInput = z.infer<typeof createRankingEntrySchema>;

export const updateRankingEntrySchema = z
  .object({
    position: z.number().int().min(1).optional(),
    note: rankingNoteSchema.nullable().optional(),
  })
  .strict();

export type UpdateRankingEntryInput = z.infer<typeof updateRankingEntrySchema>;

export const reorderRankingSchema = z
  .object({
    orderedMediaItemIds: z.array(z.string().trim().min(1)).max(100),
  })
  .strict();

export type ReorderRankingInput = z.infer<typeof reorderRankingSchema>;

export const promoteRankingEntrySchema = z
  .object({
    mediaItemId: z.string().trim().min(1, 'Selecione um item da biblioteca'),
    sourceYear: z.number().int().min(RANKING_MIN_YEAR).max(RANKING_MAX_YEAR),
    position: z.number().int().min(1).optional(),
    note: rankingNoteSchema.nullable().optional(),
  })
  .strict();

export type PromoteRankingEntryInput = z.infer<typeof promoteRankingEntrySchema>;
