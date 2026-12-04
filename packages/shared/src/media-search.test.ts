import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mergeMediaSuggestions,
  normalizeCinemetaPosterUrl,
  normalizeITunesArtworkUrl,
  parseCinemetaCatalogResponse,
  parseCinemetaMetaResponse,
  parseDeezerAlbumsResponse,
  parseDeezerChartResponse,
  parseDeezerTracksResponse,
  parseIMDbSuggestionResponse,
  parseITunesMovieResponse,
  parseITunesMusicResponse,
  parseRuntimeMinutes,
  parseTMDBMoviesResponse,
  parseTMDBSeriesResponse,
  parseTVMazeSeriesResponse,
  parseTVMazeShowsListResponse,
} from './media-search.ts';

describe('normalizeITunesArtworkUrl', () => {
  it('upgrades http to https and scales bb artwork to 600x600', () => {
    const normalized = normalizeITunesArtworkUrl(
      'http://is1-ssl.mzstatic.com/image/thumb/Video/v4/100x100bb.jpg',
    );
    assert.equal(normalized, 'https://is1-ssl.mzstatic.com/image/thumb/Video/v4/600x600bb.jpg');
  });

  it('returns null for invalid or non-http URLs', () => {
    assert.equal(normalizeITunesArtworkUrl(''), null);
    assert.equal(normalizeITunesArtworkUrl(null), null);
    assert.equal(normalizeITunesArtworkUrl('ftp://example.com/100x100bb.jpg'), null);
    assert.equal(normalizeITunesArtworkUrl('not-a-url'), null);
  });
});

describe('parseITunesMovieResponse', () => {
  it('normalizes iTunes movie results with runtime, year, genres and 600px poster', () => {
    const items = parseITunesMovieResponse({
      results: [
        {
          wrapperType: 'track',
          kind: 'feature-movie',
          trackId: 123456,
          trackName: 'O Príncipe do Egito',
          artistName: 'Brenda Chapman & Steve Hickner',
          releaseDate: '1998-12-18T08:00:00Z',
          trackTimeMillis: 5940000,
          primaryGenreName: 'Animação',
          longDescription: '<p>História épica de <b>Moisés</b>.</p>',
          artworkUrl100: 'http://is1-ssl.mzstatic.com/image/thumb/poster/100x100bb.jpg',
        },
        {
          trackId: 999,
        },
      ],
    });

    assert.equal(items.length, 1);
    const movie = items[0];
    assert.ok(movie);
    assert.equal(movie.id, 'itunes-movie-123456');
    assert.equal(movie.type, 'movie');
    assert.equal(movie.kind, 'movie');
    assert.equal(movie.source, 'itunes');
    assert.equal(movie.title, 'O Príncipe do Egito');
    assert.equal(movie.creator, 'Brenda Chapman & Steve Hickner');
    assert.equal(movie.releaseYear, 1998);
    assert.equal(movie.runtimeMinutes, 99);
    assert.deepEqual(movie.genres, ['Animação']);
    assert.equal(movie.description, 'História épica de Moisés.');
    assert.equal(movie.coverUrl, 'https://is1-ssl.mzstatic.com/image/thumb/poster/600x600bb.jpg');
  });
});

describe('parseITunesMusicResponse', () => {
  it('parses both albums and songs cleanly', () => {
    const albums = parseITunesMusicResponse({
      results: [
        {
          wrapperType: 'collection',
          collectionType: 'Album',
          collectionId: 4455,
          collectionName: 'Messiah (HWV 56)',
          artistName: 'Sir Colin Davis & London Symphony Orchestra',
          releaseDate: '2006-11-01T08:00:00Z',
          trackCount: 53,
          primaryGenreName: 'Classical',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/album/100x100bb.jpg',
        },
      ],
    });

    assert.equal(albums.length, 1);
    assert.equal(albums[0]?.id, 'itunes-album-4455');
    assert.equal(albums[0]?.kind, 'album');
    assert.equal(albums[0]?.album, 'Messiah (HWV 56)');
    assert.equal(albums[0]?.totalTracks, 53);
    assert.equal(albums[0]?.releaseYear, 2006);

    const songs = parseITunesMusicResponse({
      results: [
        {
          wrapperType: 'track',
          kind: 'song',
          trackId: 7788,
          trackName: 'Hallelujah',
          collectionName: 'Messiah Highlights',
          artistName: 'Georg Friedrich Händel',
          releaseDate: '2001-01-01T00:00:00Z',
          trackCount: 14,
          primaryGenreName: 'Classical',
          artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/song/100x100bb.jpg',
        },
      ],
    });

    assert.equal(songs.length, 1);
    assert.equal(songs[0]?.id, 'itunes-song-7788');
    assert.equal(songs[0]?.kind, 'song');
    assert.equal(songs[0]?.title, 'Hallelujah');
    assert.equal(songs[0]?.album, 'Messiah Highlights');
    assert.equal(songs[0]?.totalTracks, 14);
  });
});

