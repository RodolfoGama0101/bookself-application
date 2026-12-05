import type { BookselfClient } from './client.ts';
import type { components } from './generated/schema.ts';

type CatalogMediaType = components['schemas']['CatalogMediaType'];

export interface MediaCatalogOptions {
  limit?: number;
  signal?: AbortSignal;
}

export const MEDIA_CATALOG_UNAVAILABLE = 'O catálogo está indisponível no momento.';

export async function discoverMediaCatalog(
  client: BookselfClient | null,
  type: CatalogMediaType,
  { limit = 12, signal }: MediaCatalogOptions = {},
) {
  if (!client) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  const { data } = await client.GET('/v1/media/discover', {
    params: { query: { type, limit } },
    ...(signal ? { signal } : {}),
  });
  if (!data) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  return data.items;
}

export async function searchMediaCatalog(
  client: BookselfClient | null,
  type: CatalogMediaType,
  query: string,
  { limit = 12, signal }: MediaCatalogOptions = {},
) {
  const q = query.trim();
  if ([...q].length < 2) return [];
  if (!client) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  const { data } = await client.GET('/v1/media/search', {
    params: { query: { type, q, limit } },
    ...(signal ? { signal } : {}),
  });
  if (!data) throw new Error(MEDIA_CATALOG_UNAVAILABLE);
  return data.items;
}
