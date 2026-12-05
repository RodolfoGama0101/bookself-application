export type Testament = 'OT' | 'NT';

export function findNextUnreadChapter(
  completed: Readonly<Record<string, readonly number[]>>,
  lastRead?: { bookCode: string; chapter: number },
) {
  const startBook = BIBLE_BOOKS.findIndex((book) => book.code === lastRead?.bookCode);
  const position = lastRead?.chapter ?? 0;
  let firstUnread: { book: BibleBook; chapter: number } | null = null;

  for (const [index, book] of BIBLE_BOOKS.entries()) {
    const read = new Set(completed[book.code]);
    for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
      if (read.has(chapter)) continue;
      const entry = { book, chapter };
      firstUnread ??= entry;
      if (index > startBook || (index === startBook && chapter > position)) return entry;
    }
  }

  return firstUnread;
}

export type BibleDivision =
  | 'Pentateuco'
  | 'Históricos'
  | 'Poéticos'
  | 'Profetas Maiores'
  | 'Profetas Menores'
  | 'Evangelhos'
  | 'Histórico'
  | 'Epístolas Paulinas'
  | 'Epístolas Gerais'
  | 'Profético';

export const BIBLE_TRANSLATION = {
  code: 'ARC',
  name: 'Almeida Revista e Corrigida',
  edition: 'SBB (2009)',
  publisher: 'Sociedade Bíblica do Brasil',
} as const;

export interface BibleBook {
  code: string;
  order: number;
  namePt: string;
  abbrPt: string;
  testament: Testament;
  division: BibleDivision;
  chapters: number;
}

export const BIBLE_DIVISIONS_BY_TESTAMENT: Record<Testament, readonly BibleDivision[]> = {
  OT: ['Pentateuco', 'Históricos', 'Poéticos', 'Profetas Maiores', 'Profetas Menores'],
  NT: ['Evangelhos', 'Histórico', 'Epístolas Paulinas', 'Epístolas Gerais', 'Profético'],
};

