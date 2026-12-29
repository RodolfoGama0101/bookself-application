import { BIBLE_BOOKS, TOTAL_BIBLE_CHAPTERS } from './bible-books.ts';
import {
  type DashboardBibleSummaryData,
  type DashboardBooksSummaryData,
  type DashboardMediaSummaryData,
  TOTAL_NEW_TESTAMENT_CHAPTERS,
  TOTAL_OLD_TESTAMENT_CHAPTERS,
} from './dashboard.ts';

export type AchievementCategory = 'bible' | 'pages' | 'books' | 'journey';
export type AchievementTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export type AchievementIcon =
  | 'book-open'
  | 'scroll'
  | 'compass'
  | 'shield'
  | 'music'
  | 'sun'
  | 'feather'
  | 'mail'
  | 'crown'
  | 'sparkles'
  | 'bookmark'
  | 'file-text'
  | 'layers'
  | 'award'
  | 'library'
  | 'book-marked'
  | 'trophy'
  | 'flame'
  | 'zap'
  | 'folder-heart'
  | 'clapperboard'
  | 'film';

export const ACHIEVEMENT_CATEGORY_LABELS: Record<AchievementCategory, string> = {
  bible: 'Bíblia',
  pages: 'Páginas',
  books: 'Livros',
  journey: 'Constância',
};

export const ACHIEVEMENT_TIER_LABELS: Record<AchievementTier, string> = {
  bronze: 'Bronze',
  silver: 'Prata',
  gold: 'Ouro',
  platinum: 'Platina',
};

export const ACHIEVEMENT_TIER_POINTS: Record<AchievementTier, number> = {
  bronze: 10,
  silver: 25,
  gold: 50,
  platinum: 100,
};

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  flavorText: string;
  category: AchievementCategory;
  tier: AchievementTier;
  points: number;
  icon: AchievementIcon;
  current: number;
  target: number;
  unit: string;
  percentage: number;
  unlocked: boolean;
  progressLabel: string;
}

export interface ReaderRank {
  level: number;
  title: string;
  currentPoints: number;
  nextLevelPoints: number | null;
  progressPercentage: number;
  nextTitle: string | null;
}

export interface AchievementsStats {
  bibleChaptersRead: number;
  bibleTotalChapters: number;
  bibleCompletedBooks: number;
  bibleCurrentStreakDays: number;
  bibleLongestStreakDays: number;
  pagesReadTotal: number;
  booksCompleted: number;
  booksTotal: number;
  mediaCompleted: number;
  mediaTotal: number;
  collectionsCount: number;
}

export interface AchievementsOverview {
  rank: ReaderRank;
  unlockedCount: number;
  totalCount: number;
  totalPoints: number;
  maxPoints: number;
  stats: AchievementsStats;
  nextUp: AchievementItem[];
  items: AchievementItem[];
  byCategory: Record<AchievementCategory, { unlocked: number; total: number }>;
}

const RANK_THRESHOLDS: ReadonlyArray<{ level: number; minPoints: number; title: string }> = [
  { level: 1, minPoints: 0, title: 'Leitor Iniciante' },
  { level: 2, minPoints: 40, title: 'Explorador de Páginas' },
  { level: 3, minPoints: 100, title: 'Peregrino da Leitura' },
  { level: 4, minPoints: 200, title: 'Guardião da Estante' },
  { level: 5, minPoints: 350, title: 'Escriba Dedicado' },
  { level: 6, minPoints: 550, title: 'Mestre Bibliófilo' },
  { level: 7, minPoints: 800, title: 'Lenda da Biblioteca' },
];

const BOOK_CHAPTER_LIMITS = new Map(BIBLE_BOOKS.map((book) => [book.code, book.chapters]));

function codesForDivision(
  testament: 'OT' | 'NT',
  division: (typeof BIBLE_BOOKS)[number]['division'],
): string[] {
  return BIBLE_BOOKS.filter((b) => b.testament === testament && b.division === division).map(
    (b) => b.code,
  );
}

