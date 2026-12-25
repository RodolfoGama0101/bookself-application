import { z } from 'zod';
import { calculateBookProgress } from './progress.ts';
import { compareByRankSummary, type ItemRankSummary } from './rankings.ts';

export const QUICK_PAGE_INCREMENTS = [5, 10, 25] as const;

export type BookShelfSort =
  'updated_desc' | 'title_asc' | 'rating_desc' | 'progress_desc' | 'rank_asc';

export const BOOK_SHELF_SORT_LABELS: Record<BookShelfSort, string> = {
  updated_desc: 'Atualizados recentemente',
  title_asc: 'Título (A–Z)',
  rating_desc: 'Avaliação (Maior)',
  progress_desc: 'Progresso (%)',
  rank_asc: 'Posição no ranking',
};

export const createBookQuoteSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'O texto da citação é obrigatório')
    .max(2000, 'A citação deve ter no máximo 2000 caracteres'),
  page: z
    .number()
    .int('A página deve ser um número inteiro')
    .min(1, 'A página deve ser maior que zero')
    .max(50000, 'Página inválida')
    .nullable()
    .optional(),
  chapter: z
    .string()
    .trim()
    .max(120, 'O capítulo deve ter no máximo 120 caracteres')
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
  note: z
    .string()
    .trim()
    .max(1000, 'A anotação deve ter no máximo 1000 caracteres')
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
});

export type CreateBookQuoteInput = z.infer<typeof createBookQuoteSchema>;

export interface SortableBook {
  id: string;
  title: string;
  rating?: number | null;
  rankSummary?: ItemRankSummary | null;
  updatedAt: string;
  details: {
    currentPage: number;
    totalPages: number;
  };
}

export function sortBooks<T extends SortableBook>(items: readonly T[], sort: BookShelfSort): T[] {
  const copy = [...items];
  copy.sort((a, b) => {
    switch (sort) {
      case 'title_asc': {
        const cmp = a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
        if (cmp !== 0) return cmp;
        break;
      }
      case 'rating_desc': {
        const ra = a.rating ?? -1;
        const rb = b.rating ?? -1;
        if (rb !== ra) return rb - ra;
        break;
      }
      case 'progress_desc': {
        const pa = calculateBookProgress(a.details.currentPage, a.details.totalPages).percentage;
        const pb = calculateBookProgress(b.details.currentPage, b.details.totalPages).percentage;
        if (pb !== pa) return pb - pa;
        break;
      }
      case 'rank_asc': {
        const cmp = compareByRankSummary(a.rankSummary, b.rankSummary);
        if (cmp !== 0) return cmp;
        break;
      }
      case 'updated_desc':
      default:
        break;
    }

    const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
    if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
      return timeDiff;
    }
    return b.id.localeCompare(a.id);
  });
  return copy;
}
