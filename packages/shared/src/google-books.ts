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

const openLibraryDocSchema = z.object({
  key: z.string().optional(),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  author_name: z.array(z.string()).optional(),
  publisher: z.array(z.string()).optional(),
  first_publish_year: z.number().int().positive().optional(),
  publish_date: z.array(z.string()).optional(),
  number_of_pages_median: z.number().int().positive().optional(),
  isbn: z.array(z.string()).optional(),
  cover_i: z.number().int().positive().optional(),
  subject: z.array(z.string()).optional(),
  language: z.array(z.string()).optional(),
  first_sentence: z.union([z.string(), z.array(z.string())]).optional(),
});

const openLibraryApiResponseSchema = z.object({
  docs: z.array(openLibraryDocSchema).optional(),
});

export const OPEN_LIBRARY_SEARCH_FIELDS =
  'key,title,subtitle,author_name,publisher,first_publish_year,number_of_pages_median,isbn,cover_i,subject,language,first_sentence';

function isbn13CheckDigit(prefix: string): number {
  let sum = 0;
  for (let i = 0; i < prefix.length; i += 1) {
    sum += Number(prefix[i]) * (1 + 2 * (i % 2));
  }
  return (10 - (sum % 10)) % 10;
}

/** Normalizes a valid ISBN-10 or ISBN-13 into canonical 13-digit ISBN-13, or returns null. */
export function normalizeBookIsbn(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[-\s]/g, '').toUpperCase();

  if (digits.length === 10) {
    let total = 0;
    for (let i = 0; i < 10; i += 1) {
      const ch = digits[i];
      if (!ch) return null;
      const val = i === 9 && ch === 'X' ? 10 : Number(ch);
      if (!Number.isInteger(val) || val < 0 || val > 9 + (i === 9 ? 1 : 0)) {
        return null;
      }
      total += (10 - i) * val;
    }
    if (total % 11 !== 0) return null;
    const prefix = `978${digits.slice(0, 9)}`;
    return `${prefix}${isbn13CheckDigit(prefix)}`;
  }

  if (digits.length === 13 && (digits.startsWith('978') || digits.startsWith('979'))) {
    if (!/^\d{13}$/.test(digits)) return null;
    const check = isbn13CheckDigit(digits.slice(0, 12));
    return check === Number(digits[12]) ? digits : null;
  }

  return null;
}

/** Extracts a valid normalized ISBN if the search query is an ISBN or `isbn:<value>` query. */
export function extractQueryIsbn(query: string): string | null {
  const trimmed = query.trim();
  const withoutPrefix = trimmed.toLowerCase().startsWith('isbn:') ? trimmed.slice(5) : trimmed;
  return normalizeBookIsbn(withoutPrefix);
}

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

function pickOpenLibraryIsbn(
  candidates?: readonly string[],
  preferredIsbn?: string | null,
): string | null {
  if (!candidates || candidates.length === 0) return null;

  const targetIsbn = normalizeBookIsbn(preferredIsbn);
  let firstIsbn13: string | null = null;
  let firstIsbn10: string | null = null;
  let fallback: string | null = null;

  for (const raw of candidates) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const normalized = normalizeBookIsbn(trimmed);
    if (targetIsbn && normalized === targetIsbn) {
      return targetIsbn;
    }

    const compact = trimmed.replace(/[-\s]/g, '');
    if (compact.length === 13 && !firstIsbn13) {
      firstIsbn13 = compact;
    } else if (compact.length === 10 && !firstIsbn10) {
      firstIsbn10 = compact;
    } else if (!fallback) {
      fallback = trimmed;
    }
  }

  return firstIsbn13 ?? firstIsbn10 ?? fallback;
}