const PENTATEUCH_CODES = codesForDivision('OT', 'Pentateuco');
const PSALMS_CODES = ['PSA'];
const GOSPELS_CODES = codesForDivision('NT', 'Evangelhos');
const WISDOM_CODES = codesForDivision('OT', 'Poéticos');
const PAULINE_CODES = codesForDivision('NT', 'Epístolas Paulinas');

function sumTotalChaptersForCodes(codes: readonly string[]): number {
  return codes.reduce((sum, code) => sum + (BOOK_CHAPTER_LIMITS.get(code) ?? 0), 0);
}

const PENTATEUCH_TOTAL = sumTotalChaptersForCodes(PENTATEUCH_CODES);
const PSALMS_TOTAL = sumTotalChaptersForCodes(PSALMS_CODES);
const GOSPELS_TOTAL = sumTotalChaptersForCodes(GOSPELS_CODES);
const WISDOM_TOTAL = sumTotalChaptersForCodes(WISDOM_CODES);
const PAULINE_TOTAL = sumTotalChaptersForCodes(PAULINE_CODES);

function formatNumberPt(value: number): string {
  return Math.max(0, Math.trunc(value)).toLocaleString('pt-BR');
}

function makeBadge(input: {
  id: string;
  title: string;
  description: string;
  flavorText: string;
  category: AchievementCategory;
  tier: AchievementTier;
  icon: AchievementIcon;
  current: number;
  target: number;
  unit: string;
}): AchievementItem {
  const safeTarget = Math.max(1, Math.trunc(input.target));
  const safeCurrent = Math.max(0, Math.trunc(input.current));
  const unlocked = safeCurrent >= safeTarget;
  const clamped = Math.min(safeCurrent, safeTarget);
  const percentage = unlocked ? 100 : Math.min(99, Math.round((clamped / safeTarget) * 100));
  const points = ACHIEVEMENT_TIER_POINTS[input.tier];

  return {
    id: input.id,
    title: input.title,
    description: input.description,
    flavorText: input.flavorText,
    category: input.category,
    tier: input.tier,
    points,
    icon: input.icon,
    current: safeCurrent,
    target: safeTarget,
    unit: input.unit,
    percentage,
    unlocked,
    progressLabel: unlocked
      ? 'Conquistado'
      : `${formatNumberPt(clamped)}/${formatNumberPt(safeTarget)} ${input.unit}`,
  };
}

function mergeBibleBookCounts(
  summaryCounts: Readonly<Record<string, number>> | null | undefined,
  completedChapters: Readonly<Record<string, readonly number[]>> | null | undefined,
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const book of BIBLE_BOOKS) {
    const fromSummary = Math.max(0, Math.trunc(summaryCounts?.[book.code] ?? 0));
    const rawList = completedChapters?.[book.code] ?? [];
    const fromPlan = new Set(
      rawList.filter((ch) => Number.isInteger(ch) && ch >= 1 && ch <= book.chapters),
    ).size;
    merged[book.code] = Math.min(book.chapters, Math.max(fromSummary, fromPlan));
  }
  return merged;
}

function sumReadForCodes(
  counts: Readonly<Record<string, number>>,
  codes: readonly string[],
): number {
  return codes.reduce((sum, code) => sum + (counts[code] ?? 0), 0);
}

export function computeReaderRank(totalPoints: number): ReaderRank {
  const safePoints = Math.max(0, Math.trunc(totalPoints));
  let current = RANK_THRESHOLDS[0]!;
  let next: (typeof RANK_THRESHOLDS)[number] | null = null;

  for (let i = 0; i < RANK_THRESHOLDS.length; i += 1) {
    const tier = RANK_THRESHOLDS[i]!;
    if (safePoints >= tier.minPoints) {
      current = tier;
      next = RANK_THRESHOLDS[i + 1] ?? null;
    } else {
      break;
    }
  }

  if (!next) {
    return {
      level: current.level,
      title: current.title,
      currentPoints: safePoints,
      nextLevelPoints: null,
      progressPercentage: 100,
      nextTitle: null,
    };
  }

  const span = Math.max(1, next.minPoints - current.minPoints);
  const progressPercentage = Math.min(
    99,
    Math.max(0, Math.round(((safePoints - current.minPoints) / span) * 100)),
  );

  return {
    level: current.level,
    title: current.title,
    currentPoints: safePoints,
    nextLevelPoints: next.minPoints,
    progressPercentage,
    nextTitle: next.title,
  };
}

