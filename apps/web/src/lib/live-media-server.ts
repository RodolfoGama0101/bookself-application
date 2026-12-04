import {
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
  parseTMDBMoviesResponse,
  parseTMDBSeriesResponse,
  parseTVMazeSeriesResponse,
  parseTVMazeShowsListResponse,
} from '@bookself/shared';

const REQUEST_HEADERS = {
  'User-Agent': 'BookselfWeb/1.0',
  Accept: 'application/json',
};

async function fetchTMDB(
  path: string,
  params: Record<string, string>,
  parser: (payload: unknown) => MediaSearchSuggestion[],
): Promise<MediaSearchSuggestion[]> {
  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (!apiKey) return [];

  const searchParams = new URLSearchParams(params);
  const useBearer = apiKey.includes('.') || apiKey.length > 40;
  if (!useBearer) {
    searchParams.set('api_key', apiKey);
  }

  const response = await fetch(`https://api.themoviedb.org/3${path}?${searchParams.toString()}`, {
    headers: {
      ...REQUEST_HEADERS,
      ...(useBearer ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    next: { revalidate: 300 },
  });
  if (!response.ok) {
    throw new Error(`TMDB returned status ${response.status}`);
  }
  const json: unknown = await response.json();
  return parser(json);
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

  const response = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
    headers: REQUEST_HEADERS,
    next: { revalidate: 300 },
  });
  if (!response.ok) {
    throw new Error(`iTunes Search returned status ${response.status}`);
  }

  const json: unknown = await response.json();
  return parser(json);
}

