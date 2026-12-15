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

export const mediaTypeSchema = z.enum(['book', 'movie', 'series', 'music']);

export const collectionStatusSchema = z.enum(['active', 'archived']);

export const readingSessionKindSchema = z.enum([
  'reading',
  'reread',
  'correction',
  'edition_change',
]);

export const readingSessionSourceSchema = z.enum(['manual', 'progress_advance', 'timer']);

export const readingGoalMetricSchema = z.enum(['pages', 'sessions', 'books_completed']);

export const readingGoalPeriodSchema = z.enum(['daily', 'weekly', 'monthly']);

export const biblePlanTypeSchema = z.enum(['free', 'sequential', 'chronological']);

export const bibleReadingFrequencySchema = z.enum(['daily', 'weekdays', 'weekends', 'custom']);

export const bibleCatchUpPolicySchema = z.enum(['recalculate', 'keep_schedule']);

const civilDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD')
  .refine((value) => {
    const [yearStr, monthStr, dayStr] = value.split('-');
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
      return false;
    }
    const dt = new Date(Date.UTC(year, month - 1, day));
    return (
      dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day
    );
  }, 'Data inválida');

export const biblePlanScheduleSchema = z
  .object({
    startDate: civilDateSchema,
    chaptersPerDay: z
      .number()
      .int()
      .min(1, 'Mínimo de 1 capítulo por dia')
      .max(30, 'Máximo de 30 capítulos por dia'),
    frequency: bibleReadingFrequencySchema,
    daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    catchUpPolicy: bibleCatchUpPolicySchema,
    pausedAt: civilDateSchema.nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.frequency === 'custom') {
      if (!data.daysOfWeek || data.daysOfWeek.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['daysOfWeek'],
          message: 'Selecione ao menos um dia da semana',
        });
      }
    }
  });

export const createBiblePlanSchema = z.object({
  name: z.string().trim().min(1, 'Nome do plano é obrigatório').max(100),
  planType: biblePlanTypeSchema,
  schedule: biblePlanScheduleSchema.optional(),
});

export const updateBiblePlanSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome do plano é obrigatório').max(100).optional(),
    status: z.enum(['active', 'archived']).optional(),
    schedule: biblePlanScheduleSchema.optional(),
  })
  .refine(
    (data) => data.name !== undefined || data.status !== undefined || data.schedule !== undefined,
    {
      message: 'Informe ao menos um campo para atualização',
    },
  );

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

export const bibleChapterBatchItemSchema = z
  .object({
    bookCode: z.string().trim().min(2).max(5),
    chapters: z
      .array(z.number().int().positive())
      .min(1, 'Informe ao menos 1 capítulo')
      .max(150, 'Máximo de 150 capítulos por livro'),
  })
  .strict()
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

export const toggleBibleChaptersBatchSchema = z
  .object({
    items: z
      .array(bibleChapterBatchItemSchema)
      .min(1, 'Informe ao menos um livro')
      .max(66, 'Máximo de 66 livros por lote'),
    completed: z.boolean(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const total = data.items.reduce((sum, item) => sum + item.chapters.length, 0);
    if (total > 150) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['items'],
        message: 'Máximo de 150 capítulos por operação em lote',
      });
    }
  });

export const createBibleNoteSchema = z
  .object({
    bookCode: z.string().trim().toUpperCase().min(2).max(5),
    chapter: z.number().int().positive('Capítulo deve ser positivo'),
    verse: z
      .string()
      .trim()
      .max(24, 'Versículo deve ter no máximo 24 caracteres')
      .nullable()
      .optional(),
    verseText: z
      .string()
      .trim()
      .max(600, 'Texto do versículo deve ter no máximo 600 caracteres')
      .nullable()
      .optional(),
    note: z
      .string()
      .trim()
      .min(1, 'Anotação é obrigatória')
      .max(1000, 'Anotação deve ter no máximo 1000 caracteres'),
  })
  .strict()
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
    if (data.chapter > book.chapters) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['chapter'],
        message: `${book.namePt} possui no máximo ${book.chapters} capítulos`,
      });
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
    externalSource: z
      .object({
        provider: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
        id: z.string().trim().min(1).max(200),
      })
      .optional(),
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
    seriesProgress: z
      .object({
        season: z.number().int().min(0).max(5000),
        episode: z.number().int().min(1).max(5000),
      })
      .nullable()
      .optional(),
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

export const createCollectionSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome da estante é obrigatório').max(80),
    description: z.string().trim().max(300).optional().default(''),
    allowedTypes: z.array(mediaTypeSchema).max(4).optional().default([]),
  })
  .strict();