export const BIBLE_BOOKS: readonly BibleBook[] = [
  // Antigo Testamento (39 livros, 929 capítulos — ARC SBB 2009)
  {
    code: 'GEN',
    order: 1,
    namePt: 'Gênesis',
    abbrPt: 'Gn',
    testament: 'OT',
    division: 'Pentateuco',
    chapters: 50,
  },
  {
    code: 'EXO',
    order: 2,
    namePt: 'Êxodo',
    abbrPt: 'Êx',
    testament: 'OT',
    division: 'Pentateuco',
    chapters: 40,
  },
  {
    code: 'LEV',
    order: 3,
    namePt: 'Levítico',
    abbrPt: 'Lv',
    testament: 'OT',
    division: 'Pentateuco',
    chapters: 27,
  },
  {
    code: 'NUM',
    order: 4,
    namePt: 'Números',
    abbrPt: 'Nm',
    testament: 'OT',
    division: 'Pentateuco',
    chapters: 36,
  },
  {
    code: 'DEU',
    order: 5,
    namePt: 'Deuteronômio',
    abbrPt: 'Dt',
    testament: 'OT',
    division: 'Pentateuco',
    chapters: 34,
  },
  {
    code: 'JOS',
    order: 6,
    namePt: 'Josué',
    abbrPt: 'Js',
    testament: 'OT',
    division: 'Históricos',
    chapters: 24,
  },
  {
    code: 'JDG',
    order: 7,
    namePt: 'Juízes',
    abbrPt: 'Jz',
    testament: 'OT',
    division: 'Históricos',
    chapters: 21,
  },
  {
    code: 'RUT',
    order: 8,
    namePt: 'Rute',
    abbrPt: 'Rt',
    testament: 'OT',
    division: 'Históricos',
    chapters: 4,
  },
  {
    code: '1SA',
    order: 9,
    namePt: '1 Samuel',
    abbrPt: '1Sm',
    testament: 'OT',
    division: 'Históricos',
    chapters: 31,
  },
  {
    code: '2SA',
    order: 10,
    namePt: '2 Samuel',
    abbrPt: '2Sm',
    testament: 'OT',
    division: 'Históricos',
    chapters: 24,
  },
  {
    code: '1KI',
    order: 11,
    namePt: '1 Reis',
    abbrPt: '1Rs',
    testament: 'OT',
    division: 'Históricos',
    chapters: 22,
  },
  {
    code: '2KI',
    order: 12,
    namePt: '2 Reis',
    abbrPt: '2Rs',
    testament: 'OT',
    division: 'Históricos',
    chapters: 25,
  },
  {
    code: '1CH',
    order: 13,
    namePt: '1 Crônicas',
    abbrPt: '1Cr',
    testament: 'OT',
    division: 'Históricos',
    chapters: 29,
  },
  {
    code: '2CH',
    order: 14,
    namePt: '2 Crônicas',
    abbrPt: '2Cr',
    testament: 'OT',
    division: 'Históricos',
    chapters: 36,
  },
  {
    code: 'EZR',
    order: 15,
    namePt: 'Esdras',
    abbrPt: 'Ed',
    testament: 'OT',
    division: 'Históricos',
    chapters: 10,
  },
  {
    code: 'NEH',
    order: 16,
    namePt: 'Neemias',
    abbrPt: 'Ne',
    testament: 'OT',
    division: 'Históricos',
    chapters: 13,
  },
  {
    code: 'EST',
    order: 17,
    namePt: 'Ester',
    abbrPt: 'Et',
    testament: 'OT',
    division: 'Históricos',
    chapters: 10,
  },
  {
    code: 'JOB',
    order: 18,
    namePt: 'Jó',
    abbrPt: 'Jó',
    testament: 'OT',
    division: 'Poéticos',
    chapters: 42,
  },
  {
    code: 'PSA',
    order: 19,
    namePt: 'Salmos',
    abbrPt: 'Sl',
    testament: 'OT',
    division: 'Poéticos',
    chapters: 150,
  },
  {
    code: 'PRO',
    order: 20,
    namePt: 'Provérbios',
    abbrPt: 'Pv',
    testament: 'OT',
    division: 'Poéticos',
    chapters: 31,
  },
  {
    code: 'ECC',
    order: 21,
    namePt: 'Eclesiastes',
    abbrPt: 'Ec',
    testament: 'OT',
    division: 'Poéticos',
    chapters: 12,
  },
  {
    code: 'SNG',
    order: 22,
    namePt: 'Cantares',
    abbrPt: 'Ct',
    testament: 'OT',
    division: 'Poéticos',
    chapters: 8,
  },
  {
    code: 'ISA',
    order: 23,
    namePt: 'Isaías',
    abbrPt: 'Is',
    testament: 'OT',
    division: 'Profetas Maiores',
    chapters: 66,
  },
  {
    code: 'JER',
    order: 24,
    namePt: 'Jeremias',
    abbrPt: 'Jr',
    testament: 'OT',
    division: 'Profetas Maiores',
    chapters: 52,
  },
  {
    code: 'LAM',
    order: 25,
    namePt: 'Lamentações',
    abbrPt: 'Lm',
    testament: 'OT',
    division: 'Profetas Maiores',
    chapters: 5,
  },
  {
    code: 'EZK',
    order: 26,
    namePt: 'Ezequiel',
    abbrPt: 'Ez',
    testament: 'OT',
    division: 'Profetas Maiores',
    chapters: 48,
  },
  {
    code: 'DAN',
    order: 27,
    namePt: 'Daniel',
    abbrPt: 'Dn',
    testament: 'OT',
    division: 'Profetas Maiores',
    chapters: 12,
  },
  {
    code: 'HOS',
    order: 28,
    namePt: 'Oséias',
    abbrPt: 'Os',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 14,
  },
  {
    code: 'JOL',
    order: 29,
    namePt: 'Joel',
    abbrPt: 'Jl',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 3,
  },
  {
    code: 'AMO',
    order: 30,
    namePt: 'Amós',
    abbrPt: 'Am',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 9,
  },
  {
    code: 'OBA',
    order: 31,
    namePt: 'Obadias',
    abbrPt: 'Ob',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 1,
  },
  {
    code: 'JON',
    order: 32,
    namePt: 'Jonas',
    abbrPt: 'Jn',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 4,
  },
  {
    code: 'MIC',
    order: 33,
    namePt: 'Miquéias',
    abbrPt: 'Mq',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 7,
  },
  {
    code: 'NAM',
    order: 34,
    namePt: 'Naum',
    abbrPt: 'Na',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 3,
  },
  {
    code: 'HAB',
    order: 35,
    namePt: 'Habacuque',
    abbrPt: 'Hc',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 3,
  },
  {
    code: 'ZEP',
    order: 36,
    namePt: 'Sofonias',
    abbrPt: 'Sf',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 3,
  },
  {
    code: 'HAG',
    order: 37,
    namePt: 'Ageu',
    abbrPt: 'Ag',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 2,
  },
  {
    code: 'ZEC',
    order: 38,
    namePt: 'Zacarias',
    abbrPt: 'Zc',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 14,
  },
  {
    code: 'MAL',
    order: 39,
    namePt: 'Malaquias',
    abbrPt: 'Ml',
    testament: 'OT',
    division: 'Profetas Menores',
    chapters: 4,
  },

  // Novo Testamento (27 livros, 260 capítulos — ARC SBB 2009)
  {
    code: 'MAT',
    order: 40,
    namePt: 'Mateus',
    abbrPt: 'Mt',
    testament: 'NT',
    division: 'Evangelhos',
    chapters: 28,
  },
  {
    code: 'MRK',
    order: 41,
    namePt: 'Marcos',
    abbrPt: 'Mc',
    testament: 'NT',
    division: 'Evangelhos',
    chapters: 16,
  },
  {
    code: 'LUK',
    order: 42,
    namePt: 'Lucas',
    abbrPt: 'Lc',
    testament: 'NT',
    division: 'Evangelhos',
    chapters: 24,
  },
  {
    code: 'JHN',
    order: 43,
    namePt: 'João',
    abbrPt: 'Jo',
    testament: 'NT',
    division: 'Evangelhos',
    chapters: 21,
  },
  {
    code: 'ACT',
    order: 44,
    namePt: 'Atos',
    abbrPt: 'At',
    testament: 'NT',
    division: 'Histórico',
    chapters: 28,
  },
  {
    code: 'ROM',
    order: 45,
    namePt: 'Romanos',
    abbrPt: 'Rm',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 16,
  },
  {
    code: '1CO',
    order: 46,
    namePt: '1 Coríntios',
    abbrPt: '1Co',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 16,
  },
  {
    code: '2CO',
    order: 47,
    namePt: '2 Coríntios',
    abbrPt: '2Co',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 13,
  },
  {
    code: 'GAL',
    order: 48,
    namePt: 'Gálatas',
    abbrPt: 'Gl',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 6,
  },
  {
    code: 'EPH',
    order: 49,
    namePt: 'Efésios',
    abbrPt: 'Ef',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 6,
  },
  {
    code: 'PHP',
    order: 50,
    namePt: 'Filipenses',
    abbrPt: 'Fp',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 4,
  },
  {
    code: 'COL',
    order: 51,
    namePt: 'Colossenses',
    abbrPt: 'Cl',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 4,
  },
  {
    code: '1TH',
    order: 52,
    namePt: '1 Tessalonicenses',
    abbrPt: '1Ts',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 5,
  },
  {
    code: '2TH',
    order: 53,
    namePt: '2 Tessalonicenses',
    abbrPt: '2Ts',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 3,
  },
  {
    code: '1TI',
    order: 54,
    namePt: '1 Timóteo',
    abbrPt: '1Tm',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 6,
  },
  {
    code: '2TI',
    order: 55,
    namePt: '2 Timóteo',
    abbrPt: '2Tm',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 4,
  },
  {
    code: 'TIT',
    order: 56,
    namePt: 'Tito',
    abbrPt: 'Tt',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 3,
  },
  {
    code: 'PHM',
    order: 57,
    namePt: 'Filemom',
    abbrPt: 'Fm',
    testament: 'NT',
    division: 'Epístolas Paulinas',
    chapters: 1,
  },
  {
    code: 'HEB',
    order: 58,
    namePt: 'Hebreus',
    abbrPt: 'Hb',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 13,
  },
  {
    code: 'JAS',
    order: 59,
    namePt: 'Tiago',
    abbrPt: 'Tg',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 5,
  },
  {
    code: '1PE',
    order: 60,
    namePt: '1 Pedro',
    abbrPt: '1Pe',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 5,
  },
  {
    code: '2PE',
    order: 61,
    namePt: '2 Pedro',
    abbrPt: '2Pe',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 3,
  },
  {
    code: '1JN',
    order: 62,
    namePt: '1 João',
    abbrPt: '1Jo',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 5,
  },
  {
    code: '2JN',
    order: 63,
    namePt: '2 João',
    abbrPt: '2Jo',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 1,
  },
  {
    code: '3JN',
    order: 64,
    namePt: '3 João',
    abbrPt: '3Jo',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 1,
  },
  {
    code: 'JUD',
    order: 65,
    namePt: 'Judas',
    abbrPt: 'Jd',
    testament: 'NT',
    division: 'Epístolas Gerais',
    chapters: 1,
  },
  {
    code: 'REV',
    order: 66,
    namePt: 'Apocalipse',
    abbrPt: 'Ap',
    testament: 'NT',
    division: 'Profético',
    chapters: 22,
  },
] as const;