export interface DeriveAchievementsInput {
  books?: DashboardBooksSummaryData | null;
  media?: DashboardMediaSummaryData | null;
  bible?: DashboardBibleSummaryData | null;
  activePlanCompletedChapters?: Readonly<Record<string, readonly number[]>> | null;
  collectionsCount?: number;
}

export function deriveAchievements(input: DeriveAchievementsInput): AchievementsOverview {
  const mergedBookCounts = mergeBibleBookCounts(
    input.bible?.bookChapterCounts,
    input.activePlanCompletedChapters,
  );

  let derivedTotalChapters = 0;
  let derivedOtChapters = 0;
  let derivedNtChapters = 0;
  let derivedCompletedBooks = 0;

  for (const book of BIBLE_BOOKS) {
    const read = mergedBookCounts[book.code] ?? 0;
    derivedTotalChapters += read;
    if (book.testament === 'OT') derivedOtChapters += read;
    else derivedNtChapters += read;
    if (read >= book.chapters) derivedCompletedBooks += 1;
  }

  const bibleChaptersRead = Math.min(
    TOTAL_BIBLE_CHAPTERS,
    Math.max(input.bible?.chaptersRead ?? 0, derivedTotalChapters),
  );
  const otRead = Math.min(
    TOTAL_OLD_TESTAMENT_CHAPTERS,
    Math.max(input.bible?.oldTestamentChaptersRead ?? 0, derivedOtChapters),
  );
  const ntRead = Math.min(
    TOTAL_NEW_TESTAMENT_CHAPTERS,
    Math.max(input.bible?.newTestamentChaptersRead ?? 0, derivedNtChapters),
  );
  const bibleCompletedBooks = Math.max(input.bible?.completedBooks ?? 0, derivedCompletedBooks);
  const bibleCurrentStreakDays = Math.max(0, input.bible?.currentStreakDays ?? 0);
  const bibleLongestStreakDays = Math.max(
    bibleCurrentStreakDays,
    input.bible?.longestStreakDays ?? 0,
  );

  const pagesReadTotal = Math.max(0, input.books?.pagesReadTotal ?? 0);
  const booksCompleted = Math.max(0, input.books?.completed ?? 0);
  const booksTotal = Math.max(booksCompleted, input.books?.total ?? 0);
  const mediaCompleted = Math.max(0, input.media?.completed ?? 0);
  const mediaTotal = Math.max(mediaCompleted, input.media?.total ?? 0);
  const collectionsCount = Math.max(0, Math.trunc(input.collectionsCount ?? 0));

  const pentateuchRead = sumReadForCodes(mergedBookCounts, PENTATEUCH_CODES);
  const psalmsRead = sumReadForCodes(mergedBookCounts, PSALMS_CODES);
  const gospelsRead = sumReadForCodes(mergedBookCounts, GOSPELS_CODES);
  const wisdomRead = sumReadForCodes(mergedBookCounts, WISDOM_CODES);
  const paulineRead = sumReadForCodes(mergedBookCounts, PAULINE_CODES);

  const items: AchievementItem[] = [
    // Bíblia (12)
    makeBadge({
      id: 'bible-first-chapter',
      title: 'Primeira Palavra',
      description: 'Marque seu primeiro capítulo da Bíblia como lido.',
      flavorText: 'Toda grande caminhada começa com um versículo.',
      category: 'bible',
      tier: 'bronze',
      icon: 'book-open',
      current: bibleChaptersRead,
      target: 1,
      unit: 'cap.',
    }),
    makeBadge({
      id: 'bible-100-chapters',
      title: 'Peregrino da Palavra',
      description: 'Alcance 100 capítulos lidos no plano bíblico ativo.',
      flavorText: 'Centena concluída com constância.',
      category: 'bible',
      tier: 'bronze',
      icon: 'compass',
      current: bibleChaptersRead,
      target: 100,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-300-chapters',
      title: 'Sentinela das Escrituras',
      description: 'Leia 300 capítulos da Bíblia no plano ativo.',
      flavorText: 'Um quarto das Escrituras já faz parte da sua rotina.',
      category: 'bible',
      tier: 'silver',
      icon: 'scroll',
      current: bibleChaptersRead,
      target: 300,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-halfway',
      title: 'Metade da Jornada',
      description: 'Complete 595 capítulos (50% de toda a Bíblia).',
      flavorText: 'Você já atravessou metade do caminho.',
      category: 'bible',
      tier: 'gold',
      icon: 'sun',
      current: bibleChaptersRead,
      target: 595,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-complete',
      title: 'Bíblia Completa',
      description: 'Leia todos os 1.189 capítulos de Gênesis a Apocalipse.',
      flavorText: 'Uma conquista inesquecível de disciplina e fé.',
      category: 'bible',
      tier: 'platinum',
      icon: 'crown',
      current: bibleChaptersRead,
      target: TOTAL_BIBLE_CHAPTERS,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-pentateuch',
      title: 'Guardião do Pentateuco',
      description: 'Conclua Gênesis, Êxodo, Levítico, Números e Deuteronômio.',
      flavorText: 'Os cinco livros da Lei foram concluídos.',
      category: 'bible',
      tier: 'silver',
      icon: 'shield',
      current: pentateuchRead,
      target: PENTATEUCH_TOTAL,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-psalms',
      title: 'Coração dos Salmos',
      description: 'Leia todos os 150 Salmos.',
      flavorText: 'Louvores, orações e poesia em cada estação.',
      category: 'bible',
      tier: 'silver',
      icon: 'music',
      current: psalmsRead,
      target: PSALMS_TOTAL,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-gospels',
      title: 'Testemunha dos Evangelhos',
      description: 'Leia Mateus, Marcos, Lucas e João por completo.',
      flavorText: 'A vida e os ensinamentos de Jesus percorridos de ponta a ponta.',
      category: 'bible',
      tier: 'silver',
      icon: 'sparkles',
      current: gospelsRead,
      target: GOSPELS_TOTAL,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-wisdom',
      title: 'Sabedoria & Poesia',
      description: 'Conclua Jó, Salmos, Provérbios, Eclesiastes e Cantares.',
      flavorText: 'Cinco tesouros de sabedoria poética concluídos.',
      category: 'bible',
      tier: 'gold',
      icon: 'feather',
      current: wisdomRead,
      target: WISDOM_TOTAL,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-pauline',
      title: 'Cartas de Paulo',
      description: 'Leia todas as 13 epístolas paulinas, de Romanos a Filemom.',
      flavorText: 'Doze igrejas e cartas pastorais revisitadas.',
      category: 'bible',
      tier: 'gold',
      icon: 'mail',
      current: paulineRead,
      target: PAULINE_TOTAL,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-nt',
      title: 'Novo Testamento Completo',
      description: 'Leia todos os 260 capítulos do Novo Testamento.',
      flavorText: 'De Mateus a Apocalipse, uma grande etapa cumprida.',
      category: 'bible',
      tier: 'gold',
      icon: 'sun',
      current: ntRead,
      target: TOTAL_NEW_TESTAMENT_CHAPTERS,
      unit: 'caps.',
    }),
    makeBadge({
      id: 'bible-ot',
      title: 'Antigo Testamento Completo',
      description: 'Leia todos os 929 capítulos do Antigo Testamento.',
      flavorText: 'Os 39 livros da Antiga Aliança concluídos.',
      category: 'bible',
      tier: 'platinum',
      icon: 'crown',
      current: otRead,
      target: TOTAL_OLD_TESTAMENT_CHAPTERS,
      unit: 'caps.',
    }),

    // Páginas Lidas (5)
    makeBadge({
      id: 'pages-100',
      title: 'Primeiras Páginas',
      description: 'Some 100 páginas lidas nos livros da sua estante.',
      flavorText: 'O hábito começa uma página de cada vez.',
      category: 'pages',
      tier: 'bronze',
      icon: 'file-text',
      current: pagesReadTotal,
      target: 100,
      unit: 'págs.',
    }),
    makeBadge({
      id: 'pages-500',
      title: 'Virador de Páginas',
      description: 'Alcance 500 páginas lidas na estante.',
      flavorText: 'Quinhentas páginas de histórias e ideias.',
      category: 'pages',
      tier: 'bronze',
      icon: 'bookmark',
      current: pagesReadTotal,
      target: 500,
      unit: 'págs.',
    }),
    makeBadge({
      id: 'pages-1000',
      title: 'Clube das Mil Páginas',
      description: 'Alcance a marca de 1.000 páginas lidas.',
      flavorText: 'Seu primeiro milhar registrado na biblioteca.',
      category: 'pages',
      tier: 'silver',
      icon: 'layers',
      current: pagesReadTotal,
      target: 1000,
      unit: 'págs.',
    }),
    makeBadge({
      id: 'pages-5000',
      title: 'Maratonista Literário',
      description: 'Alcance 5.000 páginas lidas na estante.',
      flavorText: 'Cinco milhares de páginas vividas com dedicação.',
      category: 'pages',
      tier: 'gold',
      icon: 'award',
      current: pagesReadTotal,
      target: 5000,
      unit: 'págs.',
    }),
    makeBadge({
      id: 'pages-10000',
      title: 'Biblioteca Viva',
      description: 'Atinja o marco histórico de 10.000 páginas lidas.',
      flavorText: 'Uma verdadeira coleção de conhecimento acumulado.',
      category: 'pages',
      tier: 'platinum',
      icon: 'trophy',
      current: pagesReadTotal,
      target: 10000,
      unit: 'págs.',
    }),

    // Quantidade de Livros (5)
    makeBadge({
      id: 'books-1',
      title: 'Primeiro Livro Concluído',
      description: 'Termine a leitura de 1 livro na sua estante.',
      flavorText: 'A primeira capa fechada com sentimento de missão cumprida.',
      category: 'books',
      tier: 'bronze',
      icon: 'book-marked',
      current: booksCompleted,
      target: 1,
      unit: 'livro',
    }),
    makeBadge({
      id: 'books-5',
      title: 'Leitor Assíduo',
      description: 'Conclua 5 livros na sua estante.',
      flavorText: 'Cinco mundos explorados do começo ao fim.',
      category: 'books',
      tier: 'bronze',
      icon: 'library',
      current: booksCompleted,
      target: 5,
      unit: 'livros',
    }),
    makeBadge({
      id: 'books-12',
      title: 'Um Livro por Mês',
      description: 'Chegue a 12 livros concluídos.',
      flavorText: 'Um ano inteiro de boas leituras representado aqui.',
      category: 'books',
      tier: 'silver',
      icon: 'award',
      current: booksCompleted,
      target: 12,
      unit: 'livros',
    }),
    makeBadge({
      id: 'books-25',
      title: 'Bibliófilo',
      description: 'Complete 25 livros na sua estante.',
      flavorText: 'Um quarto de centena de livros finalizados.',
      category: 'books',
      tier: 'gold',
      icon: 'crown',
      current: booksCompleted,
      target: 25,
      unit: 'livros',
    }),
    makeBadge({
      id: 'books-50',
      title: 'Curador de Clássicos',
      description: 'Alcance 50 livros concluídos na biblioteca.',
      flavorText: 'Meio centenário de obras lidas e guardadas na memória.',
      category: 'books',
      tier: 'platinum',
      icon: 'trophy',
      current: booksCompleted,
      target: 50,
      unit: 'livros',
    }),

    // Constância & Cultura (6)
    makeBadge({
      id: 'streak-7',
      title: 'Chama Acesa',
      description: 'Mantenha 7 dias seguidos de leitura bíblica.',
      flavorText: 'Uma semana inteira de constância.',
      category: 'journey',
      tier: 'bronze',
      icon: 'flame',
      current: bibleLongestStreakDays,
      target: 7,
      unit: 'dias',
    }),
    makeBadge({
      id: 'streak-21',
      title: 'Hábito Inabalável',
      description: 'Mantenha 21 dias seguidos de leitura bíblica.',
      flavorText: 'Três semanas transformadas em rotina.',
      category: 'journey',
      tier: 'silver',
      icon: 'zap',
      current: bibleLongestStreakDays,
      target: 21,
      unit: 'dias',
    }),
    makeBadge({
      id: 'streak-60',
      title: 'Constância de Ferro',
      description: 'Alcance 60 dias seguidos de leitura bíblica.',
      flavorText: 'Dois meses ininterruptos de leitura fiel.',
      category: 'journey',
      tier: 'gold',
      icon: 'flame',
      current: bibleLongestStreakDays,
      target: 60,
      unit: 'dias',
    }),
    makeBadge({
      id: 'collections-1',
      title: 'Organizador de Estantes',
      description: 'Crie pelo menos 1 coleção personalizada.',
      flavorText: 'Sua biblioteca agora tem curadoria própria.',
      category: 'journey',
      tier: 'bronze',
      icon: 'folder-heart',
      current: collectionsCount,
      target: 1,
      unit: 'coleção',
    }),
    makeBadge({
      id: 'multimedia-curator',
      title: 'Curador Multi-mídia',
      description: 'Tenha ao menos 1 livro e 1 filme ou série cadastrados.',
      flavorText: 'Livros, cinema e séries em um só acervo.',
      category: 'journey',
      tier: 'bronze',
      icon: 'clapperboard',
      current: (booksTotal > 0 ? 1 : 0) + (mediaTotal > 0 ? 1 : 0),
      target: 2,
      unit: 'tipos',
    }),
    makeBadge({
      id: 'media-10',
      title: 'Cinéfilo & Maratonista',
      description: 'Conclua 10 filmes ou séries na sua lista.',
      flavorText: 'Dez histórias assistidas até os créditos finais.',
      category: 'journey',
      tier: 'silver',
      icon: 'film',
      current: mediaCompleted,
      target: 10,
      unit: 'mídias',
    }),
  ];

  const byCategory: Record<AchievementCategory, { unlocked: number; total: number }> = {
    bible: { unlocked: 0, total: 0 },
    pages: { unlocked: 0, total: 0 },
    books: { unlocked: 0, total: 0 },
    journey: { unlocked: 0, total: 0 },
  };

  let unlockedCount = 0;
  let totalPoints = 0;
  let maxPoints = 0;

  for (const item of items) {
    byCategory[item.category].total += 1;
    maxPoints += item.points;
    if (item.unlocked) {
      unlockedCount += 1;
      totalPoints += item.points;
      byCategory[item.category].unlocked += 1;
    }
  }

  const locked = items.filter((item) => !item.unlocked);
  const withProgress = locked
    .filter((item) => item.percentage > 0)
    .sort((a, b) => b.percentage - a.percentage || a.points - b.points);
  const fallbackStarters = locked
    .filter((item) => item.tier === 'bronze')
    .sort((a, b) => a.target - b.target);
  const nextUp = (withProgress.length > 0 ? withProgress : fallbackStarters).slice(0, 3);

  return {
    rank: computeReaderRank(totalPoints),
    unlockedCount,
    totalCount: items.length,
    totalPoints,
    maxPoints,
    stats: {
      bibleChaptersRead,
      bibleTotalChapters: TOTAL_BIBLE_CHAPTERS,
      bibleCompletedBooks,
      bibleCurrentStreakDays,
      bibleLongestStreakDays,
      pagesReadTotal,
      booksCompleted,
      booksTotal,
      mediaCompleted,
      mediaTotal,
      collectionsCount,
    },
    nextUp,
    items,
    byCategory,
  };
}