/** Normalizes Open Library Search API payloads into `GoogleBookSuggestion` items. */
export function parseOpenLibraryResponse(
  payload: unknown,
  options: { preferredIsbn?: string | null } = {},
): GoogleBookSuggestion[] {
  const parsed = openLibraryApiResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.docs) {
    return [];
  }

  const results: GoogleBookSuggestion[] = [];

  for (let index = 0; index < parsed.data.docs.length; index += 1) {
    const doc = parsed.data.docs[index];
    if (!doc) continue;

    const title = doc.title?.trim();
    if (!title) continue;

    const rawKey = doc.key?.trim();
    const id = rawKey ? `ol:${rawKey.replace(/^\/works\//, '')}` : `ol-${index}-${title}`;

    const authors = (doc.author_name ?? []).map((a) => a.trim()).filter(Boolean);
    const author = authors.length > 0 ? authors.join(', ') : 'Autor desconhecido';

    const publisher = (doc.publisher ?? []).map((p) => p.trim()).find(Boolean) ?? null;
    const rawPublishDate = (doc.publish_date ?? []).map((d) => d.trim()).find(Boolean) ?? null;
    const publishYear = doc.first_publish_year ?? extractPublishYear(rawPublishDate ?? undefined);
    const publishedDate = rawPublishDate ?? (publishYear ? String(publishYear) : null);

    const rawSentence = Array.isArray(doc.first_sentence)
      ? doc.first_sentence.map((s) => s.trim()).find(Boolean)
      : doc.first_sentence;

    const language = (doc.language ?? []).map((l) => l.trim()).find(Boolean) ?? null;
    const coverUrl = doc.cover_i
      ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg?default=false`
      : null;

    results.push({
      id,
      title,
      subtitle: doc.subtitle?.trim() || null,
      author,
      authors,
      publisher,
      publishedDate,
      publishYear,
      totalPages: doc.number_of_pages_median ?? null,
      isbn: pickOpenLibraryIsbn(doc.isbn, options.preferredIsbn),
      categories: normalizeCategories(doc.subject),
      description: cleanDescription(rawSentence),
      coverUrl,
      language,
    });
  }

  return results;
}

const GOOGLE_BOOKS_COOLDOWN_MS = 60_000;
let googleBooksCooldownUntil = 0;

export function resetGoogleBooksCooldownForTests(): void {
  googleBooksCooldownUntil = 0;
}

export interface SearchPublicBooksOptions {
  limit?: number;
  signal?: AbortSignal;
  fetchFn?: typeof fetch;
  now?: () => number;
}

function isAbortError(err: unknown): boolean {
  return (
    (typeof DOMException !== 'undefined' &&
      err instanceof DOMException &&
      err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  );
}

/**
 * Queries public Google Books API directly and falls back to Open Library on rate-limits (429),
 * upstream errors, or empty results.
 */
export async function searchPublicBooksFallback(
  query: string,
  options: SearchPublicBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 8));
  const fetchImpl = options.fetchFn ?? fetch;
  const nowFn = options.now ?? Date.now;
  const preferredIsbn = extractQueryIsbn(trimmed);
  const effectiveQuery = preferredIsbn ? `isbn:${preferredIsbn}` : trimmed;

  const filterByIsbn = (items: GoogleBookSuggestion[]) =>
    preferredIsbn ? items.filter((item) => normalizeBookIsbn(item.isbn) === preferredIsbn) : items;

  let googleSucceededEmpty = false;
  let googleStatus: number | null = null;
  let googleError: Error | null = null;

  if (nowFn() >= googleBooksCooldownUntil) {
    const params = new URLSearchParams({
      q: effectiveQuery,
      maxResults: String(limit),
      printType: 'books',
    });

    try {
      const response = await fetchImpl(
        `https://www.googleapis.com/books/v1/volumes?${params.toString()}`,
        options.signal ? { signal: options.signal } : undefined,
      );
      if (response.ok) {
        const json: unknown = await response.json();
        const items = filterByIsbn(parseGoogleBooksResponse(json));
        if (items.length > 0) {
          return items;
        }
        googleSucceededEmpty = true;
      } else {
        googleStatus = response.status;
        if (response.status === 429) {
          googleBooksCooldownUntil = nowFn() + GOOGLE_BOOKS_COOLDOWN_MS;
        }
        googleError = new Error(`Erro ao consultar Google Books (${response.status})`);
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      googleError = err instanceof Error ? err : new Error('Erro ao consultar Google Books');
    }
  } else {
    googleStatus = 429;
  }

  const olParams = new URLSearchParams({
    q: effectiveQuery,
    limit: String(limit),
    fields: OPEN_LIBRARY_SEARCH_FIELDS,
  });

  try {
    const olResponse = await fetchImpl(
      `https://openlibrary.org/search.json?${olParams.toString()}`,
      options.signal ? { signal: options.signal } : undefined,
    );
    if (olResponse.ok) {
      const olJson: unknown = await olResponse.json();
      return filterByIsbn(parseOpenLibraryResponse(olJson, { preferredIsbn }));
    }
    if (googleSucceededEmpty) {
      return [];
    }
    if (googleStatus === 429 || olResponse.status === 429) {
      throw new Error(
        'Limite de consultas atingido no catálogo de livros. Tente novamente em instantes.',
      );
    }
    throw new Error(`Erro ao consultar catálogo de livros (${olResponse.status})`);
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    if (googleSucceededEmpty) {
      return [];
    }
    if (
      err instanceof Error &&
      (err.message.startsWith('Limite de consultas') ||
        err.message.startsWith('Erro ao consultar catálogo'))
    ) {
      throw err;
    }
    if (googleStatus === 429) {
      throw new Error(
        'Limite de consultas atingido no catálogo de livros. Tente novamente em instantes.',
      );
    }
    throw (
      googleError ??
      (err instanceof Error ? err : new Error('Erro ao consultar catálogo de livros.'))
    );
  }
}
