import type { BookselfClient } from '@bookself/api-client';
import {
  type CatalogMediaType,
  type MediaSearchSuggestion,
  mergeMediaSuggestions,
  parseCinemetaCatalogResponse,
  parseCinemetaMetaResponse,
  parseITunesMovieResponse,
  parseITunesMusicResponse,
  parseTVMazeSeriesResponse,
  parseTVMazeShowsListResponse,
} from '@bookself/shared';

export interface SearchExternalMediaOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
  signal?: AbortSignal;
}

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

async function fetchJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, signal ? { signal } : undefined);
  if (!response.ok) {
    throw new Error(`Erro ao consultar catálogo externo (${response.status})`);
  }
  return response.json();
}

async function fetchITunes(
  media: 'movie' | 'music',
  entity: 'movie' | 'album' | 'song',
  country: 'BR' | 'US',
  query: string,
  limit: number,
  parser: (payload: unknown) => MediaSearchSuggestion[],
  signal?: AbortSignal,
): Promise<MediaSearchSuggestion[]> {
  const params = new URLSearchParams({
    term: query,
    media,
    entity,
    country,
    limit: String(limit),
  });
  const json = await fetchJson(`https://itunes.apple.com/search?${params.toString()}`, signal);
  return parser(json);
}

async function searchITunesMusicByCountry(
  country: 'BR' | 'US',
  query: string,
  limit: number,
  signal?: AbortSignal,
): Promise<MediaSearchSuggestion[]> {
  const albumLimit = Math.max(1, Math.ceil(limit / 2));
  const songLimit = limit - albumLimit;

  if (songLimit < 1) {
    const albums = await fetchITunes(
      'music',
      'album',
      country,
      query,
      1,
      parseITunesMusicResponse,
      signal,
    );
    if (albums.length > 0) return albums;
    return fetchITunes('music', 'song', country, query, 1, parseITunesMusicResponse, signal);
  }

  const [albumsRes, songsRes] = await Promise.allSettled([
    fetchITunes('music', 'album', country, query, albumLimit, parseITunesMusicResponse, signal),
    fetchITunes('music', 'song', country, query, songLimit, parseITunesMusicResponse, signal),
  ]);

  if (albumsRes.status === 'rejected' && isAbortError(albumsRes.reason)) {
    throw albumsRes.reason;
  }
  if (songsRes.status === 'rejected' && isAbortError(songsRes.reason)) {
    throw songsRes.reason;
  }
  if (albumsRes.status === 'rejected' && songsRes.status === 'rejected') {
    throw albumsRes.reason;
  }

  const albums = albumsRes.status === 'fulfilled' ? albumsRes.value : [];
  const songs = songsRes.status === 'fulfilled' ? songsRes.value : [];
  return mergeMediaSuggestions([albums, songs], limit);
}

async function enrichCinemetaMovies(
  items: MediaSearchSuggestion[],
  parentSignal?: AbortSignal,
): Promise<MediaSearchSuggestion[]> {
  const enriched = await Promise.allSettled(
    items.map(async (item) => {
      const imdbId = item.id.replace(/^cinemeta-/, '');
      if (!imdbId.startsWith('tt')) return item;

      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      parentSignal?.addEventListener('abort', onParentAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), 3500);

      try {
        const response = await fetch(
          `https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`,
          { signal: controller.signal },
        );
        if (!response.ok) return item;
        const json: unknown = await response.json();
        const meta = parseCinemetaMetaResponse(json, 'movie');
        if (!meta) return item;

        return {
          ...item,
          creator: item.creator ?? meta.creator,
          releaseYear: item.releaseYear ?? meta.releaseYear,
          runtimeMinutes: item.runtimeMinutes ?? meta.runtimeMinutes,
          genres: item.genres.length > 0 ? item.genres : meta.genres,
          description: item.description ?? meta.description,
          externalRating: item.externalRating ?? meta.externalRating,
          coverUrl: meta.coverUrl ?? item.coverUrl,
        };
      } catch (err) {
        if (parentSignal?.aborted && isAbortError(err)) {
          throw err;
        }
        return item;
      } finally {
        clearTimeout(timer);
        parentSignal?.removeEventListener('abort', onParentAbort);
      }
    }),
  );

  for (const res of enriched) {
    if (res.status === 'rejected' && isAbortError(res.reason)) {
      throw res.reason;
    }
  }

  return enriched.map((res, idx) => (res.status === 'fulfilled' ? res.value : items[idx]!));
}