export const TOTAL_BIBLE_BOOKS = 66;
export const TOTAL_BIBLE_CHAPTERS = 1189;

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function searchBibleBooks(
  query: string,
  testament: 'ALL' | Testament = 'ALL',
): readonly BibleBook[] {
  const normalizedQuery = normalizeSearchText(query);

  return BIBLE_BOOKS.filter((book) => {
    if (testament !== 'ALL' && book.testament !== testament) {
      return false;
    }
    if (!normalizedQuery) {
      return true;
    }

    return (
      normalizeSearchText(book.namePt).includes(normalizedQuery) ||
      normalizeSearchText(book.abbrPt).includes(normalizedQuery) ||
      normalizeSearchText(book.code).includes(normalizedQuery) ||
      normalizeSearchText(book.division).includes(normalizedQuery)
    );
  });
}

export interface BibleDivisionGroup {
  division: BibleDivision;
  testament: Testament;
  books: BibleBook[];
}

export function groupBibleBooksByDivision(books: readonly BibleBook[]): BibleDivisionGroup[] {
  const groups: BibleDivisionGroup[] = [];
  const indexByKey = new Map<string, number>();

  for (const book of books) {
    const key = `${book.testament}:${book.division}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      groups[existingIdx]?.books.push(book);
    } else {
      indexByKey.set(key, groups.length);
      groups.push({
        division: book.division,
        testament: book.testament,
        books: [book],
      });
    }
  }

  return groups;
}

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
