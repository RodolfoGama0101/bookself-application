import { info } from 'node:console';
import { createServer, request as forwardRequest } from 'node:http';

const movie = {
  id: 'tmdb-native-smoke',
  type: 'movie',
  kind: 'movie',
  source: 'tmdb',
  title: 'Synthetic native catalog movie',
  creator: 'Synthetic creator',
  releaseYear: 2020,
  runtimeMinutes: 90,
  album: null,
  totalTracks: null,
  totalEpisodes: null,
  genres: [],
  description: null,
  coverUrl: null,
  previewUrl: null,
  externalRating: null,
};

createServer((request, response) => {
  const path = request.url ?? '/';
  if (request.method === 'GET' && /^\/v1\/media\/(?:discover|search)(?:\?|$)/.test(path)) {
    info('Served the synthetic media catalog');
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ items: [movie] }));
    return;
  }
  const upstream = forwardRequest(
    { hostname: '127.0.0.1', port: 8080, path, method: request.method, headers: request.headers },
    (reply) => {
      response.writeHead(reply.statusCode ?? 502, reply.headers);
      reply.pipe(response);
    },
  );
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  request.pipe(upstream);
}).listen(8086, '127.0.0.1');
