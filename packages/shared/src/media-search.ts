import { z } from 'zod';
import { catalogMediaTypeSchema } from './schemas.ts';

export const mediaSearchSourceSchema = z.enum(['tmdb', 'cinemeta', 'imdb', 'itunes', 'tvmaze']);
export const mediaSuggestionKindSchema = z.enum(['movie', 'series']);

export const mediaSearchSuggestionSchema = z.object({
  id: z.string(),
  type: catalogMediaTypeSchema,
  kind: mediaSuggestionKindSchema,
  source: mediaSearchSourceSchema,
  title: z.string(),
  originalTitle: z.string().nullable().optional(),
  creator: z.string().nullable(),
  releaseYear: z.number().int().nullable(),
  runtimeMinutes: z.number().int().positive().nullable(),
  totalEpisodes: z.number().int().positive().nullable(),
  genres: z.array(z.string()),
  description: z.string().nullable(),
  coverUrl: z.string().url().nullable(),
  externalRating: z.number().min(0).max(10).nullable(),
});

export type MediaSearchSource = z.infer<typeof mediaSearchSourceSchema>;
export type MediaSuggestionKind = z.infer<typeof mediaSuggestionKindSchema>;
export type MediaSearchSuggestion = z.infer<typeof mediaSearchSuggestionSchema>;

export const MEDIA_SEARCH_SOURCE_LABELS: Record<MediaSearchSource, string> = {
  tmdb: 'TMDB',
  cinemeta: 'Cinemeta',
  imdb: 'IMDb',
  itunes: 'Apple / iTunes',
  tvmaze: 'TVMaze',
};

export const TMDB_GENRE_NAMES_PT: Readonly<Record<number, string>> = {
  28: 'Ação',
  12: 'Aventura',
  16: 'Animação',
  35: 'Comédia',
  80: 'Crime',
  99: 'Documentário',
  18: 'Drama',
  10751: 'Família',
  14: 'Fantasia',
  36: 'História',
  27: 'Terror',
  10402: 'Música',
  9648: 'Mistério',
  10749: 'Romance',
  878: 'Ficção científica',
  53: 'Suspense',
  10752: 'Guerra',
  37: 'Faroeste',
  10759: 'Ação e Aventura',
  10762: 'Infantil',
  10764: 'Reality',
  10765: 'Sci-Fi e Fantasia',
  10768: 'Guerra e Política',
};

const itunesResultSchema = z.object({
  wrapperType: z.string().optional(),
  kind: z.string().optional(),
  collectionType: z.string().optional(),
  trackId: z.number().int().optional(),
  collectionId: z.number().int().optional(),
  trackName: z.string().optional(),
  collectionName: z.string().optional(),
  artistName: z.string().optional(),
  releaseDate: z.string().optional(),
  trackTimeMillis: z.number().optional(),
  trackCount: z.number().int().optional(),
  primaryGenreName: z.string().optional(),
  longDescription: z.string().optional(),
  shortDescription: z.string().optional(),
  artworkUrl100: z.string().optional(),
  artworkUrl60: z.string().optional(),
});

const itunesResponseSchema = z.object({
  results: z.array(itunesResultSchema).optional(),
});

const tvmazeShowSchema = z.object({
  id: z.number().int(),
  name: z.string().optional(),
  premiered: z.string().nullable().optional(),
  averageRuntime: z.number().int().positive().nullable().optional(),
  runtime: z.number().int().positive().nullable().optional(),
  genres: z.array(z.string()).optional(),
  summary: z.string().nullable().optional(),
  weight: z.number().optional(),
  rating: z
    .object({
      average: z.number().min(0).max(10).nullable().optional(),
    })
    .nullable()
    .optional(),
  image: z
    .object({
      medium: z.string().nullable().optional(),
      original: z.string().nullable().optional(),
    })
    .nullable()
    .optional(),
  network: z
    .object({
      name: z.string().optional(),
    })
    .nullable()
    .optional(),
  webChannel: z
    .object({
      name: z.string().optional(),
    })
    .nullable()
    .optional(),
});

const tvmazeSearchResponseSchema = z.array(
  z.object({
    show: tvmazeShowSchema.optional(),
  }),
);

const tvmazeShowsListSchema = z.array(tvmazeShowSchema);

const tmdbMediaItemSchema = z.object({
  id: z.number().int(),
  title: z.string().optional(),
  original_title: z.string().optional(),
  name: z.string().optional(),
  original_name: z.string().optional(),
  release_date: z.string().nullable().optional(),
  first_air_date: z.string().nullable().optional(),
  overview: z.string().nullable().optional(),
  poster_path: z.string().nullable().optional(),
  genre_ids: z.array(z.number().int()).optional(),
  vote_average: z.number().min(0).max(10).optional(),
});

