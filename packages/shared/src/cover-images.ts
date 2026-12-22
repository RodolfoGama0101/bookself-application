const COVER_HOSTS = new Set([
  'books.google.com',
  'books.googleusercontent.com',
  'covers.openlibrary.org',
  'image.tmdb.org',
  'static.tvmaze.com',
  'images.metahub.space',
  'm.media-amazon.com',
  'ia.media-imdb.com',
]);

const ITUNES_HOST = /^is\d+(?:-ssl)?\.mzstatic\.com$/;
const DEEZER_HOST = /^(?:cdn-images\.dzcdn\.net|e-cdns-images\.dzcdn\.net)$/;
const GOOGLE_BOOK_SIZES = new Map([
  ['5', 80],
  ['1', 128],
  ['2', 300],
  ['3', 575],
  ['4', 800],
  ['6', 1280],
]);

// React Native's URL polyfill doesn't expose hostname or pathname. Match only the
// absolute HTTP(S) URLs with a plain hostname that cover providers return.
export function getCoverImageUrl(value?: string | null, pixelWidth?: number): string | null {
  const match = /^https?:\/\/([a-z\d.-]+)(\/[^?#\\\s]*)(\?[^#\\\s]*)?(?:#[^\\\s]*)?$/i.exec(
    value?.trim() ?? '',
  );
  if (!match?.[1] || !match[2]) return null;

  const host = match[1].toLowerCase();
  const isITunes = ITUNES_HOST.test(host);
  const isDeezer = DEEZER_HOST.test(host);
  if (!COVER_HOSTS.has(host) && !isITunes && !isDeezer) return null;

  let path = match[2];
  let query = match[3] ?? '';
  if (pixelWidth && !/[?&](?:sig|signature|token)=/i.test(query)) {
    if (host === 'image.tmdb.org') {
      if (pixelWidth <= 92) {
        path = path.replace(/^\/t\/p\/(?:w185|w342|w500|w780|original)\//, '/t/p/w92/');
      } else if (pixelWidth <= 185) {
        path = path.replace(/^\/t\/p\/(?:w342|w500|w780|original)\//, '/t/p/w185/');
      } else if (pixelWidth <= 342) {
        path = path.replace(/^\/t\/p\/(?:w500|w780|original)\//, '/t/p/w342/');
      }
    } else if (host === 'static.tvmaze.com' && pixelWidth <= 260) {
      path = path.replace(
        /^\/uploads\/images\/original_untouched\//,
        '/uploads/images/medium_portrait/',
      );
    } else if (host === 'images.metahub.space' && pixelWidth <= 120) {
      path = path.replace(/^\/poster\/(?:medium|large)\//, '/poster/small/');
    } else if (host === 'm.media-amazon.com' || host === 'ia.media-imdb.com') {
      const bucket =
        pixelWidth <= 180
          ? 180
          : pixelWidth <= 280
            ? 280
            : pixelWidth <= 380
              ? 380
              : pixelWidth <= 520
                ? 520
                : null;
      if (bucket) {
        path = path.replace(/_V1_(?:[^/]*)\.(jpe?g|png|webp)$/i, `_V1_QL75_UX${bucket}_.$1`);
      }
    } else if (isITunes && path.startsWith('/image/thumb/') && pixelWidth <= 360) {
      const size = pixelWidth <= 120 ? 120 : pixelWidth <= 240 ? 240 : 360;
      path = path.replace(/\/(\d+)x\1bb(\.(?:jpe?g|png))$/i, (original, width, extension) =>
        Number(width) > size ? `/${size}x${size}bb${extension}` : original,
      );
    } else if (isDeezer && path.startsWith('/images/cover/') && pixelWidth <= 250) {
      path = path.replace(/\/(?:500x500|1000x1000|1200x1200)(-[^/]+)$/, '/250x250$1');
    } else if (host === 'books.google.com' && (path === '/books/content' || path === '/books')) {
      const targetSize = [...GOOGLE_BOOK_SIZES].find(([, width]) => width >= pixelWidth);
      if (targetSize) {
        const [targetZoom, targetWidth] = targetSize;
        query = query.replace(/([?&]zoom=)([1-6])(?=&|$)/, (original, prefix, zoom) =>
          (GOOGLE_BOOK_SIZES.get(zoom) ?? 0) > targetWidth ? `${prefix}${targetZoom}` : original,
        );
      }
    } else if (host === 'covers.openlibrary.org') {
      if (pixelWidth <= 60) {
        path = path.replace(/^\/b\/(id|isbn)\/([^/]+)-[LM]\.jpg$/, '/b/$1/$2-S.jpg');
      } else if (pixelWidth <= 220) {
        path = path.replace(/^\/b\/(id|isbn)\/([^/]+)-L\.jpg$/, '/b/$1/$2-M.jpg');
      }
    }
  }

  return `https://${host}${path}${query}`;
}