async function searchITunesMusicByCountry(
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

async function enrichCinemetaMovies(
  items: MediaSearchSuggestion[],
): Promise<MediaSearchSuggestion[]> {
  const enriched = await Promise.allSettled(
    items.map(async (item) => {
      const imdbId = item.id.replace(/^cinemeta-/, '');
      if (!imdbId.startsWith('tt')) return item;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      try {
        const response = await fetch(
          `https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`,
          { headers: REQUEST_HEADERS, signal: controller.signal, next: { revalidate: 600 } },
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
      } catch {
        return item;
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  return enriched.map((res, idx) => (res.status === 'fulfilled' ? res.value : items[idx]!));
}

export async function discoverLiveMovies(limit: number): Promise<MediaSearchSuggestion[]> {
  if (process.env.TMDB_API_KEY?.trim()) {
    try {
      const tmdbItems = await fetchTMDB(
        '/trending/movie/week',
        { language: 'pt-BR' },
        parseTMDBMoviesResponse,
      );
      if (tmdbItems.length > 0) return tmdbItems.slice(0, limit);
    } catch {
      // Fallback para Cinemeta / IMDb
    }
  }

  try {
    const response = await fetch('https://v3-cinemeta.strem.io/catalog/movie/top.json', {
      headers: REQUEST_HEADERS,
      next: { revalidate: 600 },
    });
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

export async function searchLiveMovies(
  query: string,
  limit: number,
): Promise<MediaSearchSuggestion[]> {
  if (process.env.TMDB_API_KEY?.trim()) {
    try {
      const tmdbItems = await fetchTMDB(
        '/search/movie',
        { language: 'pt-BR', include_adult: 'false', query },
        parseTMDBMoviesResponse,
      );
      if (tmdbItems.length > 0) return tmdbItems.slice(0, limit);
    } catch {
      // Fallback para Cinemeta / IMDb
    }
  }

  try {
    const response = await fetch(
      `https://v3-cinemeta.strem.io/catalog/movie/top/search=${encodeURIComponent(query)}.json`,
      { headers: REQUEST_HEADERS, next: { revalidate: 300 } },
    );
    if (response.ok) {
      const json: unknown = await response.json();
      const items = parseCinemetaCatalogResponse(json, 'movie').slice(0, limit);
      if (items.length > 0) {
        return enrichCinemetaMovies(items);
      }
    }
  } catch {
    // Fallback para IMDb Suggestions
  }

  try {
    const response = await fetch(
      `https://v3.sg.media-imdb.com/suggestion/x/${encodeURIComponent(query)}.json`,
      { headers: REQUEST_HEADERS, next: { revalidate: 300 } },
    );
    if (response.ok) {
      const json: unknown = await response.json();
      const items = parseIMDbSuggestionResponse(json).slice(0, limit);
      if (items.length > 0) return items;
    }
  } catch {
    // Fallback final iTunes
  }

  const brItems = await fetchITunes('movie', 'movie', 'BR', query, limit, parseITunesMovieResponse);
  if (brItems.length > 0) return brItems;
  return fetchITunes('movie', 'movie', 'US', query, limit, parseITunesMovieResponse);
}

export async function discoverLiveMusic(limit: number): Promise<MediaSearchSuggestion[]> {
  try {
    const response = await fetch(`https://api.deezer.com/chart?limit=${limit}`, {
      headers: REQUEST_HEADERS,
      next: { revalidate: 300 },
    });
    if (response.ok) {
      const json: unknown = await response.json();
      const chart = parseDeezerChartResponse(json, limit);
      if (chart.length > 0) return chart;
    }
  } catch {
    // Fallback para iTunes
  }

  const brItems = await searchITunesMusicByCountry('BR', 'a', limit);
  if (brItems.length > 0) return brItems;
  return searchITunesMusicByCountry('US', 'love', limit);
}

export async function searchLiveMusic(
  query: string,
  limit: number,
): Promise<MediaSearchSuggestion[]> {
  try {
    const albumLimit = Math.max(1, Math.ceil(limit / 2));
    const songLimit = Math.max(1, limit - albumLimit);
    const [albumsRes, tracksRes] = await Promise.allSettled([
      fetch(
        `https://api.deezer.com/search/album?${new URLSearchParams({ q: query, limit: String(albumLimit) }).toString()}`,
        { headers: REQUEST_HEADERS, next: { revalidate: 300 } },
      ).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`Deezer ${r.status}`)))),
      fetch(
        `https://api.deezer.com/search/track?${new URLSearchParams({ q: query, limit: String(songLimit) }).toString()}`,
        { headers: REQUEST_HEADERS, next: { revalidate: 300 } },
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

  const brItems = await searchITunesMusicByCountry('BR', query, limit);
  if (brItems.length > 0) return brItems;
  return searchITunesMusicByCountry('US', query, limit);
}

export async function discoverLiveSeries(limit: number): Promise<MediaSearchSuggestion[]> {
  if (process.env.TMDB_API_KEY?.trim()) {
    try {
      const tmdbItems = await fetchTMDB(
        '/trending/tv/week',
        { language: 'pt-BR' },
        parseTMDBSeriesResponse,
      );
      if (tmdbItems.length > 0) return tmdbItems.slice(0, limit);
    } catch {
      // Fallback para TVMaze
    }
  }

  const response = await fetch('https://api.tvmaze.com/shows?page=0', {
    headers: REQUEST_HEADERS,
    next: { revalidate: 600 },
  });
  if (!response.ok) {
    throw new Error(`TVMaze returned status ${response.status}`);
  }
  const json: unknown = await response.json();
  return parseTVMazeShowsListResponse(json, limit);
}

export async function searchLiveSeries(
  query: string,
  limit: number,
): Promise<MediaSearchSuggestion[]> {
  if (process.env.TMDB_API_KEY?.trim()) {
    try {
      const tmdbItems = await fetchTMDB(
        '/search/tv',
        { language: 'pt-BR', include_adult: 'false', query },
        parseTMDBSeriesResponse,
      );
      if (tmdbItems.length > 0) return tmdbItems.slice(0, limit);
    } catch {
      // Fallback para TVMaze
    }
  }

  const params = new URLSearchParams({ q: query });
  const response = await fetch(`https://api.tvmaze.com/search/shows?${params.toString()}`, {
    headers: REQUEST_HEADERS,
    next: { revalidate: 300 },
  });
  if (!response.ok) {
    throw new Error(`TVMaze returned status ${response.status}`);
  }
  const json: unknown = await response.json();
  return parseTVMazeSeriesResponse(json).slice(0, limit);
}
