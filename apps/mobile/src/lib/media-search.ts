import type { BookselfClient } from '@bookself/api-client';
import {
  type CatalogMediaType,
  type MediaSearchSuggestion,
  mergeMediaSuggestions,
  parseCinemetaCatalogResponse,
  parseCinemetaMetaResponse,
  parseDeezerAlbumsResponse,
  parseDeezerChartResponse,
  parseDeezerTracksResponse,
  parseIMDbSuggestionResponse,
  parseITunesMovieResponse,
  parseITunesMusicResponse,
  parseTVMazeSeriesResponse,
  parseTVMazeShowsListResponse,
} from '@bookself/shared';

export interface SearchMobileExternalMediaOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
}

async function fetchITunes(
  media: 'movie' | 'music',
  entity: 'movie' | 'album' | 'song',
  country: 'BR' | 'US',
  query: string,
  limit: number,
  parser: (payload: unknown) => MediaSearchSuggestion[],
): Promise<MediaSearchSuggestion[]> {
  const params = new URLSearchParams({
    term: query,
    media,
    entity,
    country,
    limit: String(limit),
  });
  const response = await fetch(`https://itunes.apple.com/search?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`Erro ao consultar iTunes (${response.status})`);
  }
  const json: unknown = await response.json();
  return parser(json);
}

async function searchMobileITunesMusicByCountry(
  country: 'BR' | 'US',
  query: string,
  limit: number,
): Promise<MediaSearchSuggestion[]> {
  const albumLimit = Math.max(1, Math.ceil(limit / 2));
  const songLimit = limit - albumLimit;

  if (songLimit < 1) {
    const albums = await fetchITunes('music', 'album', country, query, 1, parseITunesMusicResponse);
    if (albums.length > 0) return albums;
    return fetchITunes('music', 'song', country, query, 1, parseITunesMusicResponse);
  }

  const [albumsRes, songsRes] = await Promise.allSettled([
    fetchITunes('music', 'album', country, query, albumLimit, parseITunesMusicResponse),
    fetchITunes('music', 'song', country, query, songLimit, parseITunesMusicResponse),
  ]);

  if (albumsRes.status === 'rejected' && songsRes.status === 'rejected') {
    throw albumsRes.reason;
  }

  const albums = albumsRes.status === 'fulfilled' ? albumsRes.value : [];
  const songs = songsRes.status === 'fulfilled' ? songsRes.value : [];
  return mergeMediaSuggestions([albums, songs], limit);
}

export async function discoverMobileExternalMedia(
  type: CatalogMediaType,
  options: SearchMobileExternalMediaOptions = {},
): Promise<MediaSearchSuggestion[]> {
  const limit = Math.min(20, Math.max(1, options.limit ?? 12));

  if (options.apiOnline && options.client) {
    try {
      const { data, error } = await options.client.GET('/v1/media/discover', {
        params: { query: { type, limit } },
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch {
      // Fallback direto para APIs públicas em modo offline/local
    }
  }

  if (type === 'movie') {
    try {
      const response = await fetch('https://v3-cinemeta.strem.io/catalog/movie/top.json');
      if (response.ok) {
        const json: unknown = await response.json();
        const items = parseCinemetaCatalogResponse(json, 'movie').slice(0, limit);
        if (items.length > 0) return items;
      }
    } catch {
      // Fallback para iTunes
    }

    const brItems = await fetchITunes('movie', 'movie', 'BR', 'a', limit, parseITunesMovieResponse);
    if (brItems.length > 0) return brItems;
    return fetchITunes('movie', 'movie', 'US', 'the', limit, parseITunesMovieResponse);
  }

  if (type === 'music') {
    try {
      const response = await fetch(`https://api.deezer.com/chart?limit=${limit}`);
      if (response.ok) {
        const json: unknown = await response.json();
        const chart = parseDeezerChartResponse(json, limit);
        if (chart.length > 0) return chart;
      }
    } catch {
      // Fallback para iTunes
    }

    const brItems = await searchMobileITunesMusicByCountry('BR', 'a', limit);
    if (brItems.length > 0) return brItems;
    return searchMobileITunesMusicByCountry('US', 'love', limit);
  }

  const response = await fetch('https://api.tvmaze.com/shows?page=0');
  if (!response.ok) {
    throw new Error(`Erro ao consultar TVMaze (${response.status})`);
  }
  const json: unknown = await response.json();
  return parseTVMazeShowsListResponse(json, limit);
}