const tmdbListResponseSchema = z.object({
  results: z.array(tmdbMediaItemSchema).optional(),
});

const cinemetaItemSchema = z.object({
  id: z.string().optional(),
  imdb_id: z.string().optional(),
  name: z.string().optional(),
  director: z.union([z.array(z.string()), z.string()]).optional(),
  year: z.union([z.string(), z.number()]).optional(),
  releaseInfo: z.string().optional(),
  runtime: z.union([z.string(), z.number()]).optional(),
  genres: z.array(z.string()).optional(),
  genre: z.array(z.string()).optional(),
  description: z.string().nullable().optional(),
  imdbRating: z.union([z.string(), z.number()]).optional(),
  poster: z.string().nullable().optional(),
});

const cinemetaCatalogResponseSchema = z.object({
  metas: z.array(cinemetaItemSchema).optional(),
});

const cinemetaMetaResponseSchema = z.object({
  meta: cinemetaItemSchema.optional(),
});

const imdbSuggestionItemSchema = z.object({
  id: z.string().optional(),
  l: z.string().optional(),
  q: z.string().optional(),
  qid: z.string().optional(),
  s: z.string().optional(),
  y: z.number().int().optional(),
  i: z
    .object({
      imageUrl: z.string().optional(),
    })
    .optional(),
});

const imdbSuggestionResponseSchema = z.object({
  d: z.array(imdbSuggestionItemSchema).optional(),
});

function extractReleaseYear(rawDate?: string | null): number | null {
  if (!rawDate) return null;
  const match = /^(\d{4})/.exec(rawDate.trim());
  if (!match?.[1]) return null;
  const year = Number(match[1]);
  return Number.isInteger(year) ? year : null;
}

function roundRating(raw?: number | null): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  const rounded = Math.round(raw * 10) / 10;
  return Math.min(10, Math.max(0, rounded));
}

function cleanMediaDescription(raw?: string | null): string | null {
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

function normalizeGenres(genres?: readonly string[]): string[] {
  if (!genres || genres.length === 0) return [];
  const unique = new Set<string>();
  for (const genre of genres) {
    const trimmed = genre.trim();
    if (trimmed) {
      unique.add(trimmed);
    }
    if (unique.size >= 4) break;
  }
  return Array.from(unique);
}

function mapTMDBGenreIds(ids?: readonly number[]): string[] {
  if (!ids || ids.length === 0) return [];
  const names: string[] = [];
  for (const id of ids) {
    const label = TMDB_GENRE_NAMES_PT[id];
    if (label) names.push(label);
    if (names.length >= 4) break;
  }
  return normalizeGenres(names);
}

function buildTMDBPosterUrl(posterPath?: string | null): string | null {
  const trimmed = posterPath?.trim();
  if (!trimmed) return null;
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `https://image.tmdb.org/t/p/w500${normalizedPath}`;
}

export function normalizeExternalCoverUrl(rawUrl?: string | null): string | null {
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
    return url.toString();
  } catch {
    return null;
  }
}

export function normalizeITunesArtworkUrl(rawUrl?: string | null): string | null {
  const normalized = normalizeExternalCoverUrl(rawUrl);
  if (!normalized) return null;

  return normalized.replace(/\/\d+x\d+bb\./i, '/600x600bb.');
}

export function normalizeCinemetaPosterUrl(rawUrl?: string | null): string | null {
  const normalized = normalizeExternalCoverUrl(rawUrl);
  if (!normalized) return null;

  return normalized.replace('/poster/small/', '/poster/medium/');
}

