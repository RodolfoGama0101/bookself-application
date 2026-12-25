import { BIBLE_BOOKS, type BibleBook, TOTAL_BIBLE_CHAPTERS } from './bible-books.ts';
import { formatUtcCivilDateIso } from './civil-date.ts';
import type {
  BibleCatchUpPolicy,
  BiblePlanSchedule,
  BiblePlanType,
  BibleReadingFrequency,
} from './schemas.ts';

export interface BibleChapterRef {
  book: BibleBook;
  bookCode: string;
  chapter: number;
  orderIndex: number;
}

export interface BibleReadingBatchGroup {
  book: BibleBook;
  bookCode: string;
  chapters: number[];
}

export type BibleGuidanceStatus =
  'completed' | 'free' | 'paused' | 'scheduled' | 'done_today' | 'on_track' | 'ahead' | 'behind';

export interface BibleUpcomingDay {
  date: string;
  groups: BibleReadingBatchGroup[];
  summaryLabel: string;
  chapterCount: number;
}

export interface BibleReadingGuidance {
  planType: BiblePlanType;
  status: BibleGuidanceStatus;
  schedule: BiblePlanSchedule;
  nextChapter: BibleChapterRef | null;
  todayChapters: BibleChapterRef[];
  todayGroups: BibleReadingBatchGroup[];
  todaySummaryLabel: string | null;
  todayTargetCount: number;
  behindChapters: number;
  aheadChapters: number;
  remainingChapters: number;
  estimatedEndDate: string | null;
  originalEndDate: string | null;
  upcomingDays: BibleUpcomingDay[];
}

export const BIBLE_PLAN_TYPE_LABELS: Record<BiblePlanType, string> = {
  sequential: 'Sequencial',
  chronological: 'Cronológico',
  free: 'Livre',
};

export const BIBLE_FREQUENCY_LABELS: Record<BibleReadingFrequency, string> = {
  daily: 'Todos os dias',
  weekdays: 'Segunda a sexta',
  weekends: 'Fins de semana',
  custom: 'Dias específicos',
};

export const BIBLE_CATCH_UP_LABELS: Record<BibleCatchUpPolicy, string> = {
  recalculate: 'Recalcular ritmo a partir de hoje',
  keep_schedule: 'Acumular atraso para manter data final',
};

export const BIBLE_WEEKDAY_OPTIONS = [
  { day: 0, short: 'Dom', label: 'Domingo' },
  { day: 1, short: 'Seg', label: 'Segunda' },
  { day: 2, short: 'Ter', label: 'Terça' },
  { day: 3, short: 'Qua', label: 'Quarta' },
  { day: 4, short: 'Qui', label: 'Quinta' },
  { day: 5, short: 'Sex', label: 'Sexta' },
  { day: 6, short: 'Sáb', label: 'Sábado' },
] as const;

const MAX_DAILY_BATCH = 30;
const MS_PER_DAY = 86_400_000;

interface ChronologicalSegment {
  bookCode: string;
  from: number;
  to: number;
}

/**
 * Canonical chronological Bible reading order covering all 66 ARC books (1,189 chapters).
 * Interleaves Job with Genesis 12, Psalms/Proverbs/Ecclesiastes/Song with the Kingdom,
 * Prophets with Kings/Chronicles, and Acts with the Epistles.
 */