export async function searchMobileExternalMedia(
  type: CatalogMediaType,
  query: string,
  options: SearchMobileExternalMediaOptions = {},
): Promise<MediaSearchSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const limit = Math.min(20, Math.max(1, options.limit ?? 10));

  if (options.apiOnline && options.client) {
    try {
      const { data, error } = await options.client.GET('/v1/media/search', {
        params: { query: { type, q: trimmed, limit } },
      });
      if (!error && data?.items) {
        return data.items;
      }
    } catch {
      // Fallback direto para APIs públicas em modo offline/local
    }
  }

  if (type === 'movie') {
    try {
      const response = await fetch(
        `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(trimmed)}.json`,
      );
      if (response.ok) {
        const json: unknown = await response.json();
        const items = parseCinemetaCatalogResponse(json, 'movie').slice(0, limit);
        if (items.length > 0) {
          const enriched = await Promise.allSettled(
            items.map(async (item) => {
              const imdbId = item.id.replace(/^cinemeta-/, '');
              if (!imdbId.startsWith('tt')) return item;
              const metaRes = await fetch(
                `https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`,
              );
              if (!metaRes.ok) return item;
              const metaJson: unknown = await metaRes.json();
              const meta = parseCinemetaMetaResponse(metaJson, 'movie');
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
            }),
          );
          return enriched.map((res, idx) => (res.status === 'fulfilled' ? res.value : items[idx]!));
        }
      }
    } catch {
      // Fallback para IMDb
    }

    try {
      const imdbRes = await fetch(
        `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(trimmed)}.json`,
      );
      if (imdbRes.ok) {
        const json: unknown = await imdbRes.json();
        const items = parseIMDbSuggestionResponse(json).slice(0, limit);
        if (items.length > 0) return items;
      }
    } catch {
      // Fallback para iTunes
    }

    const brItems = await fetchITunes(
      'movie',
      'movie',
      'BR',
      trimmed,
      limit,
      parseITunesMovieResponse,
    );
    if (brItems.length > 0) return brItems;
    return fetchITunes('movie', 'movie', 'US', trimmed, limit, parseITunesMovieResponse);
  }

  if (type === 'music') {
    try {
      const albumLimit = Math.max(1, Math.ceil(limit / 2));
      const songLimit = Math.max(1, limit - albumLimit);
      const [albumsRes, tracksRes] = await Promise.allSettled([
        fetch(
          `https://api.deezer.com/search/album?${new URLSearchParams({ q: trimmed, limit: String(albumLimit) }).toString()}`,
        ).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Deezer ${r.status}`)))),
        fetch(
          `https://api.deezer.com/search/track?${new URLSearchParams({ q: trimmed, limit: String(songLimit) }).toString()}`,
        ).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Deezer ${r.status}`)))),
      ]);

      const albums =
        albumsRes.status === 'fulfilled' ? parseDeezerAlbumsResponse(albumsRes.value) : [];
      const tracks =
        tracksRes.status === 'fulfilled' ? parseDeezerTracksResponse(tracksRes.value) : [];
      const merged = mergeMediaSuggestions([albums, tracks], limit);
      if (merged.length > 0) return merged;
    } catch {
      // Fallback para iTunes
    }

    const brItems = await searchMobileITunesMusicByCountry('BR', trimmed, limit);
    if (brItems.length > 0) return brItems;
    return searchMobileITunesMusicByCountry('US', trimmed, limit);
  }

  const params = new URLSearchParams({ q: trimmed });
  const response = await fetch(`https://api.tvmaze.com/search/shows?${params.toString()}`);
  if (!response.ok) {
    throw new Error(`Erro ao consultar TVMaze (${response.status})`);
  }
  const json: unknown = await response.json();
  return parseTVMazeSeriesResponse(json).slice(0, limit);
}