export function parseRuntimeMinutes(raw?: string | number | null): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : null;
  }
  if (typeof raw !== 'string') return null;

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;

  const hmMatch = /(\d+)\s*h(?:\s*(\d+)\s*m)?/.exec(trimmed);
  if (hmMatch?.[1]) {
    const hours = Number(hmMatch[1]);
    const mins = hmMatch[2] ? Number(hmMatch[2]) : 0;
    const total = hours * 60 + mins;
    return total > 0 ? total : null;
  }

  const minMatch = /(\d+)/.exec(trimmed);
  if (!minMatch?.[1]) return null;
  const val = Number(minMatch[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function mapCinemetaItem(
  item: z.infer<typeof cinemetaItemSchema>,
  mediaType: 'movie' | 'series' = 'movie',
): MediaSearchSuggestion | null {
  const title = item.name?.trim();
  if (!title) return null;

  const rawId = item.imdb_id?.trim() || item.id?.trim();
  if (!rawId) return null;

  let creator: string | null = null;
  if (Array.isArray(item.director)) {
    const cleanDirectors = item.director.map((d) => d.trim()).filter(Boolean);
    creator = cleanDirectors.length > 0 ? cleanDirectors.join(', ') : null;
  } else if (typeof item.director === 'string') {
    creator = item.director.trim() || null;
  }

  const yearInput =
    typeof item.year === 'number' ? String(item.year) : (item.year ?? item.releaseInfo);
  const rawGenres = item.genres && item.genres.length > 0 ? item.genres : item.genre;
  const parsedRating =
    typeof item.imdbRating === 'number'
      ? item.imdbRating
      : typeof item.imdbRating === 'string'
        ? Number(item.imdbRating)
        : undefined;

  return {
    id: `cinemeta-${rawId}`,
    type: mediaType,
    kind: mediaType,
    source: 'cinemeta',
    title,
    creator,
    releaseYear: extractReleaseYear(yearInput),
    runtimeMinutes: parseRuntimeMinutes(item.runtime),
    totalEpisodes: null,
    genres: normalizeGenres(rawGenres),
    description: cleanMediaDescription(item.description),
    coverUrl: normalizeCinemetaPosterUrl(item.poster),
    externalRating: roundRating(parsedRating),
  };
}

export function parseCinemetaCatalogResponse(
  payload: unknown,
  mediaType: 'movie' | 'series' = 'movie',
): MediaSearchSuggestion[] {
  const parsed = cinemetaCatalogResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.metas) return [];

  const suggestions: MediaSearchSuggestion[] = [];
  for (const item of parsed.data.metas) {
    const mapped = mapCinemetaItem(item, mediaType);
    if (mapped) suggestions.push(mapped);
  }
  return suggestions;
}

export function parseCinemetaMetaResponse(
  payload: unknown,
  mediaType: 'movie' | 'series' = 'movie',
): MediaSearchSuggestion | null {
  const parsed = cinemetaMetaResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.meta) return null;
  return mapCinemetaItem(parsed.data.meta, mediaType);
}

export function parseIMDbSuggestionResponse(payload: unknown): MediaSearchSuggestion[] {
  const parsed = imdbSuggestionResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.d) return [];

  const suggestions: MediaSearchSuggestion[] = [];
  for (const item of parsed.data.d) {
    const id = item.id?.trim();
    const title = item.l?.trim();
    if (!id || !title) continue;
    if (item.qid !== 'movie' && item.q !== 'feature') continue;

    suggestions.push({
      id: `imdb-${id}`,
      type: 'movie',
      kind: 'movie',
      source: 'imdb',
      title,
      creator: item.s?.trim() || null,
      releaseYear: typeof item.y === 'number' ? item.y : null,
      runtimeMinutes: null,
      totalEpisodes: null,
      genres: [],
      description: null,
      coverUrl: normalizeExternalCoverUrl(item.i?.imageUrl),
      externalRating: null,
    });
  }
  return suggestions;
}

function mapTVMazeShow(show: z.infer<typeof tvmazeShowSchema>): MediaSearchSuggestion | null {
  const title = show.name?.trim();
  if (!title) return null;

  const creator = show.network?.name?.trim() || show.webChannel?.name?.trim() || null;
  const runtimeMinutes = show.averageRuntime ?? show.runtime ?? null;

  return {
    id: `tvmaze-show-${show.id}`,
    type: 'series',
    kind: 'series',
    source: 'tvmaze',
    title,
    creator,
    releaseYear: extractReleaseYear(show.premiered),
    runtimeMinutes,
    totalEpisodes: null,
    genres: normalizeGenres(show.genres),
    description: cleanMediaDescription(show.summary),
    coverUrl: normalizeExternalCoverUrl(show.image?.original ?? show.image?.medium),
    externalRating: roundRating(show.rating?.average),
  };
}

export function parseITunesMovieResponse(payload: unknown): MediaSearchSuggestion[] {
  const parsed = itunesResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.results) {
    return [];
  }

  const suggestions: MediaSearchSuggestion[] = [];
  for (let idx = 0; idx < parsed.data.results.length; idx += 1) {
    const item = parsed.data.results[idx];
    if (!item) continue;

    const title = item.trackName?.trim();
    if (!title) continue;

    const runtimeMinutes =
      typeof item.trackTimeMillis === 'number' && item.trackTimeMillis > 0
        ? Math.max(1, Math.round(item.trackTimeMillis / 60000))
        : null;

    const rawDescription = item.longDescription?.trim() || item.shortDescription?.trim() || null;
    const genreList = item.primaryGenreName ? [item.primaryGenreName] : [];

    suggestions.push({
      id: `itunes-movie-${item.trackId ?? idx}`,
      type: 'movie',
      kind: 'movie',
      source: 'itunes',
      title,
      creator: item.artistName?.trim() || null,
      releaseYear: extractReleaseYear(item.releaseDate),
      runtimeMinutes,
      totalEpisodes: null,
      genres: normalizeGenres(genreList),
      description: cleanMediaDescription(rawDescription),
      coverUrl: normalizeITunesArtworkUrl(item.artworkUrl100 ?? item.artworkUrl60),
      externalRating: null,
    });
  }

  return suggestions;
}