export const CHRONOLOGICAL_BIBLE_SEGMENTS: readonly ChronologicalSegment[] = [
  // Patriarcas
  { bookCode: 'GEN', from: 1, to: 11 },
  { bookCode: 'JOB', from: 1, to: 42 },
  { bookCode: 'GEN', from: 12, to: 50 },
  // Êxodo e Deserto
  { bookCode: 'EXO', from: 1, to: 40 },
  { bookCode: 'LEV', from: 1, to: 27 },
  { bookCode: 'NUM', from: 1, to: 36 },
  { bookCode: 'PSA', from: 90, to: 90 },
  { bookCode: 'DEU', from: 1, to: 34 },
  // Conquista e Juízes
  { bookCode: 'JOS', from: 1, to: 24 },
  { bookCode: 'JDG', from: 1, to: 21 },
  { bookCode: 'RUT', from: 1, to: 4 },
  // Reino Unido
  { bookCode: '1SA', from: 1, to: 31 },
  { bookCode: '1CH', from: 1, to: 10 },
  { bookCode: '2SA', from: 1, to: 24 },
  { bookCode: '1CH', from: 11, to: 29 },
  { bookCode: 'PSA', from: 1, to: 89 },
  { bookCode: 'PSA', from: 91, to: 150 },
  { bookCode: '1KI', from: 1, to: 11 },
  { bookCode: '2CH', from: 1, to: 9 },
  { bookCode: 'SNG', from: 1, to: 8 },
  { bookCode: 'PRO', from: 1, to: 31 },
  { bookCode: 'ECC', from: 1, to: 12 },
  // Reino Dividido e Profetas Pré-Exílio
  { bookCode: '1KI', from: 12, to: 22 },
  { bookCode: '2CH', from: 10, to: 20 },
  { bookCode: 'OBA', from: 1, to: 1 },
  { bookCode: 'JOL', from: 1, to: 3 },
  { bookCode: '2KI', from: 1, to: 14 },
  { bookCode: '2CH', from: 21, to: 25 },
  { bookCode: 'JON', from: 1, to: 4 },
  { bookCode: 'AMO', from: 1, to: 9 },
  { bookCode: 'HOS', from: 1, to: 14 },
  { bookCode: '2KI', from: 15, to: 17 },
  { bookCode: '2CH', from: 26, to: 28 },
  { bookCode: 'ISA', from: 1, to: 66 },
  { bookCode: 'MIC', from: 1, to: 7 },
  { bookCode: '2KI', from: 18, to: 21 },
  { bookCode: '2CH', from: 29, to: 33 },
  { bookCode: 'NAM', from: 1, to: 3 },
  { bookCode: 'ZEP', from: 1, to: 3 },
  { bookCode: '2KI', from: 22, to: 25 },
  { bookCode: '2CH', from: 34, to: 36 },
  { bookCode: 'HAB', from: 1, to: 3 },
  { bookCode: 'JER', from: 1, to: 52 },
  { bookCode: 'LAM', from: 1, to: 5 },
  // Exílio
  { bookCode: 'EZK', from: 1, to: 48 },
  { bookCode: 'DAN', from: 1, to: 12 },
  // Retorno e Pós-Exílio
  { bookCode: 'EZR', from: 1, to: 6 },
  { bookCode: 'HAG', from: 1, to: 2 },
  { bookCode: 'ZEC', from: 1, to: 14 },
  { bookCode: 'EST', from: 1, to: 10 },
  { bookCode: 'EZR', from: 7, to: 10 },
  { bookCode: 'NEH', from: 1, to: 13 },
  { bookCode: 'MAL', from: 1, to: 4 },
  // Novo Testamento
  { bookCode: 'LUK', from: 1, to: 24 },
  { bookCode: 'MAT', from: 1, to: 28 },
  { bookCode: 'MRK', from: 1, to: 16 },
  { bookCode: 'JHN', from: 1, to: 21 },
  { bookCode: 'ACT', from: 1, to: 14 },
  { bookCode: 'JAS', from: 1, to: 5 },
  { bookCode: 'GAL', from: 1, to: 6 },
  { bookCode: 'ACT', from: 15, to: 18 },
  { bookCode: '1TH', from: 1, to: 5 },
  { bookCode: '2TH', from: 1, to: 3 },
  { bookCode: 'ACT', from: 19, to: 20 },
  { bookCode: '1CO', from: 1, to: 16 },
  { bookCode: '2CO', from: 1, to: 13 },
  { bookCode: 'ROM', from: 1, to: 16 },
  { bookCode: 'ACT', from: 21, to: 28 },
  { bookCode: 'EPH', from: 1, to: 6 },
  { bookCode: 'PHP', from: 1, to: 4 },
  { bookCode: 'COL', from: 1, to: 4 },
  { bookCode: 'PHM', from: 1, to: 1 },
  { bookCode: '1TI', from: 1, to: 6 },
  { bookCode: 'TIT', from: 1, to: 3 },
  { bookCode: '1PE', from: 1, to: 5 },
  { bookCode: '2TI', from: 1, to: 4 },
  { bookCode: '2PE', from: 1, to: 3 },
  { bookCode: 'HEB', from: 1, to: 13 },
  { bookCode: 'JUD', from: 1, to: 1 },
  { bookCode: '1JN', from: 1, to: 5 },
  { bookCode: '2JN', from: 1, to: 1 },
  { bookCode: '3JN', from: 1, to: 1 },
  { bookCode: 'REV', from: 1, to: 22 },
];

