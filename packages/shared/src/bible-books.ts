export type Testament = 'OT' | 'NT';

export interface BibleBook {
  code: string;
  order: number;
  namePt: string;
  testament: Testament;
  chapters: number;
}

export const BIBLE_BOOKS: readonly BibleBook[] = [
  // Antigo Testamento (39 livros, 929 capítulos)
  { code: 'GEN', order: 1, namePt: 'Gênesis', testament: 'OT', chapters: 50 },
  { code: 'EXO', order: 2, namePt: 'Êxodo', testament: 'OT', chapters: 40 },
  { code: 'LEV', order: 3, namePt: 'Levítico', testament: 'OT', chapters: 27 },
  { code: 'NUM', order: 4, namePt: 'Números', testament: 'OT', chapters: 36 },
  { code: 'DEU', order: 5, namePt: 'Deuteronômio', testament: 'OT', chapters: 34 },
  { code: 'JOS', order: 6, namePt: 'Josué', testament: 'OT', chapters: 24 },
  { code: 'JDG', order: 7, namePt: 'Juízes', testament: 'OT', chapters: 21 },
  { code: 'RUT', order: 8, namePt: 'Rute', testament: 'OT', chapters: 4 },
  { code: '1SA', order: 9, namePt: '1 Samuel', testament: 'OT', chapters: 31 },
  { code: '2SA', order: 10, namePt: '2 Samuel', testament: 'OT', chapters: 24 },
  { code: '1KI', order: 11, namePt: '1 Reis', testament: 'OT', chapters: 22 },
  { code: '2KI', order: 12, namePt: '2 Reis', testament: 'OT', chapters: 25 },
  { code: '1CH', order: 13, namePt: '1 Crônicas', testament: 'OT', chapters: 29 },
  { code: '2CH', order: 14, namePt: '2 Crônicas', testament: 'OT', chapters: 36 },
  { code: 'EZR', order: 15, namePt: 'Esdras', testament: 'OT', chapters: 10 },
  { code: 'NEH', order: 16, namePt: 'Neemias', testament: 'OT', chapters: 13 },
  { code: 'EST', order: 17, namePt: 'Ester', testament: 'OT', chapters: 10 },
  { code: 'JOB', order: 18, namePt: 'Jó', testament: 'OT', chapters: 42 },
  { code: 'PSA', order: 19, namePt: 'Salmos', testament: 'OT', chapters: 150 },
  { code: 'PRO', order: 20, namePt: 'Provérbios', testament: 'OT', chapters: 31 },
  { code: 'ECC', order: 21, namePt: 'Eclesiastes', testament: 'OT', chapters: 12 },
  { code: 'SNG', order: 22, namePt: 'Cantares', testament: 'OT', chapters: 8 },
  { code: 'ISA', order: 23, namePt: 'Isaías', testament: 'OT', chapters: 66 },
  { code: 'JER', order: 24, namePt: 'Jeremias', testament: 'OT', chapters: 52 },
  { code: 'LAM', order: 25, namePt: 'Lamentações', testament: 'OT', chapters: 5 },
  { code: 'EZK', order: 26, namePt: 'Ezequiel', testament: 'OT', chapters: 48 },
  { code: 'DAN', order: 27, namePt: 'Daniel', testament: 'OT', chapters: 12 },
  { code: 'HOS', order: 28, namePt: 'Oseias', testament: 'OT', chapters: 14 },
  { code: 'JOL', order: 29, namePt: 'Joel', testament: 'OT', chapters: 3 },
  { code: 'AMO', order: 30, namePt: 'Amós', testament: 'OT', chapters: 9 },
  { code: 'OBA', order: 31, namePt: 'Obadias', testament: 'OT', chapters: 1 },
  { code: 'JON', order: 32, namePt: 'Jonas', testament: 'OT', chapters: 4 },
  { code: 'MIC', order: 33, namePt: 'Miqueias', testament: 'OT', chapters: 7 },
  { code: 'NAM', order: 34, namePt: 'Naum', testament: 'OT', chapters: 3 },
  { code: 'HAB', order: 35, namePt: 'Habacuque', testament: 'OT', chapters: 3 },
  { code: 'ZEP', order: 36, namePt: 'Sofonias', testament: 'OT', chapters: 3 },
  { code: 'HAG', order: 37, namePt: 'Ageu', testament: 'OT', chapters: 2 },
  { code: 'ZEC', order: 38, namePt: 'Zacarias', testament: 'OT', chapters: 14 },
  { code: 'MAL', order: 39, namePt: 'Malaquias', testament: 'OT', chapters: 4 },

  // Novo Testamento (27 livros, 260 capítulos)
  { code: 'MAT', order: 40, namePt: 'Mateus', testament: 'NT', chapters: 28 },
  { code: 'MRK', order: 41, namePt: 'Marcos', testament: 'NT', chapters: 16 },
  { code: 'LUK', order: 42, namePt: 'Lucas', testament: 'NT', chapters: 24 },
  { code: 'JHN', order: 43, namePt: 'João', testament: 'NT', chapters: 21 },
  { code: 'ACT', order: 44, namePt: 'Atos', testament: 'NT', chapters: 28 },
  { code: 'ROM', order: 45, namePt: 'Romanos', testament: 'NT', chapters: 16 },
  { code: '1CO', order: 46, namePt: '1 Coríntios', testament: 'NT', chapters: 16 },
  { code: '2CO', order: 47, namePt: '2 Coríntios', testament: 'NT', chapters: 13 },
  { code: 'GAL', order: 48, namePt: 'Gálatas', testament: 'NT', chapters: 6 },
  { code: 'EPH', order: 49, namePt: 'Efésios', testament: 'NT', chapters: 6 },
  { code: 'PHP', order: 50, namePt: 'Filipenses', testament: 'NT', chapters: 4 },
  { code: 'COL', order: 51, namePt: 'Colossenses', testament: 'NT', chapters: 4 },
  { code: '1TH', order: 52, namePt: '1 Tessalonicenses', testament: 'NT', chapters: 5 },
  { code: '2TH', order: 53, namePt: '2 Tessalonicenses', testament: 'NT', chapters: 3 },
  { code: '1TI', order: 54, namePt: '1 Timóteo', testament: 'NT', chapters: 6 },
  { code: '2TI', order: 55, namePt: '2 Timóteo', testament: 'NT', chapters: 4 },
  { code: 'TIT', order: 56, namePt: 'Tito', testament: 'NT', chapters: 3 },
  { code: 'PHM', order: 57, namePt: 'Filemom', testament: 'NT', chapters: 1 },
  { code: 'HEB', order: 58, namePt: 'Hebreus', testament: 'NT', chapters: 13 },
  { code: 'JAS', order: 59, namePt: 'Tiago', testament: 'NT', chapters: 5 },
  { code: '1PE', order: 60, namePt: '1 Pedro', testament: 'NT', chapters: 5 },
  { code: '2PE', order: 61, namePt: '2 Pedro', testament: 'NT', chapters: 3 },
  { code: '1JN', order: 62, namePt: '1 João', testament: 'NT', chapters: 5 },
  { code: '2JN', order: 63, namePt: '2 João', testament: 'NT', chapters: 1 },
  { code: '3JN', order: 64, namePt: '3 João', testament: 'NT', chapters: 1 },
  { code: 'JUD', order: 65, namePt: 'Judas', testament: 'NT', chapters: 1 },
  { code: 'REV', order: 66, namePt: 'Apocalipse', testament: 'NT', chapters: 22 },
] as const;