export const updateCollectionSchema = z
  .object({
    name: z.string().trim().min(1, 'Nome da estante é obrigatório').max(80).optional(),
    description: z.string().trim().max(300).optional(),
    status: collectionStatusSchema.optional(),
    allowedTypes: z.array(mediaTypeSchema).max(4).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.status !== undefined ||
      data.allowedTypes !== undefined,
    { message: 'Informe ao menos um campo para atualizar a estante' },
  );

export const createReadingSessionSchema = z
  .object({
    bookId: z.string().trim().min(1, 'Selecione um livro').max(128),
    kind: readingSessionKindSchema.optional().default('reading'),
    source: readingSessionSourceSchema.optional().default('manual'),
    pagesDelta: z.number().int().min(-50000).max(50000).nullable().optional(),
    fromPage: z.number().int().min(0).max(50000).nullable().optional(),
    toPage: z.number().int().min(0).max(50000).nullable().optional(),
    toTotalPages: z.number().int().min(1).max(50000).nullable().optional(),
    durationMinutes: z.number().int().min(1).max(1440).nullable().optional(),
    loggedDate: civilDateSchema.nullable().optional(),
    note: z.string().max(500).optional().default(''),
    syncBookProgress: z.boolean().optional().default(true),
    completedBook: z.boolean().nullable().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.kind === 'edition_change') {
      if (data.toTotalPages === undefined || data.toTotalPages === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['toTotalPages'],
          message: 'Informe o novo total de páginas da edição',
        });
      }
      if (!data.syncBookProgress) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['syncBookProgress'],
          message: 'Troca de edição deve atualizar o progresso do livro',
        });
      }
      if (
        data.toPage !== undefined &&
        data.toPage !== null &&
        data.toTotalPages !== undefined &&
        data.toTotalPages !== null &&
        data.toPage > data.toTotalPages
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['toPage'],
          message: 'A página atual não pode ultrapassar o novo total de páginas',
        });
      }
      return;
    }

    const hasToPage = data.toPage !== undefined && data.toPage !== null;
    const hasDelta = data.pagesDelta !== undefined && data.pagesDelta !== null;
    if (!hasToPage && !hasDelta) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pagesDelta'],
        message: 'Informe a quantidade de páginas ou a página final',
      });
      return;
    }

    if ((data.kind === 'reading' || data.kind === 'reread') && hasDelta && data.pagesDelta! <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pagesDelta'],
        message: 'Informe ao menos 1 página lida',
      });
    }

    if (data.kind === 'correction' && hasDelta && data.pagesDelta === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pagesDelta'],
        message: 'A correção de página deve ser diferente de zero',
      });
    }
  });

export const upsertReadingGoalSchema = z
  .object({
    metric: readingGoalMetricSchema,
    period: readingGoalPeriodSchema,
    target: z
      .number()
      .int()
      .min(1, 'A meta deve ser maior que zero')
      .max(50000, 'Meta máxima de 50.000'),
    active: z.boolean().optional().default(true),
  })
  .strict();

export type CatalogMediaType = z.infer<typeof catalogMediaTypeSchema>;
export type CollectionStatus = z.infer<typeof collectionStatusSchema>;
export type ReadingSessionKind = z.infer<typeof readingSessionKindSchema>;
export type ReadingSessionSource = z.infer<typeof readingSessionSourceSchema>;
export type ReadingGoalMetric = z.infer<typeof readingGoalMetricSchema>;
export type ReadingGoalPeriod = z.infer<typeof readingGoalPeriodSchema>;
export type CreateReadingSessionInput = z.infer<typeof createReadingSessionSchema>;
export type UpsertReadingGoalInput = z.infer<typeof upsertReadingGoalSchema>;
export type BiblePlanType = z.infer<typeof biblePlanTypeSchema>;
export type BibleReadingFrequency = z.infer<typeof bibleReadingFrequencySchema>;
export type BibleCatchUpPolicy = z.infer<typeof bibleCatchUpPolicySchema>;
export type BiblePlanSchedule = z.infer<typeof biblePlanScheduleSchema>;
export type CreateBiblePlanInput = z.infer<typeof createBiblePlanSchema>;
export type UpdateBiblePlanInput = z.infer<typeof updateBiblePlanSchema>;
export type SetActiveBiblePlanInput = z.infer<typeof setActiveBiblePlanSchema>;
export type ToggleBibleChaptersInput = z.infer<typeof toggleBibleChaptersSchema>;
export type ToggleBibleChaptersBatchInput = z.infer<typeof toggleBibleChaptersBatchSchema>;
export type CreateBibleNoteInput = z.infer<typeof createBibleNoteSchema>;
export type CreateBookInput = z.infer<typeof createBookSchema>;
export type UpdateBookInput = z.infer<typeof updateBookSchema>;
export type CreateMediaItemInput = z.infer<typeof createMediaItemSchema>;
export type UpdateMediaItemInput = z.infer<typeof updateMediaItemSchema>;
export type CreateCollectionInput = z.infer<typeof createCollectionSchema>;
export type UpdateCollectionInput = z.infer<typeof updateCollectionSchema>;
