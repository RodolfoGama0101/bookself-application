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
          large: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
});

const googleBooksApiResponseSchema = z.object({
  items: z.array(googleBooksVolumeSchema).optional(),
});

const GOOGLE_BOOKS_MAX_FETCH_RESULTS = 40;
const GOOGLE_BOOKS_COOLDOWN_MS = 60_000;

const PT_STOP_WORDS = new Set([
  'o',
  'a',
  'os',
  'as',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'e',
  'em',
  'um',
  'uma',
  'uns',
  'umas',
  'para',
  'por',
  'com',
  'sem',
  'no',
  'na',
  'nos',
  'nas',
  'ao',
  'aos',
  'se',
  'que',
  'the',
  'of',
  'to',
  'and',
  'in',
]);

const BUNDLE_OR_GUIDE_WORDS = ['kit', 'box', 'guia', 'resumo', 'estudo', 'analise', 'colecao'];

const EDITION_SUFFIX_PHRASES = [
  'edicao de luxo',
  'edicao especial',
  'edicao comemorativa',
  'edicao de colecionador',
  'sucesso no tiktok',
  'capa dura',
  'brindes',
];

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

/**
 * Extracts only a valid ISBN-13 (preferred) or normalized ISBN-10,
 * discarding internal library identifiers such as OCLC:, IND:, or VAND:.
 */