const BOOK_BY_CODE = new Map(BIBLE_BOOKS.map((book) => [book.code, book]));

const SEQUENTIAL_SEQUENCE: readonly BibleChapterRef[] = (() => {
  const list: BibleChapterRef[] = [];
  for (const book of BIBLE_BOOKS) {
    for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
      list.push({
        book,
        bookCode: book.code,
        chapter,
        orderIndex: list.length,
      });
    }
  }
  return list;
})();

const CHRONOLOGICAL_SEQUENCE: readonly BibleChapterRef[] = (() => {
  const list: BibleChapterRef[] = [];
  for (const segment of CHRONOLOGICAL_BIBLE_SEGMENTS) {
    const book = BOOK_BY_CODE.get(segment.bookCode);
    if (!book) continue;
    for (let chapter = segment.from; chapter <= segment.to; chapter += 1) {
      list.push({
        book,
        bookCode: book.code,
        chapter,
        orderIndex: list.length,
      });
    }
  }
  return list;
})();

export function getBiblePlanSequence(planType: BiblePlanType): readonly BibleChapterRef[] {
  return planType === 'chronological' ? CHRONOLOGICAL_SEQUENCE : SEQUENTIAL_SEQUENCE;
}

function buildReadChapterSets(
  completed: Readonly<Record<string, readonly number[]>>,
): Map<string, Set<number>> {
  const map = new Map<string, Set<number>>();
  for (const [bookCode, chapters] of Object.entries(completed)) {
    if (chapters.length > 0) {
      map.set(bookCode, new Set(chapters));
    }
  }
  return map;
}

function findNextUnreadChaptersFromPosition(
  completed: Readonly<Record<string, readonly number[]>>,
  planType: BiblePlanType,
  count: number,
  lastRead?: { bookCode: string; chapter: number } | null,
): BibleChapterRef[] {
  if (count <= 0) return [];
  const sequence = getBiblePlanSequence(planType);
  const readMap = buildReadChapterSets(completed);

  const startPos = lastRead
    ? sequence.findIndex(
        (entry) => entry.bookCode === lastRead.bookCode && entry.chapter === lastRead.chapter,
      )
    : -1;

  const afterPosition: BibleChapterRef[] = [];
  const beforePosition: BibleChapterRef[] = [];

  for (let i = 0; i < sequence.length; i += 1) {
    const entry = sequence[i];
    if (!entry) continue;
    if (readMap.get(entry.bookCode)?.has(entry.chapter)) continue;
    if (i > startPos) {
      afterPosition.push(entry);
      if (afterPosition.length >= count) {
        return afterPosition;
      }
    } else {
      beforePosition.push(entry);
    }
  }

  return [...afterPosition, ...beforePosition].slice(0, count);
}

export function findNextUnreadChapterForPlan(
  completed: Readonly<Record<string, readonly number[]>>,
  planType: BiblePlanType = 'sequential',
  lastRead?: { bookCode: string; chapter: number } | null,
): BibleChapterRef | null {
  return findNextUnreadChaptersFromPosition(completed, planType, 1, lastRead)[0] ?? null;
}

function parseCivilDateUtc(dateIso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return dt.getTime();
}

function formatCivilDateUtc(timestampMs: number): string {
  return formatUtcCivilDateIso(new Date(timestampMs));
}

function addDaysCivil(dateIso: string, days: number): string {
  const ms = parseCivilDateUtc(dateIso);
  if (ms === null) return dateIso;
  return formatCivilDateUtc(ms + days * MS_PER_DAY);
}