describe('parseTVMazeSeriesResponse and mergeMediaSuggestions', () => {
  it('parses TVMaze shows and interleaves unique suggestions up to limit', () => {
    const shows = parseTVMazeSeriesResponse([
      {
        show: {
          id: 42191,
          name: 'The Chosen',
          premiered: '2019-04-21',
          averageRuntime: 54,
          genres: ['Drama', 'History'],
          summary: '<p>A charismatic fisherman.</p>',
          image: {
            medium: 'http://static.tvmaze.com/uploads/images/medium_portrait/1.jpg',
            original: 'http://static.tvmaze.com/uploads/images/original_untouched/1.jpg',
          },
          webChannel: { name: 'Angel Studios' },
        },
      },
    ]);

    assert.equal(shows.length, 1);
    assert.equal(shows[0]?.id, 'tvmaze-show-42191');
    assert.equal(shows[0]?.creator, 'Angel Studios');
    assert.equal(shows[0]?.releaseYear, 2019);
    assert.equal(shows[0]?.runtimeMinutes, 54);
    assert.equal(
      shows[0]?.coverUrl,
      'https://static.tvmaze.com/uploads/images/original_untouched/1.jpg',
    );

    const a1 = { ...shows[0]!, id: 'a-1' };
    const a2 = { ...shows[0]!, id: 'a-2' };
    const b1 = { ...shows[0]!, id: 'b-1' };
    const b2 = { ...shows[0]!, id: 'b-2' };
    const merged = mergeMediaSuggestions(
      [
        [a1, a2],
        [b1, b2, a1],
      ],
      3,
    );
    assert.deepEqual(
      merged.map((item) => item.id),
      ['a-1', 'b-1', 'a-2'],
    );
  });
});