export function parseTVMazeSeriesResponse(payload: unknown): MediaSearchSuggestion[] {
  const parsed = tvmazeSearchResponseSchema.safeParse(payload);
  if (!parsed.success) {
    return [];
  }

  const suggestions: MediaSearchSuggestion[] = [];
  for (const entry of parsed.data) {
    if (!entry.show) continue;
    const mapped = mapTVMazeShow(entry.show);
    if (mapped) {
      suggestions.push(mapped);
    }
  }

  return suggestions;
}

export function parseTVMazeShowsListResponse(
  payload: unknown,
  limit = 12,
): MediaSearchSuggestion[] {
  const parsed = tvmazeShowsListSchema.safeParse(payload);
  if (!parsed.success || limit <= 0) {
    return [];
  }

  const sorted = [...parsed.data].sort((a, b) => {
    const weightDiff = (b.weight ?? 0) - (a.weight ?? 0);
    if (weightDiff !== 0) return weightDiff;
    return (b.rating?.average ?? 0) - (a.rating?.average ?? 0);
  });

  const suggestions: MediaSearchSuggestion[] = [];
  for (const show of sorted) {
    const mapped = mapTVMazeShow(show);
    if (mapped) {
      suggestions.push(mapped);
    }
    if (suggestions.length >= limit) break;
  }

  return suggestions;
}

export function parseTMDBMoviesResponse(payload: unknown): MediaSearchSuggestion[] {
  const parsed = tmdbListResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.results) {
    return [];
  }

  const suggestions: MediaSearchSuggestion[] = [];
  for (const item of parsed.data.results) {
    const originalTitle = item.original_title?.trim();
    const title = item.title?.trim() || originalTitle;
    if (!title) continue;

    suggestions.push({
      id: `tmdb-movie-${item.id}`,
      type: 'movie',
      kind: 'movie',
      source: 'tmdb',
      title,
      originalTitle:
        originalTitle && originalTitle.toLowerCase() !== title.toLowerCase() ? originalTitle : null,
      creator: null,
      releaseYear: extractReleaseYear(item.release_date),
      runtimeMinutes: null,
      totalEpisodes: null,
      genres: mapTMDBGenreIds(item.genre_ids),
      description: cleanMediaDescription(item.overview),
      coverUrl: buildTMDBPosterUrl(item.poster_path),
      externalRating: roundRating(item.vote_average),
    });
  }

  return suggestions;
}

export function parseTMDBSeriesResponse(payload: unknown): MediaSearchSuggestion[] {
  const parsed = tmdbListResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.results) {
    return [];
  }

  const suggestions: MediaSearchSuggestion[] = [];
  for (const item of parsed.data.results) {
    const originalName = item.original_name?.trim();
    const title = item.name?.trim() || originalName;
    if (!title) continue;

    suggestions.push({
      id: `tmdb-tv-${item.id}`,
      type: 'series',
      kind: 'series',
      source: 'tmdb',
      title,
      originalTitle:
        originalName && originalName.toLowerCase() !== title.toLowerCase() ? originalName : null,
      creator: null,
      releaseYear: extractReleaseYear(item.first_air_date),
      runtimeMinutes: null,
      totalEpisodes: null,
      genres: mapTMDBGenreIds(item.genre_ids),
      description: cleanMediaDescription(item.overview),
      coverUrl: buildTMDBPosterUrl(item.poster_path),
      externalRating: roundRating(item.vote_average),
    });
  }

  return suggestions;
}

export function mergeMediaSuggestions(
  lists: ReadonlyArray<readonly MediaSearchSuggestion[]>,
  limit: number,
): MediaSearchSuggestion[] {
  if (limit <= 0) return [];
  const merged: MediaSearchSuggestion[] = [];
  const seen = new Set<string>();
  const maxLen = lists.reduce((max, list) => Math.max(max, list.length), 0);

  for (let i = 0; i < maxLen && merged.length < limit; i += 1) {
    for (const list of lists) {
      const item = list[i];
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
      if (merged.length >= limit) break;
    }
  }

  return merged;
}
