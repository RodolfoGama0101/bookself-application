import type { BookselfClient } from '@bookself/api-client';
import type { CatalogMediaType, MediaSearchSuggestion } from '@bookself/shared';

export interface SearchExternalMediaOptions {
  client?: BookselfClient;
  apiOnline?: boolean | null;
  limit?: number;
  signal?: AbortSignal;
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
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fallback para o route handler server-side do Next.js caso o backend Go esteja indisponível
    }
  }

  const params = new URLSearchParams({
    type,
    limit: String(limit),
  });
  const response = await fetch(
    `/api/media-discover?${params.toString()}`,
    options.signal ? { signal: options.signal } : undefined,
  );
  if (!response.ok) {
    throw new Error(`Erro ao carregar catálogo ao vivo (${response.status})`);
  }

  const json = (await response.json()) as { items?: MediaSearchSuggestion[] };
  return Array.isArray(json.items) ? json.items : [];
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
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      // Fallback para o route handler server-side do Next.js caso o backend Go esteja indisponível
    }
  }

  const params = new URLSearchParams({
    type,
    q: trimmed,
    limit: String(limit),
  });
  const response = await fetch(
    `/api/media-search?${params.toString()}`,
    options.signal ? { signal: options.signal } : undefined,
  );
  if (!response.ok) {
    throw new Error(`Erro ao consultar catálogo de mídia (${response.status})`);
  }

  const json = (await response.json()) as { items?: MediaSearchSuggestion[] };
  return Array.isArray(json.items) ? json.items : [];
}