export async function discoverExternalMedia(
  type: CatalogMediaType,
  options: SearchExternalMediaOptions = {},
): Promise<MediaSearchSuggestion[]> {
  const limit = Math.min(20, Math.max(1, options.limit ?? 12));

  if (options.apiOnline && options.client) {
    try {
      const { data, error } = await options.client.GET('/v1/media/discover', {
        params: { query: { type, limit } },
        ...(options.signal ? { signal: options.signal } : {}),
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      // Fallback direto para APIs públicas compatíveis com CORS no navegador
    }
  }

  if (type === 'movie') {
    try {
      const json = await fetchJson(
        'https://v3-cinemeta.strem.io/catalog/movie/top.json',
        options.signal,
      );
      const items = parseCinemetaCatalogResponse(json, 'movie').slice(0, limit);
      if (items.length > 0) return items;
    } catch (err) {
      if (isAbortError(err)) throw err;
    }

    const brItems = await fetchITunes(
      'movie',
      'movie',
      'BR',
      'a',
      limit,
      parseITunesMovieResponse,
      options.signal,
    );
    if (brItems.length > 0) return brItems;
    return fetchITunes(
      'movie',
      'movie',
      'US',
      'the',
      limit,
      parseITunesMovieResponse,
      options.signal,
    );
  }

  if (type === 'music') {
    const brItems = await searchITunesMusicByCountry('BR', 'a', limit, options.signal);
    if (brItems.length > 0) return brItems;
    return searchITunesMusicByCountry('US', 'love', limit, options.signal);
  }

  const json = await fetchJson('https://api.tvmaze.com/shows?page=0', options.signal);
  return parseTVMazeShowsListResponse(json, limit);
}

export async function searchExternalMedia(
  type: CatalogMediaType,
  query: string,
  options: SearchExternalMediaOptions = {},
): Promise<MediaSearchSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 8));

  if (options.apiOnline && options.client) {
    try {
      const { data, error } = await options.client.GET('/v1/media/search', {
        params: { query: { type, q: trimmed, limit } },
        ...(options.signal ? { signal: options.signal } : {}),
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      // Fallback direto para APIs públicas compatíveis com CORS no navegador
    }
  }

  if (type === 'movie') {
    try {
      const json = await fetchJson(
        `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(trimmed)}.json`,
        options.signal,
      );
      const items = parseCinemetaCatalogResponse(json, 'movie').slice(0, limit);
      if (items.length > 0) {
        return enrichCinemetaMovies(items, options.signal);
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
    }

    const brItems = await fetchITunes(
      'movie',
      'movie',
      'BR',
      trimmed,
      limit,
      parseITunesMovieResponse,
      options.signal,
    );
    if (brItems.length > 0) return brItems;
    return fetchITunes(
      'movie',
      'movie',
      'US',
      trimmed,
      limit,
      parseITunesMovieResponse,
      options.signal,
    );
  }

  if (type === 'music') {
    const brItems = await searchITunesMusicByCountry('BR', trimmed, limit, options.signal);
    if (brItems.length > 0) return brItems;
    return searchITunesMusicByCountry('US', trimmed, limit, options.signal);
  }

  const params = new URLSearchParams({ q: trimmed });
  const json = await fetchJson(
    `https://api.tvmaze.com/search/shows?${params.toString()}`,
    options.signal,
  );
  return parseTVMazeSeriesResponse(json).slice(0, limit);
}
