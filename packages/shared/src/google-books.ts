import { z } from 'zod';

export const googleBookSuggestionSchema = z.object({
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  author: z.string(),
  authors: z.array(z.string()),
  publisher: z.string().nullable(),
  publishedDate: z.string().nullable(),
  publishYear: z.number().int().nullable(),
  totalPages: z.number().int().positive().nullable(),
  isbn: z.string().nullable(),
  categories: z.array(z.string()),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  language: z.string().nullable(),
});

export type GoogleBookSuggestion = z.infer<typeof googleBookSuggestionSchema>;

const googleBooksVolumeSchema = z.object({
  id: z.string(),
  volumeInfo: z
    .object({
      title: z.string().optional(),
      subtitle: z.string().optional(),
      authors: z.array(z.string()).optional(),
      publisher: z.string().optional(),
      publishedDate: z.string().optional(),
      description: z.string().optional(),
      pageCount: z.number().int().positive().optional(),
      categories: z.array(z.string()).optional(),
      language: z.string().optional(),
      industryIdentifiers: z
        .array(
          z.object({
            type: z.string().optional(),
            identifier: z.string().optional(),
          }),
        )
        .optional(),
      imageLinks: z
        .object({
          smallThumbnail: z.string().optional(),
          thumbnail: z.string().optional(),
          small: z.string().optional(),
          medium: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

const googleBooksApiResponseSchema = z.object({
  items: z.array(googleBooksVolumeSchema).optional(),
});

export function normalizeGoogleBooksCoverUrl(rawUrl?: string | null): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol === 'http:') {
      url.protocol = 'https:';
    }
    if (url.protocol !== 'https:') {
      return null;
    }
    if (url.searchParams.get('edge') === 'curl') {
      url.searchParams.delete('edge');
    }
    return url.toString();
  } catch {
    return null;
  }
}

function extractPreferredIsbn(
  identifiers?: ReadonlyArray<{ type?: string; identifier?: string }>,
): string | null {
  if (!identifiers || identifiers.length === 0) return null;

  let isbn10: string | null = null;
  let fallback: string | null = null;

  for (const entry of identifiers) {
    const value = entry.identifier?.trim();
    if (!value) continue;

    if (entry.type === 'ISBN_13') {
      return value;
    }
    if (entry.type === 'ISBN_10' && !isbn10) {
      isbn10 = value;
    }
    if (!fallback) {
      fallback = value;
    }
  }

  return isbn10 ?? fallback;
}

function extractPublishYear(publishedDate?: string): number | null {
  if (!publishedDate) return null;
  const match = /^(\d{4})/.exec(publishedDate.trim());
  if (!match?.[1]) return null;
  const year = Number(match[1]);
  return Number.isInteger(year) ? year : null;
}

function cleanDescription(raw?: string): string | null {
  if (!raw) return null;
  const stripped = raw
    .replace(/<\/?(?:p|br|div|li|h[1-6])\b[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return null;
  if (stripped.length <= 500) {
    return stripped;
  }
  return `${stripped.slice(0, 497).trimEnd()}...`;
}

function normalizeCategories(categories?: readonly string[]): string[] {
  if (!categories || categories.length === 0) return [];
  const unique = new Set<string>();
  for (const cat of categories) {
    const trimmed = cat.trim();
    if (trimmed) {
      unique.add(trimmed);
    }
    if (unique.size >= 4) break;
  }
  return Array.from(unique);
}

export function parseGoogleBooksResponse(payload: unknown): GoogleBookSuggestion[] {
  const parsed = googleBooksApiResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.items) {
    return [];
  }

  const results: GoogleBookSuggestion[] = [];

  for (const item of parsed.data.items) {
    const info = item.volumeInfo;
    const title = info?.title?.trim();
    if (!title) continue;

    const authors = (info?.authors ?? []).map((a) => a.trim()).filter(Boolean);
    const author = authors.length > 0 ? authors.join(', ') : 'Autor desconhecido';

    const rawCover =
      info?.imageLinks?.medium ??
      info?.imageLinks?.small ??
      info?.imageLinks?.thumbnail ??
      info?.imageLinks?.smallThumbnail ??
      null;

    const subtitle = info?.subtitle?.trim() || null;
    const publisher = info?.publisher?.trim() || null;
    const publishedDate = info?.publishedDate?.trim() || null;
    const language = info?.language?.trim() || null;

    results.push({
      id: item.id,
      title,
      subtitle,
      author,
      authors,
      publisher,
      publishedDate,
      publishYear: extractPublishYear(publishedDate ?? undefined),
      totalPages: info?.pageCount ?? null,
      isbn: extractPreferredIsbn(info?.industryIdentifiers),
      categories: normalizeCategories(info?.categories),
      description: cleanDescription(info?.description),
      coverUrl: normalizeGoogleBooksCoverUrl(rawCover),
      language,
    });
  }

  return results;
}
