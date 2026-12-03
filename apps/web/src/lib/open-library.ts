import { z } from 'zod';

const openLibraryDocSchema = z.object({
  key: z.string(),
  title: z.string(),
  author_name: z.array(z.string()).optional(),
  number_of_pages_median: z.number().int().positive().optional(),
  isbn: z.array(z.string()).optional(),
  publisher: z.array(z.string()).optional(),
  cover_i: z.number().int().positive().optional(),
  first_publish_year: z.number().int().optional(),
});

const openLibraryResponseSchema = z.object({
  docs: z.array(openLibraryDocSchema),
});

export interface OpenLibrarySuggestion {
  key: string;
  title: string;
  author: string;
  totalPages: number | null;
  isbn: string | null;
  publisher: string | null;
  coverUrl: string | null;
  publishYear: number | null;
}

export async function searchOpenLibraryBooks(
  query: string,
  signal?: AbortSignal,
): Promise<OpenLibrarySuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(trimmed)}&limit=5`;
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Erro ao consultar Open Library (${response.status})`);
  }

  const json: unknown = await response.json();
  const parsed = openLibraryResponseSchema.safeParse(json);
  if (!parsed.success) {
    return [];
  }

  return parsed.data.docs.map((doc) => ({
    key: doc.key,
    title: doc.title,
    author: doc.author_name?.[0] ?? 'Autor desconhecido',
    totalPages: doc.number_of_pages_median ?? null,
    isbn: doc.isbn?.[0] ?? null,
    publisher: doc.publisher?.[0] ?? null,
    coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
    publishYear: doc.first_publish_year ?? null,
  }));
}
