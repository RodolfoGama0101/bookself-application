import { z } from 'zod';
import { BIBLE_BOOKS } from './bible-books.ts';

const bookMap = new Map(BIBLE_BOOKS.map((book) => [book.code, book]));

export const mediaStatusSchema = z.enum([
  'planned',
  'in_progress',
  'completed',
  'paused',
  'dropped',
]);

export const bookFormatSchema = z.enum(['physical', 'ebook', 'audiobook']);

export const catalogMediaTypeSchema = z.enum(['movie', 'series', 'music']);

export const biblePlanTypeSchema = z.enum(['free', 'sequential', 'chronological']);

export const createBiblePlanSchema = z.object({
  name: z.string().trim().min(1, 'Nome do plano é obrigatório').max(100),
  planType: biblePlanTypeSchema,
});

export const updateBiblePlanSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome do plano é obrigatório').max(100).optional(),
    status: z.enum(['active', 'archived']).optional(),
  })
  .refine((data) => data.name !== undefined || data.status !== undefined, {
    message: 'Informe ao menos um campo para atualização',
  });

export const setActiveBiblePlanSchema = z
  .object({
    planId: z.string().trim().min(1, 'Identificador do plano é obrigatório').max(128),
  })
  .strict();

export const toggleBibleChaptersSchema = z
  .object({
    bookCode: z.string().trim().min(2).max(5),
    chapters: z
      .array(z.number().int().positive())
      .min(1, 'Informe ao menos 1 capítulo')
      .max(150, 'Máximo de 150 capítulos por operação'),
    completed: z.boolean(),
  })
  .superRefine((data, ctx) => {
    const book = bookMap.get(data.bookCode);
    if (!book) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bookCode'],
        message: `Código de livro bíblico inválido: ${data.bookCode}`,
      });
      return;
    }

    for (const chapter of data.chapters) {
      if (chapter > book.chapters) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['chapters'],
          message: `${book.namePt} possui no máximo ${book.chapters} capítulos`,
        });
        break;
      }
    }
  });

export const createBookSchema = z
  .object({
    title: z.string().trim().min(1, 'Título é obrigatório').max(200),
    author: z.string().trim().min(1, 'Autor é obrigatório').max(200),
    coverUrl: z.string().url().max(1024).nullable().optional(),
    status: mediaStatusSchema.optional().default('planned'),
    totalPages: z.number().int().min(1, 'Total de páginas deve ser maior que zero').max(50000),
    currentPage: z.number().int().min(0).max(50000).optional().default(0),
    format: bookFormatSchema.optional().default('physical'),
    isbn: z.string().trim().max(32).nullable().optional(),
    publisher: z.string().trim().max(120).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    notes: z.string().max(5000).optional().default(''),
  })
  .strict()
  .refine((data) => data.currentPage <= data.totalPages, {
    message: 'A página atual não pode ser maior que o total de páginas',
    path: ['currentPage'],
  });

export const updateBookSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    author: z.string().trim().min(1).max(200).optional(),
    coverUrl: z.string().url().max(1024).nullable().optional(),
    status: mediaStatusSchema.optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
    totalPages: z.number().int().min(1).max(50000).optional(),
    currentPage: z.number().int().min(0).max(50000).optional(),
    format: bookFormatSchema.optional(),
    isbn: z.string().trim().max(32).nullable().optional(),
    publisher: z.string().trim().max(120).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    notes: z.string().max(5000).optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (data.currentPage !== undefined && data.totalPages !== undefined) {
        return data.currentPage <= data.totalPages;
      }
      return true;
    },
    {
      message: 'A página atual não pode ser maior que o total de páginas',
      path: ['currentPage'],
    },
  );

export const createMediaItemSchema = z
  .object({
    title: z.string().trim().min(1, 'Título é obrigatório').max(200),
    type: catalogMediaTypeSchema,
    coverUrl: z.string().url().max(1024).nullable().optional(),
    status: mediaStatusSchema.optional().default('planned'),
    creator: z.string().trim().max(200).nullable().optional(),
    releaseYear: z.number().int().min(1000).max(2100).nullable().optional(),
    runtimeMinutes: z.number().int().min(1).max(2000).nullable().optional(),
    totalEpisodes: z.number().int().min(1).max(5000).nullable().optional(),
    currentEpisode: z.number().int().min(0).max(5000).nullable().optional(),
    album: z.string().trim().max(200).nullable().optional(),
    totalTracks: z.number().int().min(1).max(500).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    notes: z.string().max(5000).optional().default(''),
  })
  .strict()
  .refine(
    (data) => {
      if (
        data.currentEpisode !== undefined &&
        data.currentEpisode !== null &&
        data.totalEpisodes !== undefined &&
        data.totalEpisodes !== null
      ) {
        return data.currentEpisode <= data.totalEpisodes;
      }
      return true;
    },
    {
      message: 'O episódio atual não pode ser maior que o total de episódios',
      path: ['currentEpisode'],
    },
  );

export const updateMediaItemSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    coverUrl: z.string().url().max(1024).nullable().optional(),
    status: mediaStatusSchema.optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
    creator: z.string().trim().max(200).nullable().optional(),
    releaseYear: z.number().int().min(1000).max(2100).nullable().optional(),
    runtimeMinutes: z.number().int().min(1).max(2000).nullable().optional(),
    totalEpisodes: z.number().int().min(1).max(5000).nullable().optional(),
    currentEpisode: z.number().int().min(0).max(5000).nullable().optional(),
    album: z.string().trim().max(200).nullable().optional(),
    totalTracks: z.number().int().min(1).max(500).nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    notes: z.string().max(5000).optional(),
  })
  .strict()
  .refine(
    (data) => {
      if (
        data.currentEpisode !== undefined &&
        data.currentEpisode !== null &&
        data.totalEpisodes !== undefined &&
        data.totalEpisodes !== null
      ) {
        return data.currentEpisode <= data.totalEpisodes;
      }
      return true;
    },
    {
      message: 'O episódio atual não pode ser maior que o total de episódios',
      path: ['currentEpisode'],
    },
  );

export const createCollectionSchema = z.object({
  name: z.string().trim().min(1, 'Nome da estante é obrigatório').max(80),
  description: z.string().trim().max(300).optional().default(''),
});

export type CatalogMediaType = z.infer<typeof catalogMediaTypeSchema>;
export type CreateBiblePlanInput = z.infer<typeof createBiblePlanSchema>;
export type UpdateBiblePlanInput = z.infer<typeof updateBiblePlanSchema>;
export type SetActiveBiblePlanInput = z.infer<typeof setActiveBiblePlanSchema>;
export type ToggleBibleChaptersInput = z.infer<typeof toggleBibleChaptersSchema>;
export type CreateBookInput = z.infer<typeof createBookSchema>;
export type UpdateBookInput = z.infer<typeof updateBookSchema>;
export type CreateMediaItemInput = z.infer<typeof createMediaItemSchema>;
export type UpdateMediaItemInput = z.infer<typeof updateMediaItemSchema>;
export type CreateCollectionInput = z.infer<typeof createCollectionSchema>;