export const TOTAL_BIBLE_BOOKS = 66;
export const TOTAL_BIBLE_CHAPTERS = 1189;

export interface BibleProgressSummary {
  completedChapters: number;
  totalChapters: number;
  percentage: number;
  oldTestament: { completed: number; total: number; percentage: number };
  newTestament: { completed: number; total: number; percentage: number };
  completedBooks: number;
}

export function calculateBibleProgress(
  completedByBook: Record<string, readonly number[]>,
): BibleProgressSummary {
  let otCompleted = 0;
  let otTotal = 0;
  let ntCompleted = 0;
  let ntTotal = 0;
  let completedBooks = 0;

  for (const book of BIBLE_BOOKS) {
    const rawChapters = completedByBook[book.code] ?? [];
    const validChapters = new Set(
      rawChapters.filter(
        (chapter) => Number.isInteger(chapter) && chapter >= 1 && chapter <= book.chapters,
      ),
    );
    const readCount = validChapters.size;

    if (readCount === book.chapters) {
      completedBooks += 1;
    }

    if (book.testament === 'OT') {
      otTotal += book.chapters;
      otCompleted += readCount;
    } else {
      ntTotal += book.chapters;
      ntCompleted += readCount;
    }
  }

  const totalChapters = otTotal + ntTotal;
  const completedChapters = otCompleted + ntCompleted;

  return {
    completedChapters,
    totalChapters,
    percentage:
      totalChapters > 0 ? Number(((completedChapters / totalChapters) * 100).toFixed(2)) : 0,
    oldTestament: {
      completed: otCompleted,
      total: otTotal,
      percentage: otTotal > 0 ? Number(((otCompleted / otTotal) * 100).toFixed(2)) : 0,
    },
    newTestament: {
      completed: ntCompleted,
      total: ntTotal,
      percentage: ntTotal > 0 ? Number(((ntCompleted / ntTotal) * 100).toFixed(2)) : 0,
    },
    completedBooks,
  };
}
