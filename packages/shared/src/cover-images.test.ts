import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getCoverImageUrl } from './cover-images.ts';

describe('cover image URLs', () => {
  it('selects smaller provider variants for the requested pixel width', () => {
    const cases = [
      [
        'https://image.tmdb.org/t/p/w500/movie.jpg',
        185,
        'https://image.tmdb.org/t/p/w185/movie.jpg',
      ],
      [
        'https://image.tmdb.org/t/p/w500/movie.jpg',
        216,
        'https://image.tmdb.org/t/p/w342/movie.jpg',
      ],
      [
        'https://image.tmdb.org/t/p/w500/movie.jpg',
        500,
        'https://image.tmdb.org/t/p/w500/movie.jpg',
      ],
      [
        'https://static.tvmaze.com/uploads/images/original_untouched/1.jpg',
        144,
        'https://static.tvmaze.com/uploads/images/medium_portrait/1.jpg',
      ],
      [
        'https://images.metahub.space/poster/medium/tt0133093/img',
        72,
        'https://images.metahub.space/poster/small/tt0133093/img',
      ],
      [
        'https://is1-ssl.mzstatic.com/image/thumb/music/600x600bb.jpg',
        160,
        'https://is1-ssl.mzstatic.com/image/thumb/music/240x240bb.jpg',
      ],
      [
        'https://e-cdns-images.dzcdn.net/images/cover/album/500x500-000000-80-0-0.jpg',
        160,
        'https://e-cdns-images.dzcdn.net/images/cover/album/250x250-000000-80-0-0.jpg',
      ],
      [
        'http://books.google.com/books/content?id=1&zoom=3&source=gbs_api',
        152,
        'https://books.google.com/books/content?id=1&zoom=2&source=gbs_api',
      ],
      [
        'https://books.google.com/books/content?id=1&zoom=3&source=gbs_api',
        95,
        'https://books.google.com/books/content?id=1&zoom=1&source=gbs_api',
      ],
      [
        'https://books.google.com/books/content?id=1&zoom=3',
        76,
        'https://books.google.com/books/content?id=1&zoom=5',
      ],
      [
        'https://covers.openlibrary.org/b/id/42-L.jpg?default=false',
        152,
        'https://covers.openlibrary.org/b/id/42-M.jpg?default=false',
      ],
      [
        'https://covers.openlibrary.org/b/id/42-L.jpg?default=false',
        56,
        'https://covers.openlibrary.org/b/id/42-S.jpg?default=false',
      ],
      [
        'https://covers.openlibrary.org/b/id/42-L.jpg?default=false',
        192,
        'https://covers.openlibrary.org/b/id/42-M.jpg?default=false',
      ],
      ['https://image.tmdb.org/t/p/w500/movie.jpg', 80, 'https://image.tmdb.org/t/p/w92/movie.jpg'],
      [
        'https://static.tvmaze.com/uploads/images/original_untouched/1.jpg',
        240,
        'https://static.tvmaze.com/uploads/images/medium_portrait/1.jpg',
      ],
      [
        'https://m.media-amazon.com/images/M/MV5B_V1_.jpg',
        160,
        'https://m.media-amazon.com/images/M/MV5B_V1_QL75_UX180_.jpg',
      ],
      [
        'https://ia.media-imdb.com/images/M/MV5B_V1_FMjpg_UX1000_.jpg',
        320,
        'https://ia.media-imdb.com/images/M/MV5B_V1_QL75_UX380_.jpg',
      ],
    ] as const;

    for (const [original, width, expected] of cases) {
      assert.equal(getCoverImageUrl(original, width), expected);
    }
  });

  it('retains smaller, signed and non-resizable provider URLs', () => {
    for (const url of [
      'https://image.tmdb.org/t/p/w92/movie.jpg',
      'https://is1-ssl.mzstatic.com/image/thumb/music/60x60bb.jpg',
      'https://books.google.com/books/content?id=1&zoom=3&sig=original',
      'https://m.media-amazon.com/images/M/movie.jpg',
    ]) {
      assert.equal(getCoverImageUrl(url, 76), url);
    }
  });

  it('rejects unsupported or ambiguous URLs before requesting them', () => {
    for (const url of [
      null,
      '',
      'data:image/png;base64,abc',
      '//image.tmdb.org/t/p/w500/movie.jpg',
      'https://image.tmdb.org.evil.test/t/p/w500/movie.jpg',
      'https://image.tmdb.org@evil.test/t/p/w500/movie.jpg',
      'https://image.tmdb.org:4000/t/p/w500/movie.jpg',
      'https://evil.test\\image.tmdb.org/movie.jpg',
      'https://is1-ssl.mzstatic.com.evil.test/image/thumb/movie.jpg',
    ]) {
      assert.equal(getCoverImageUrl(url, 76), null);
    }
  });
});