function diffCivilDays(fromDateIso: string, toDateIso: string): number {
  const fromMs = parseCivilDateUtc(fromDateIso);
  const toMs = parseCivilDateUtc(toDateIso);
  if (fromMs === null || toMs === null) return 0;
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function getActiveDaysOfWeek(
  frequency: BibleReadingFrequency,
  daysOfWeek?: readonly number[],
): number[] {
  switch (frequency) {
    case 'daily':
      return [0, 1, 2, 3, 4, 5, 6];
    case 'weekdays':
      return [1, 2, 3, 4, 5];
    case 'weekends':
      return [0, 6];
    case 'custom': {
      const valid = Array.from(
        new Set((daysOfWeek ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ).sort((a, b) => a - b);
      return valid.length > 0 ? valid : [0, 1, 2, 3, 4, 5, 6];
    }
  }
}

export function isScheduledReadingDay(dateIso: string, schedule: BiblePlanSchedule): boolean {
  const ms = parseCivilDateUtc(dateIso);
  if (ms === null) return false;
  const weekday = new Date(ms).getUTCDay();
  return getActiveDaysOfWeek(schedule.frequency, schedule.daysOfWeek).includes(weekday);
}

export function countScheduledReadingDays(
  fromDateIso: string,
  toDateIso: string,
  schedule: BiblePlanSchedule,
): number {
  const fromMs = parseCivilDateUtc(fromDateIso);
  const toMs = parseCivilDateUtc(toDateIso);
  if (fromMs === null || toMs === null || toMs < fromMs) return 0;

  const activeSet = new Set(getActiveDaysOfWeek(schedule.frequency, schedule.daysOfWeek));
  const totalDays = Math.round((toMs - fromMs) / MS_PER_DAY) + 1;
  const fullWeeks = Math.floor(totalDays / 7);
  const remainder = totalDays % 7;

  let count = fullWeeks * activeSet.size;
  const startDow = new Date(fromMs).getUTCDay();
  for (let i = 0; i < remainder; i += 1) {
    if (activeSet.has((startDow + i) % 7)) {
      count += 1;
    }
  }
  return count;
}

export function projectCompletionDate(
  startDateIso: string,
  chaptersNeeded: number,
  schedule: BiblePlanSchedule,
): string | null {
  if (chaptersNeeded <= 0) return startDateIso;
  const startMs = parseCivilDateUtc(startDateIso);
  if (startMs === null) return null;

  const activeSet = new Set(getActiveDaysOfWeek(schedule.frequency, schedule.daysOfWeek));
  const pace = Math.max(1, schedule.chaptersPerDay);
  const readingDaysNeeded = Math.ceil(chaptersNeeded / pace);

  const fullWeeks = Math.floor((readingDaysNeeded - 1) / activeSet.size);
  let remainingReadingDays = readingDaysNeeded - fullWeeks * activeSet.size;
  let cursorMs = startMs + fullWeeks * 7 * MS_PER_DAY;

  for (let guard = 0; guard < 14; guard += 1) {
    const dow = new Date(cursorMs).getUTCDay();
    if (activeSet.has(dow)) {
      remainingReadingDays -= 1;
      if (remainingReadingDays === 0) {
        return formatCivilDateUtc(cursorMs);
      }
    }
    cursorMs += MS_PER_DAY;
  }

  return formatCivilDateUtc(cursorMs);
}

export function resolveBiblePlanSchedule(
  plan: { planType: BiblePlanType; startedAt: string; schedule?: BiblePlanSchedule | null },
  todayIso: string,
): BiblePlanSchedule {
  if (plan.schedule) {
    return {
      ...plan.schedule,
      ...(plan.schedule.frequency === 'custom'
        ? { daysOfWeek: getActiveDaysOfWeek('custom', plan.schedule.daysOfWeek) }
        : {}),
      pausedAt: plan.schedule.pausedAt ?? null,
    };
  }
  const fallbackStart = /^\d{4}-\d{2}-\d{2}/.test(plan.startedAt)
    ? plan.startedAt.slice(0, 10)
    : todayIso;
  return {
    startDate: fallbackStart,
    chaptersPerDay: 3,
    frequency: 'daily',
    catchUpPolicy: 'recalculate',
    pausedAt: null,
  };
}

export function shiftScheduleForResume(
  schedule: BiblePlanSchedule,
  todayIso: string,
): BiblePlanSchedule {
  const pausedAt = schedule.pausedAt;
  let nextStartDate = schedule.startDate;
  if (pausedAt) {
    const pausedDays = diffCivilDays(pausedAt, todayIso);
    if (pausedDays > 0) {
      nextStartDate = addDaysCivil(schedule.startDate, pausedDays);
    }
  }
  const { daysOfWeek, ...rest } = schedule;
  return {
    ...rest,
    ...(schedule.frequency === 'custom' && daysOfWeek ? { daysOfWeek: [...daysOfWeek] } : {}),
    startDate: nextStartDate,
    pausedAt: null,
  };
}

export function realignScheduleToToday(
  schedule: BiblePlanSchedule,
  completedCount: number,
  todayIso: string,
): BiblePlanSchedule {
  const pace = Math.max(1, schedule.chaptersPerDay);
  const completedReadingDays = Math.floor(Math.max(0, completedCount) / pace);
  const activeSet = new Set(getActiveDaysOfWeek(schedule.frequency, schedule.daysOfWeek));

  let startDate = todayIso;
  if (completedReadingDays > 0) {
    const fullWeeks = Math.floor(completedReadingDays / activeSet.size);
    let remaining = completedReadingDays - fullWeeks * activeSet.size;
    let cursorMs = (parseCivilDateUtc(todayIso) ?? Date.now()) - fullWeeks * 7 * MS_PER_DAY;
    while (remaining > 0) {
      cursorMs -= MS_PER_DAY;
      const dow = new Date(cursorMs).getUTCDay();
      if (activeSet.has(dow)) {
        remaining -= 1;
      }
    }
    startDate = formatCivilDateUtc(cursorMs);
  }

  const { daysOfWeek, ...rest } = schedule;
  return {
    ...rest,
    ...(schedule.frequency === 'custom' && daysOfWeek ? { daysOfWeek: [...daysOfWeek] } : {}),
    startDate,
    pausedAt: null,
  };
}

export function groupBibleChaptersForBatch(
  chapters: readonly BibleChapterRef[],
): BibleReadingBatchGroup[] {
  const groups: BibleReadingBatchGroup[] = [];
  for (const entry of chapters) {
    const last = groups[groups.length - 1];
    if (last && last.bookCode === entry.bookCode) {
      last.chapters.push(entry.chapter);
    } else {
      groups.push({
        book: entry.book,
        bookCode: entry.bookCode,
        chapters: [entry.chapter],
      });
    }
  }
  return groups;
}

function formatChapterRanges(chapters: readonly number[]): string {
  if (chapters.length === 0) return '';
  const sorted = [...chapters];
  const ranges: string[] = [];
  let start = sorted[0] ?? 0;
  let prev = start;
  for (let i = 1; i < sorted.length; i += 1) {
    const cur = sorted[i] ?? 0;
    if (cur === prev + 1) {
      prev = cur;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
      start = cur;
      prev = cur;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`);
  return ranges.join(', ');
}

export function formatBibleReadingBatchLabel(groups: readonly BibleReadingBatchGroup[]): string {
  return groups
    .map((group) => `${group.book.namePt} ${formatChapterRanges(group.chapters)}`)
    .join(' · ');
}

export function formatShortCivilDatePt(dateIso: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!parts) return dateIso;
  return `${parts[3]}/${parts[2]}`;
}

export function buildBibleReadingGuidance(
  plan: {
    planType: BiblePlanType;
    status: string;
    completedCount: number;
    completedChapters: Readonly<Record<string, readonly number[]>>;
    lastRead?: { bookCode: string; chapter: number } | null;
    startedAt: string;
    finishedAt?: string | null;
    schedule?: BiblePlanSchedule | null;
  },
  todayIso: string,
  options?: { todayReadCount?: number },
): BibleReadingGuidance {
  const schedule = resolveBiblePlanSchedule(plan, todayIso);
  const completedCount = Math.min(TOTAL_BIBLE_CHAPTERS, Math.max(0, plan.completedCount));
  const remainingChapters = Math.max(0, TOTAL_BIBLE_CHAPTERS - completedCount);
  const originalEndDate = projectCompletionDate(schedule.startDate, TOTAL_BIBLE_CHAPTERS, schedule);

  if (remainingChapters === 0 || plan.status === 'completed') {
    return {
      planType: plan.planType,
      status: 'completed',
      schedule,
      nextChapter: null,
      todayChapters: [],
      todayGroups: [],
      todaySummaryLabel: null,
      todayTargetCount: 0,
      behindChapters: 0,
      aheadChapters: 0,
      remainingChapters: 0,
      estimatedEndDate: plan.finishedAt?.slice(0, 10) ?? todayIso,
      originalEndDate,
      upcomingDays: [],
    };
  }

  const nextUnreadPreview = findNextUnreadChaptersFromPosition(
    plan.completedChapters,
    plan.planType,
    Math.min(remainingChapters, MAX_DAILY_BATCH),
    plan.lastRead,
  );
  const nextChapter = nextUnreadPreview[0] ?? null;

  if (plan.planType === 'free' && !plan.schedule) {
    const suggested = nextUnreadPreview.slice(0, Math.min(3, remainingChapters));
    const todayGroups = groupBibleChaptersForBatch(suggested);
    return {
      planType: plan.planType,
      status: 'free',
      schedule,
      nextChapter,
      todayChapters: suggested,
      todayGroups,
      todaySummaryLabel: todayGroups.length > 0 ? formatBibleReadingBatchLabel(todayGroups) : null,
      todayTargetCount: suggested.length,
      behindChapters: 0,
      aheadChapters: 0,
      remainingChapters,
      estimatedEndDate: null,
      originalEndDate: null,
      upcomingDays: [],
    };
  }

  const pace = Math.max(1, schedule.chaptersPerDay);

  if (schedule.pausedAt) {
    const refDay = schedule.pausedAt;
    const expectedAtPause =
      refDay >= schedule.startDate
        ? Math.min(
            TOTAL_BIBLE_CHAPTERS,
            countScheduledReadingDays(schedule.startDate, refDay, schedule) * pace,
          )
        : 0;
    const behindAtPause = Math.max(0, expectedAtPause - completedCount);
    return {
      planType: plan.planType,
      status: 'paused',
      schedule,
      nextChapter,
      todayChapters: [],
      todayGroups: [],
      todaySummaryLabel: null,
      todayTargetCount: 0,
      behindChapters: behindAtPause,
      aheadChapters: Math.max(0, completedCount - expectedAtPause),
      remainingChapters,
      estimatedEndDate: null,
      originalEndDate,
      upcomingDays: [],
    };
  }

  if (todayIso < schedule.startDate) {
    const upcomingDays = buildUpcomingPreview(
      plan.completedChapters,
      plan.planType,
      plan.lastRead,
      schedule.startDate,
      schedule,
      { skipFirstDay: false },
      7,
    );
    return {
      planType: plan.planType,
      status: 'scheduled',
      schedule,
      nextChapter,
      todayChapters: [],
      todayGroups: [],
      todaySummaryLabel: null,
      todayTargetCount: 0,
      behindChapters: 0,
      aheadChapters: 0,
      remainingChapters,
      estimatedEndDate: originalEndDate,
      originalEndDate,
      upcomingDays,
    };
  }

  const scheduledDaysUpToToday = countScheduledReadingDays(schedule.startDate, todayIso, schedule);
  const scheduledToday = isScheduledReadingDay(todayIso, schedule);
  const scheduledDaysBeforeToday = Math.max(0, scheduledDaysUpToToday - (scheduledToday ? 1 : 0));

  const expectedBeforeToday = Math.min(TOTAL_BIBLE_CHAPTERS, scheduledDaysBeforeToday * pace);
  const expectedEndOfToday = Math.min(TOTAL_BIBLE_CHAPTERS, scheduledDaysUpToToday * pace);

  const behindChapters = Math.max(0, expectedBeforeToday - completedCount);
  const aheadChapters = Math.max(0, completedCount - expectedEndOfToday);
  const todayReadCount = Math.max(0, options?.todayReadCount ?? 0);

  let todayTargetCount = 0;
  let status: BibleGuidanceStatus = 'on_track';

  if (completedCount >= expectedEndOfToday) {
    todayTargetCount = 0;
    status = aheadChapters > 0 ? 'ahead' : 'done_today';
  } else if (behindChapters > 0) {
    status = 'behind';
    if (schedule.catchUpPolicy === 'keep_schedule') {
      todayTargetCount = Math.min(
        remainingChapters,
        MAX_DAILY_BATCH,
        expectedEndOfToday - completedCount,
      );
    } else {
      const remainingPaceToday = scheduledToday ? Math.max(0, pace - todayReadCount) : 0;
      todayTargetCount = Math.min(remainingChapters, remainingPaceToday);
    }
  } else {
    todayTargetCount = Math.min(remainingChapters, expectedEndOfToday - completedCount);
    status = todayTargetCount === 0 ? 'done_today' : 'on_track';
  }

  const todayChapters =
    todayTargetCount > 0
      ? findNextUnreadChaptersFromPosition(
          plan.completedChapters,
          plan.planType,
          todayTargetCount,
          plan.lastRead,
        )
      : [];
  const todayGroups = groupBibleChaptersForBatch(todayChapters);
  const todaySummaryLabel =
    todayGroups.length > 0 ? formatBibleReadingBatchLabel(todayGroups) : null;

  let estimatedEndDate = originalEndDate;
  if (schedule.catchUpPolicy === 'recalculate' || behindChapters === 0) {
    if (todayTargetCount > 0) {
      const remainingAfterToday = Math.max(0, remainingChapters - todayTargetCount);
      if (remainingAfterToday === 0) {
        estimatedEndDate = todayIso;
      } else {
        estimatedEndDate = projectCompletionDate(
          addDaysCivil(todayIso, 1),
          remainingAfterToday,
          schedule,
        );
      }
    } else {
      estimatedEndDate = projectCompletionDate(
        addDaysCivil(todayIso, 1),
        remainingChapters,
        schedule,
      );
    }
  }

  const upcomingDays = buildUpcomingPreview(
    plan.completedChapters,
    plan.planType,
    plan.lastRead,
    todayIso,
    schedule,
    todayTargetCount > 0
      ? { firstDayQuota: todayTargetCount, skipFirstDay: false }
      : { skipFirstDay: true },
    7,
  );

  return {
    planType: plan.planType,
    status,
    schedule,
    nextChapter,
    todayChapters,
    todayGroups,
    todaySummaryLabel,
    todayTargetCount,
    behindChapters,
    aheadChapters,
    remainingChapters,
    estimatedEndDate,
    originalEndDate,
    upcomingDays,
  };
}

function buildUpcomingPreview(
  completed: Readonly<Record<string, readonly number[]>>,
  planType: BiblePlanType,
  lastRead: { bookCode: string; chapter: number } | null | undefined,
  fromDateIso: string,
  schedule: BiblePlanSchedule,
  dayOptions: { firstDayQuota?: number; skipFirstDay: boolean },
  maxDays: number,
): BibleUpcomingDay[] {
  const pace = Math.max(1, schedule.chaptersPerDay);
  const firstQuota = dayOptions.firstDayQuota ?? 0;
  const previewPool = findNextUnreadChaptersFromPosition(
    completed,
    planType,
    Math.max(firstQuota, 0) + maxDays * pace,
    lastRead,
  );
  if (previewPool.length === 0) return [];

  const days: BibleUpcomingDay[] = [];
  let cursorIdx = 0;
  let cursorDate = fromDateIso;

  for (
    let offset = 0;
    offset < 49 && days.length < maxDays && cursorIdx < previewPool.length;
    offset += 1
  ) {
    if (offset > 0) {
      cursorDate = addDaysCivil(cursorDate, 1);
    }
    if (offset === 0 && dayOptions.skipFirstDay) {
      continue;
    }

    const hasCustomFirstQuota = offset === 0 && dayOptions.firstDayQuota !== undefined;
    const scheduled = isScheduledReadingDay(cursorDate, schedule);
    if (!scheduled && !hasCustomFirstQuota) {
      continue;
    }

    const quota = hasCustomFirstQuota ? firstQuota : pace;
    if (quota <= 0) {
      continue;
    }

    const slice = previewPool.slice(cursorIdx, cursorIdx + quota);
    cursorIdx += slice.length;
    if (slice.length === 0) break;
    const groups = groupBibleChaptersForBatch(slice);
    days.push({
      date: cursorDate,
      groups,
      summaryLabel: formatBibleReadingBatchLabel(groups),
      chapterCount: slice.length,
    });
  }

  return days;
}