function extractPreferredIsbn(
  identifiers?: ReadonlyArray<{ type?: string; identifier?: string }>,
): string | null {
  if (!identifiers || identifiers.length === 0) return null;

  let isbn10: string | null = null;

  for (const entry of identifiers) {
    const value = entry.identifier?.trim();
    if (!value) continue;

    if (entry.type === 'ISBN_13') {
      const normalized = normalizeBookIsbn(value);
      if (normalized) return normalized;
    } else if (entry.type === 'ISBN_10' && !isbn10) {
      const normalized = normalizeBookIsbn(value);
      if (normalized) isbn10 = normalized;
    }
  }

  return isbn10;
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

function normalizeForRanking(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function significantTokens(normText: string): string[] {
  const parts = normText.split(/\s+/).filter(Boolean);
  const unique = new Set<string>();
  for (const part of parts) {
    if (part.length < 2 || PT_STOP_WORDS.has(part)) continue;
    unique.add(part);
  }
  if (unique.size === 0 && parts.length > 0) {
    return parts;
  }
  return Array.from(unique);
}

function extractMainTitle(query: string): string {
  for (const sep of [':', ' — ', ' – ', ' - ']) {
    const idx = query.indexOf(sep);
    if (idx <= 0) continue;
    const head = query.slice(0, idx).trim();
    if ([...head].length >= 4) {
      return head;
    }
  }
  return '';
}

function stripParenthetical(raw: string): string {
  return raw.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
}

function isCompleteBookEdition(item: GoogleBookSuggestion): boolean {
  return Boolean(
    item.coverUrl &&
    item.totalPages &&
    item.totalPages >= 40 &&
    item.publisher &&
    item.author !== 'Autor desconhecido' &&
    item.isbn,
  );
}

function hasStrongCompleteBookMatch(
  items: readonly GoogleBookSuggestion[],
  fullQuery: string,
  mainTitle: string,
): boolean {
  const fullNorm = normalizeForRanking(fullQuery);
  const mainNorm = normalizeForRanking(mainTitle);
  for (const item of items) {
    const titleNorm = normalizeForRanking(item.title);
    const titleNoParen = normalizeForRanking(stripParenthetical(item.title));
    const subNorm = item.subtitle ? normalizeForRanking(item.subtitle) : '';
    const combined = subNorm ? `${titleNorm} ${subNorm}`.trim() : titleNorm;
    const titleMatch =
      combined === fullNorm ||
      titleNorm === fullNorm ||
      titleNoParen === fullNorm ||
      (mainNorm !== '' && (titleNorm === mainNorm || titleNoParen === mainNorm));
    if (titleMatch && isCompleteBookEdition(item)) {
      return true;
    }
  }
  return false;
}

function countTokenMatches(tokens: readonly string[], haystack: string): number {
  if (tokens.length === 0 || !haystack) return 0;
  const words = new Set(haystack.split(/\s+/).filter(Boolean));
  let matched = 0;
  for (const token of tokens) {
    if (words.has(token)) matched += 1;
  }
  return matched;
}

function containsWord(normText: string, word: string): boolean {
  return normText.split(/\s+/).includes(word);
}

function scoreBookSuggestion(
  item: GoogleBookSuggestion,
  fullNorm: string,
  mainNorm: string,
  queryTokens: readonly string[],
  mainTokens: readonly string[],
  queryHasBundle: boolean,
  queryHasEdition: boolean,
): { score: number; relevant: boolean } {
  const titleNorm = normalizeForRanking(item.title);
  const titleNoParen = normalizeForRanking(stripParenthetical(item.title));
  const subtitleNorm = item.subtitle ? normalizeForRanking(item.subtitle) : '';
  const combinedTitle = `${titleNorm} ${subtitleNorm}`.trim();
  const authorNorm = normalizeForRanking(item.author);
  const titleAndAuthor = `${combinedTitle} ${authorNorm}`.trim();

  let score = 0;
  let relevant = false;

  if (subtitleNorm && combinedTitle === fullNorm) {
    score += 135;
    relevant = true;
  } else if (titleNorm === fullNorm) {
    score += 125;
    relevant = true;
  } else if (titleNoParen && titleNoParen === fullNorm) {
    score += 110;
    relevant = true;
  } else if (mainNorm && titleNorm === mainNorm) {
    score += 115;
    relevant = true;
  } else if (mainNorm && titleNoParen === mainNorm) {
    score += 100;
    relevant = true;
  } else if (titleNorm.startsWith(`${fullNorm} `)) {
    score += 85;
    relevant = true;
  } else if (mainNorm && titleNorm.startsWith(`${mainNorm} `)) {
    score += 80;
    relevant = true;
  }

  if (!relevant) {
    const matchedTitle = countTokenMatches(queryTokens, combinedTitle);
    const matchedMain = countTokenMatches(mainTokens, combinedTitle);
    const matchedAll = countTokenMatches(queryTokens, titleAndAuthor);

    if (mainTokens.length > 0 && matchedMain === mainTokens.length) {
      score += 75;
      relevant = true;
    } else if (queryTokens.length > 0 && matchedTitle === queryTokens.length) {
      score += 70;
      relevant = true;
    } else if (queryTokens.length > 0 && matchedAll === queryTokens.length) {
      score += 65;
      relevant = true;
    } else if (matchedAll > 0) {
      const ratio = matchedAll / Math.max(1, queryTokens.length);
      score += Math.trunc(ratio * 40);
      if (queryTokens.length === 1 || ratio >= 0.5) {
        relevant = true;
      }
    }
  }

  if (item.language) {
    const lang = item.language.trim().toLowerCase();
    if (lang === 'pt-br') {
      score += 25;
    } else if (lang === 'pt' || lang.startsWith('pt-') || lang === 'por') {
      score += 18;
    }
  }

  if (item.isbn) {
    if (item.isbn.startsWith('97865') || item.isbn.startsWith('97885')) {
      score += 18;
    } else if (item.isbn.startsWith('978989')) {
      score += 6;
    } else {
      score += 8;
    }
  }

  if (item.coverUrl) score += 32;
  if (item.totalPages) score += item.totalPages >= 40 ? 20 : 2;
  if (item.publisher) score += 12;
  if (item.author !== 'Autor desconhecido') score += 10;
  if (item.description) score += 6;

  if (item.publishYear !== null) {
    if (item.publishYear >= 2000) score += 8;
    else if (item.publishYear >= 1970) score += 4;
    else if (item.publishYear < 1930) score -= 15;
  }

  if (!queryHasBundle && BUNDLE_OR_GUIDE_WORDS.some((w) => containsWord(titleNorm, w))) {
    score -= 22;
  }

  if (
    !queryHasEdition &&
    EDITION_SUFFIX_PHRASES.some((p) => titleNorm.includes(p) || subtitleNorm.includes(p))
  ) {
    score -= 6;
  }

  return { score, relevant };
}

/**
 * Ranks and deduplicates Google Books results favoring exact Portuguese matches,
 * Brazilian ISBNs, and editions with complete metadata (cover, pages, publisher).
 */
export function rankAndDedupeGoogleBooks(
  items: readonly GoogleBookSuggestion[],
  query: string,
  limit: number,
  options: { mainTitle?: string; isIsbnQuery?: boolean } = {},
): GoogleBookSuggestion[] {
  if (items.length === 0 || limit <= 0) return [];

  const seenIds = new Set<string>();
  const unique: GoogleBookSuggestion[] = [];
  for (const item of items) {
    if (item.id) {
      if (seenIds.has(item.id)) continue;
      seenIds.add(item.id);
    }
    unique.push(item);
  }

  if (options.isIsbnQuery) {
    return unique.slice(0, limit);
  }

  const fullNorm = normalizeForRanking(query);
  const mainTitle = options.mainTitle ?? extractMainTitle(query);
  const mainNorm = normalizeForRanking(mainTitle);
  const queryTokens = significantTokens(fullNorm);
  const mainTokensRaw = significantTokens(mainNorm);
  const mainTokens = mainTokensRaw.length > 0 ? mainTokensRaw : queryTokens;
  const queryHasBundle = BUNDLE_OR_GUIDE_WORDS.some((w) => containsWord(fullNorm, w));
  const queryHasEdition = EDITION_SUFFIX_PHRASES.some((p) => fullNorm.includes(p));

  const scored = unique.map((item, origIdx) => {
    const { score, relevant } = scoreBookSuggestion(
      item,
      fullNorm,
      mainNorm,
      queryTokens,
      mainTokens,
      queryHasBundle,
      queryHasEdition,
    );
    return { item, score, origIdx, relevant };
  });

  const hasRelevant = scored.some((entry) => entry.relevant);

  scored.sort((a, b) => {
    if (hasRelevant && a.relevant !== b.relevant) {
      return a.relevant ? -1 : 1;
    }
    if (a.score !== b.score) {
      return b.score - a.score;
    }
    return a.origIdx - b.origIdx;
  });

  const result: GoogleBookSuggestion[] = [];
  const seenIsbns = new Set<string>();
  for (const entry of scored) {
    if (hasRelevant && !entry.relevant) continue;
    if (entry.item.isbn) {
      if (seenIsbns.has(entry.item.isbn)) continue;
      seenIsbns.add(entry.item.isbn);
    }
    result.push(entry.item);
    if (result.length >= limit) break;
  }

  return result;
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
      info?.imageLinks?.large ??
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

async function fetchGoogleBooksRaw(
  query: string,
  maxResults: number,
  langRestrict: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
  nowFn: () => number,
): Promise<GoogleBookSuggestion[]> {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(maxResults),
    printType: 'books',
    orderBy: 'relevance',
  });
  if (langRestrict) {
    params.set('langRestrict', langRestrict);
  }

  const response = await fetchImpl(
    `https://www.googleapis.com/books/v1/volumes?${params.toString()}`,
    signal ? { signal } : undefined,
  );
  if (response.status === 429) {
    googleBooksCooldownUntil = nowFn() + GOOGLE_BOOKS_COOLDOWN_MS;
    throw new Error('Limite de consultas atingido no Google Books. Tente novamente em instantes.');
  }
  if (!response.ok) {
    throw new Error(`Erro ao consultar Google Books (${response.status})`);
  }
  const json: unknown = await response.json();
  return parseGoogleBooksResponse(json);
}

/**
 * Queries Google Books API directly with Portuguese-first ranking, subtitle retry,
 * and unrestricted fallback when Portuguese search returns zero results.
 */
export async function searchPublicBooksFallback(
  query: string,
  options: SearchPublicBooksOptions = {},
): Promise<GoogleBookSuggestion[]> {
  const trimmed = query.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 8));
  const fetchImpl = options.fetchFn ?? fetch;
  const nowFn = options.now ?? Date.now;
  const preferredIsbn = extractQueryIsbn(trimmed);

  if (nowFn() < googleBooksCooldownUntil) {
    throw new Error('Limite de consultas atingido no Google Books. Tente novamente em instantes.');
  }

  try {
    if (preferredIsbn) {
      const items = await fetchGoogleBooksRaw(
        `isbn:${preferredIsbn}`,
        limit,
        '',
        fetchImpl,
        options.signal,
        nowFn,
      );
      const matching = items.filter((item) => normalizeBookIsbn(item.isbn) === preferredIsbn);
      return rankAndDedupeGoogleBooks(matching, `isbn:${preferredIsbn}`, limit, {
        isIsbnQuery: true,
      });
    }

    const fetchLimit = Math.min(GOOGLE_BOOKS_MAX_FETCH_RESULTS, Math.max(limit * 3, 20));
    let candidates = await fetchGoogleBooksRaw(
      trimmed,
      fetchLimit,
      'pt',
      fetchImpl,
      options.signal,
      nowFn,
    );

    const mainTitle = extractMainTitle(trimmed);
    if (mainTitle && !hasStrongCompleteBookMatch(candidates, trimmed, mainTitle)) {
      try {
        const extra = await fetchGoogleBooksRaw(
          mainTitle,
          fetchLimit,
          'pt',
          fetchImpl,
          options.signal,
          nowFn,
        );
        candidates = [...candidates, ...extra];
      } catch (err) {
        if (isAbortError(err)) throw err;
      }
    }

    if (candidates.length === 0) {
      candidates = await fetchGoogleBooksRaw(
        trimmed,
        fetchLimit,
        '',
        fetchImpl,
        options.signal,
        nowFn,
      );
    }

    return rankAndDedupeGoogleBooks(candidates, trimmed, limit, { mainTitle });
  } catch (err) {
    if (isAbortError(err)) {
      throw err;
    }
    throw err instanceof Error ? err : new Error('Erro ao consultar Google Books.');
  }
}