describe('TMDB, Deezer and TVMaze discover parsers', () => {
  it('parses TMDB movies and series with Portuguese genres, posters and ratings', () => {
    const movies = parseTMDBMoviesResponse({
      results: [
        {
          id: 27205,
          title: 'A Origem',
          release_date: '2010-07-16',
          overview: 'Dom Cobb invade sonhos.',
          poster_path: '/poster-inception.jpg',
          genre_ids: [28, 878, 12],
          vote_average: 8.36,
        },
      ],
    });

    assert.equal(movies.length, 1);
    assert.equal(movies[0]?.id, 'tmdb-movie-27205');
    assert.equal(movies[0]?.source, 'tmdb');
    assert.equal(movies[0]?.coverUrl, 'https://image.tmdb.org/t/p/w500/poster-inception.jpg');
    assert.deepEqual(movies[0]?.genres, ['Ação', 'Ficção científica', 'Aventura']);
    assert.equal(movies[0]?.externalRating, 8.4);

    const series = parseTMDBSeriesResponse({
      results: [
        {
          id: 1396,
          name: 'Breaking Bad',
          first_air_date: '2008-01-20',
          overview: 'Um professor de química.',
          poster_path: '/bb.jpg',
          genre_ids: [18, 80],
          vote_average: 8.91,
        },
      ],
    });

    assert.equal(series.length, 1);
    assert.equal(series[0]?.id, 'tmdb-tv-1396');
    assert.equal(series[0]?.type, 'series');
    assert.equal(series[0]?.externalRating, 8.9);
  });

  it('parses Deezer albums, tracks with 30s previewUrl and chart response', () => {
    const albums = parseDeezerAlbumsResponse({
      data: [
        {
          id: 302127,
          title: 'Discovery',
          cover_big: 'https://e-cdns-images.dzcdn.net/images/cover/abc/500x500.jpg',
          nb_tracks: 14,
          release_date: '2001-03-07',
          artist: { name: 'Daft Punk' },
        },
      ],
    });
    assert.equal(albums[0]?.id, 'deezer-album-302127');
    assert.equal(albums[0]?.totalTracks, 14);
    assert.equal(albums[0]?.previewUrl, null);

    const tracks = parseDeezerTracksResponse({
      data: [
        {
          id: 3135556,
          title: 'Harder, Better, Faster, Stronger',
          preview: 'http://cdns-preview.dzcdn.net/stream/sample.mp3',
          artist: { name: 'Daft Punk' },
          album: {
            title: 'Discovery',
            cover_big: 'https://e-cdns-images.dzcdn.net/images/cover/abc/500x500.jpg',
          },
        },
      ],
    });
    assert.equal(tracks[0]?.id, 'deezer-track-3135556');
    assert.equal(tracks[0]?.previewUrl, 'https://cdns-preview.dzcdn.net/stream/sample.mp3');

    const chart = parseDeezerChartResponse(
      {
        albums: {
          data: [
            {
              id: 10,
              title: 'Album Top',
              cover_big: 'https://cdn.example.com/a.jpg',
              artist: { name: 'Artista A' },
            },
          ],
        },
        tracks: {
          data: [
            {
              id: 20,
              title: 'Faixa Top',
              preview: 'https://cdn.example.com/p.mp3',
              artist: { name: 'Artista B' },
              album: { title: 'Album B', cover_big: 'https://cdn.example.com/b.jpg' },
            },
          ],
        },
      },
      4,
    );
    assert.deepEqual(
      chart.map((i) => i.id),
      ['deezer-album-10', 'deezer-track-20'],
    );
  });

  it('orders TVMaze shows list by weight descending', () => {
    const shows = parseTVMazeShowsListResponse(
      [
        { id: 1, name: 'Low Weight', weight: 40, rating: { average: 9.0 } },
        { id: 2, name: 'High Weight', weight: 99, rating: { average: 8.5 } },
      ],
      2,
    );
    assert.deepEqual(
      shows.map((s) => s.id),
      ['tvmaze-show-2', 'tvmaze-show-1'],
    );
    assert.equal(shows[0]?.externalRating, 8.5);
  });

  it('parses Cinemeta catalog, Cinemeta meta enrichment and IMDb movie suggestions', () => {
    assert.equal(
      normalizeCinemetaPosterUrl('http://images.metahub.space/poster/small/tt0133093/img'),
      'https://images.metahub.space/poster/medium/tt0133093/img',
    );
    assert.equal(parseRuntimeMinutes('136 min'), 136);
    assert.equal(parseRuntimeMinutes('2h 16m'), 136);

    const catalog = parseCinemetaCatalogResponse({
      metas: [
        {
          id: 'tt0133093',
          imdb_id: 'tt0133093',
          name: 'The Matrix',
          releaseInfo: '1999',
          poster: 'https://images.metahub.space/poster/small/tt0133093/img',
        },
      ],
    });
    assert.equal(catalog.length, 1);
    assert.equal(catalog[0]?.id, 'cinemeta-tt0133093');
    assert.equal(catalog[0]?.source, 'cinemeta');
    assert.equal(catalog[0]?.coverUrl, 'https://images.metahub.space/poster/medium/tt0133093/img');

    const meta = parseCinemetaMetaResponse({
      meta: {
        id: 'tt0133093',
        name: 'The Matrix',
        year: '1999',
        runtime: '136 min',
        imdbRating: '8.7',
        director: ['Lana Wachowski', 'Lilly Wachowski'],
        genres: ['Action', 'Sci-Fi'],
        description: 'A computer hacker learns the truth.',
        poster: 'https://images.metahub.space/poster/small/tt0133093/img',
      },
    });
    assert.ok(meta);
    assert.equal(meta.creator, 'Lana Wachowski, Lilly Wachowski');
    assert.equal(meta.runtimeMinutes, 136);
    assert.equal(meta.externalRating, 8.7);
    assert.deepEqual(meta.genres, ['Action', 'Sci-Fi']);

    const imdb = parseIMDbSuggestionResponse({
      d: [
        {
          id: 'tt0133093',
          l: 'The Matrix',
          qid: 'movie',
          y: 1999,
          s: 'Keanu Reeves, Laurence Fishburne',
          i: { imageUrl: 'https://m.media-amazon.com/images/M/matrix.jpg' },
        },
        {
          id: 'tt9999999',
          l: 'Matrix TV Special',
          qid: 'tvSeries',
          y: 2020,
        },
      ],
    });
    assert.equal(imdb.length, 1);
    assert.equal(imdb[0]?.id, 'imdb-tt0133093');
    assert.equal(imdb[0]?.source, 'imdb');
    assert.equal(imdb[0]?.creator, 'Keanu Reeves, Laurence Fishburne');
  });
});
