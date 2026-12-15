import { BIBLE_BOOKS } from './bible-books.ts';
import { getActiveDaysOfWeek } from './bible-schedule.ts';
import type { MediaStatus } from './media.ts';
import type {
  BiblePlanSchedule,
  CreateReadingSessionInput,
  ReadingGoalMetric,
  ReadingGoalPeriod,
  ReadingSessionKind,
  ReadingSessionSource,
} from './schemas.ts';

export const READING_SESSION_KIND_LABELS: Record<ReadingSessionKind, string> = {
  reading: 'Leitura',
  reread: 'Releitura',
  correction: 'Correção de página',
  edition_change: 'Troca de edição',
};

export const READING_SESSION_SOURCE_LABELS: Record<ReadingSessionSource, string> = {
  manual: 'Registro manual',
  progress_advance: 'Avanço confirmado',
  timer: 'Cronômetro',
};

export const READING_GOAL_METRIC_LABELS: Record<ReadingGoalMetric, string> = {
  pages: 'Páginas lidas',
  sessions: 'Sessões concluídas',
  books_completed: 'Livros concluídos',
};

export const READING_GOAL_PERIOD_LABELS: Record<ReadingGoalPeriod, string> = {
  daily: 'Diária',
  weekly: 'Semanal',
  monthly: 'Mensal',
};

export type ReadingPeriodPresetKey = '7d' | '28d' | 'month' | '90d' | 'year';

export const READING_PERIOD_PRESET_LABELS: Record<ReadingPeriodPresetKey, string> = {
  '7d': '7 dias',
  '28d': '28 dias',
  month: 'Este mês',
  '90d': '90 dias',
  year: 'Este ano',
};

export interface ReadingSessionData {
  id: string;
  bookId: string;
  bookTitle: string;
  bookAuthor: string;
  mediaType: 'book' | 'movie' | 'series' | 'music';
  kind: ReadingSessionKind;
  source: ReadingSessionSource;
  amount: number;
  unit: string;
  fromPage: number;
  toPage: number;
  fromTotalPages: number | null;
  toTotalPages: number | null;
  durationMinutes: number | null;
  completedBook: boolean;
  loggedDate: string;
  timezone: string;
  note: string;
  createdAt: string;
}

export interface ReadingGoalData {
  metric: ReadingGoalMetric;
  period: ReadingGoalPeriod;
  target: number;
  active: boolean;
  updatedAt: string;
}

export interface ReadingPeriodMetricsData {
  from: string;
  to: string;
  days: number;
  pagesRead: number;
  sessionsCount: number;
  correctionsCount: number;
  editionChangesCount: number;
  booksCompleted: number;
  durationMinutes: number;
  activeDays: number;
}

export interface ReadingPeriodDeltaData {
  pagesRead: number;
  sessionsCount: number;
  booksCompleted: number;
  durationMinutes: number;
  activeDays: number;
}

export interface ReadingPreviousPeriodSummaryData {
  metrics: ReadingPeriodMetricsData;
  delta: ReadingPeriodDeltaData;
}

export interface ReadingDailyPointData {
  date: string;
  pagesRead: number;
  sessionsCount: number;
  booksCompleted: number;
  durationMinutes: number;
}

export interface ReadingWeeklyPointData {
  weekStart: string;
  weekEnd: string;
  label: string;
  pagesRead: number;
  sessionsCount: number;
  booksCompleted: number;
  durationMinutes: number;
}

export interface ReadingGoalProgressData {
  goal: ReadingGoalData;
  windowStart: string;
  windowEnd: string;
  current: number;
  target: number;
  remaining: number;
  percentage: number;
  achieved: boolean;
}

export interface ReadingSummaryData {
  today: string;
  timezone: string;
  bookId: string | null;
  period: ReadingPeriodMetricsData;
  previousPeriod: ReadingPreviousPeriodSummaryData | null;
  daily: ReadingDailyPointData[];
  weekly: ReadingWeeklyPointData[];
  goal: ReadingGoalProgressData | null;
}

export interface LocalBookForSession {
  id: string;
  title: string;
  status: MediaStatus;
  details: {
    author: string;
    totalPages: number;
    currentPage: number;
  };
  startedAt?: string | null;
  finishedAt?: string | null;
  updatedAt: string;
}

function parseUtcCivilDate(raw: string): Date {
  const [yStr, mStr, dStr] = raw.split('-');
  return new Date(Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr)));
}

function formatUtcCivilDate(date: Date): string {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function diffDaysInclusive(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000) + 1;
}

function weekMondayUtc(date: Date): Date {
  const weekday = date.getUTCDay(); // 0=Sun..6=Sat
  const offset = (weekday + 6) % 7;
  return addUtcDays(date, -offset);
}

function formatWeekLabelPt(start: Date, end: Date): string {
  const sDay = String(start.getUTCDate()).padStart(2, '0');
  const sMon = String(start.getUTCMonth() + 1).padStart(2, '0');
  const eDay = String(end.getUTCDate()).padStart(2, '0');
  const eMon = String(end.getUTCMonth() + 1).padStart(2, '0');
  return `${sDay}/${sMon} – ${eDay}/${eMon}`;
}

export function getReadingPeriodPreset(
  preset: ReadingPeriodPresetKey,
  todayStr: string,
): { from: string; to: string } {
  const today = parseUtcCivilDate(todayStr);
  switch (preset) {
    case '7d':
      return { from: formatUtcCivilDate(addUtcDays(today, -6)), to: todayStr };
    case '28d':
      return { from: formatUtcCivilDate(addUtcDays(today, -27)), to: todayStr };
    case 'month': {
      const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      return { from: formatUtcCivilDate(monthStart), to: todayStr };
    }
    case '90d':
      return { from: formatUtcCivilDate(addUtcDays(today, -89)), to: todayStr };
    case 'year': {
      const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
      return { from: formatUtcCivilDate(yearStart), to: todayStr };
    }
  }
}

export function getReadingGoalWindow(
  period: ReadingGoalPeriod,
  todayStr: string,
): { windowStart: string; windowEnd: string } {
  const today = parseUtcCivilDate(todayStr);
  switch (period) {
    case 'daily':
      return { windowStart: todayStr, windowEnd: todayStr };
    case 'weekly': {
      const start = weekMondayUtc(today);
      const end = addUtcDays(start, 6);
      return { windowStart: formatUtcCivilDate(start), windowEnd: formatUtcCivilDate(end) };
    }
    case 'monthly': {
      const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
      const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
      return { windowStart: formatUtcCivilDate(start), windowEnd: formatUtcCivilDate(end) };
    }
  }
}

function computePeriodMetrics(
  sessions: readonly ReadingSessionData[],
  fromStr: string,
  toStr: string,
  bookId: string | null,
): ReadingPeriodMetricsData {
  const fromDate = parseUtcCivilDate(fromStr);
  const toDate = parseUtcCivilDate(toStr);
  const days = Math.max(1, diffDaysInclusive(fromDate, toDate));

  let pagesRead = 0;
  let sessionsCount = 0;
  let correctionsCount = 0;
  let editionChangesCount = 0;
  let booksCompleted = 0;
  let durationMinutes = 0;
  const activeDaySet = new Set<string>();

  for (const session of sessions) {
    if (bookId && session.bookId !== bookId) continue;
    if (session.loggedDate < fromStr || session.loggedDate > toStr) continue;

    pagesRead += session.amount;
    if (session.kind === 'reading' || session.kind === 'reread') {
      sessionsCount += 1;
      activeDaySet.add(session.loggedDate);
    } else if (session.kind === 'correction') {
      correctionsCount += 1;
    } else if (session.kind === 'edition_change') {
      editionChangesCount += 1;
    }
    if (session.completedBook) {
      booksCompleted += 1;
    }
    if (session.durationMinutes !== null) {
      durationMinutes += session.durationMinutes;
    }
  }

  return {
    from: fromStr,
    to: toStr,
    days,
    pagesRead,
    sessionsCount,
    correctionsCount,
    editionChangesCount,
    booksCompleted,
    durationMinutes,
    activeDays: activeDaySet.size,
  };
}

export function buildReadingSummaryFromSessions(input: {
  sessions: readonly ReadingSessionData[];
  goal: ReadingGoalData | null;
  today: string;
  timezone?: string;
  from?: string;
  to?: string;
  bookId?: string | null;
  compare?: boolean;
}): ReadingSummaryData {
  const today = input.today;
  const timezone = input.timezone ?? 'America/Sao_Paulo';
  const toStr = input.to && input.to.trim() ? input.to.trim() : today;
  const toDate = parseUtcCivilDate(toStr);
  const fromStr =
    input.from && input.from.trim()
      ? input.from.trim()
      : formatUtcCivilDate(addUtcDays(toDate, -27));
  const fromDate = parseUtcCivilDate(fromStr);
  const bookId = input.bookId && input.bookId.trim() ? input.bookId.trim() : null;
  const compare = input.compare ?? true;

  const period = computePeriodMetrics(input.sessions, fromStr, toStr, bookId);

  const daily: ReadingDailyPointData[] = [];
  const dailyIndex = new Map<string, number>();
  const weekly: ReadingWeeklyPointData[] = [];
  const weekIndex = new Map<string, number>();

  for (let cur = fromDate; cur.getTime() <= toDate.getTime(); cur = addUtcDays(cur, 1)) {
    const iso = formatUtcCivilDate(cur);
    dailyIndex.set(iso, daily.length);
    daily.push({
      date: iso,
      pagesRead: 0,
      sessionsCount: 0,
      booksCompleted: 0,
      durationMinutes: 0,
    });

    const mon = weekMondayUtc(cur);
    const monIso = formatUtcCivilDate(mon);
    if (!weekIndex.has(monIso)) {
      const clampedStart = mon.getTime() < fromDate.getTime() ? fromDate : mon;
      const sun = addUtcDays(mon, 6);
      const clampedEnd = sun.getTime() > toDate.getTime() ? toDate : sun;
      weekIndex.set(monIso, weekly.length);
      weekly.push({
        weekStart: formatUtcCivilDate(clampedStart),
        weekEnd: formatUtcCivilDate(clampedEnd),
        label: formatWeekLabelPt(clampedStart, clampedEnd),
        pagesRead: 0,
        sessionsCount: 0,
        booksCompleted: 0,
        durationMinutes: 0,
      });
    }
  }

  for (const session of input.sessions) {
    if (bookId && session.bookId !== bookId) continue;
    if (session.loggedDate < fromStr || session.loggedDate > toStr) continue;

    const dIdx = dailyIndex.get(session.loggedDate);
    if (dIdx !== undefined) {
      const point = daily[dIdx];
      if (point) {
        point.pagesRead += session.amount;
        if (session.kind === 'reading' || session.kind === 'reread') {
          point.sessionsCount += 1;
        }
        if (session.completedBook) {
          point.booksCompleted += 1;
        }
        if (session.durationMinutes !== null) {
          point.durationMinutes += session.durationMinutes;
        }
      }
    }

    const monIso = formatUtcCivilDate(weekMondayUtc(parseUtcCivilDate(session.loggedDate)));
    const wIdx = weekIndex.get(monIso);
    if (wIdx !== undefined) {
      const weekPoint = weekly[wIdx];
      if (weekPoint) {
        weekPoint.pagesRead += session.amount;
        if (session.kind === 'reading' || session.kind === 'reread') {
          weekPoint.sessionsCount += 1;
        }
        if (session.completedBook) {
          weekPoint.booksCompleted += 1;
        }
        if (session.durationMinutes !== null) {
          weekPoint.durationMinutes += session.durationMinutes;
        }
      }
    }
  }

  let previousPeriod: ReadingPreviousPeriodSummaryData | null = null;
  if (compare) {
    const prevToDate = addUtcDays(fromDate, -1);
    const prevFromDate = addUtcDays(prevToDate, -(period.days - 1));
    const prevMetrics = computePeriodMetrics(
      input.sessions,
      formatUtcCivilDate(prevFromDate),
      formatUtcCivilDate(prevToDate),
      bookId,
    );
    previousPeriod = {
      metrics: prevMetrics,
      delta: {
        pagesRead: period.pagesRead - prevMetrics.pagesRead,
        sessionsCount: period.sessionsCount - prevMetrics.sessionsCount,
        booksCompleted: period.booksCompleted - prevMetrics.booksCompleted,
        durationMinutes: period.durationMinutes - prevMetrics.durationMinutes,
        activeDays: period.activeDays - prevMetrics.activeDays,
      },
    };
  }

  let goalProgress: ReadingGoalProgressData | null = null;
  if (input.goal) {
    const { windowStart, windowEnd } = getReadingGoalWindow(input.goal.period, today);
    const goalMetrics = computePeriodMetrics(input.sessions, windowStart, windowEnd, null);
    const current = Math.max(
      0,
      input.goal.metric === 'pages'
        ? goalMetrics.pagesRead
        : input.goal.metric === 'sessions'
          ? goalMetrics.sessionsCount
          : goalMetrics.booksCompleted,
    );
    const remaining = Math.max(0, input.goal.target - current);
    const percentage =
      input.goal.target > 0
        ? Math.min(100, Number(((current / input.goal.target) * 100).toFixed(1)))
        : 0;
    goalProgress = {
      goal: input.goal,
      windowStart,
      windowEnd,
      current,
      target: input.goal.target,
      remaining,
      percentage,
      achieved: input.goal.active && current >= input.goal.target,
    };
  }

  return {
    today,
    timezone,
    bookId,
    period,
    previousPeriod,
    daily,
    weekly,
    goal: goalProgress,
  };
}

export function formatReadingGoalSummary(goal: ReadingGoalData): string {
  const unit =
    goal.metric === 'pages'
      ? goal.target === 1
        ? 'página'
        : 'páginas'
      : goal.metric === 'sessions'
        ? goal.target === 1
          ? 'sessão'
          : 'sessões'
        : goal.target === 1
          ? 'livro concluído'
          : 'livros concluídos';
  const periodLabel =
    goal.period === 'daily' ? 'por dia' : goal.period === 'weekly' ? 'por semana' : 'por mês';
  return `${goal.target} ${unit} ${periodLabel}`;
}

export function applyReadingSessionToBookLocally<TBook extends LocalBookForSession>(
  book: TBook,
  input: CreateReadingSessionInput,
  sessionId: string,
  nowIso: string,
  timezone = 'America/Sao_Paulo',
): { session: ReadingSessionData; book: TBook } {
  const kind: ReadingSessionKind = input.kind ?? 'reading';
  const source: ReadingSessionSource = input.source ?? 'manual';
  const syncBookProgress = input.syncBookProgress ?? true;
  const loggedDate = input.loggedDate?.trim() || nowIso.slice(0, 10);

  let fromPage =
    input.fromPage !== undefined && input.fromPage !== null
      ? input.fromPage
      : kind === 'reread' && book.status === 'completed'
        ? 0
        : book.details.currentPage;
  let toPage = fromPage;
  let amount = 0;
  let fromTotalPages: number | null = null;
  let toTotalPages: number | null = null;
  let completedBook = false;
  const nextBook: TBook = { ...book, details: { ...book.details } };

  if (kind === 'edition_change') {
    const newTotal = input.toTotalPages ?? book.details.totalPages;
    fromTotalPages = book.details.totalPages;
    toTotalPages = newTotal;
    fromPage = book.details.currentPage;
    toPage = Math.min(newTotal, Math.max(0, input.toPage ?? fromPage));
    amount = 0;
    const wasCompleted = book.status === 'completed';
    nextBook.details.totalPages = newTotal;
    nextBook.details.currentPage = toPage;
    if (toPage === newTotal) {
      nextBook.status = 'completed';
      nextBook.startedAt = nextBook.startedAt ?? nowIso;
      nextBook.finishedAt = nowIso;
      completedBook = input.completedBook ?? !wasCompleted;
    } else if (book.status === 'completed') {
      nextBook.status = 'in_progress';
      nextBook.finishedAt = null;
    }
    nextBook.updatedAt = nowIso;
  } else {
    if (input.toPage !== undefined && input.toPage !== null) {
      toPage = input.toPage;
      amount = toPage - fromPage;
    } else if (input.pagesDelta !== undefined && input.pagesDelta !== null) {
      amount = input.pagesDelta;
      toPage = fromPage + amount;
    }

    if (syncBookProgress) {
      const clampedPage = Math.max(0, Math.min(book.details.totalPages, toPage));
      toPage = clampedPage;
      if (kind !== 'correction') {
        amount = Math.max(0, toPage - fromPage);
      } else {
        amount = toPage - fromPage;
      }
      const wasCompleted = book.status === 'completed';
      nextBook.details.currentPage = toPage;
      nextBook.startedAt = nextBook.startedAt ?? nowIso;

      if (toPage === book.details.totalPages || input.completedBook === true) {
        nextBook.status = 'completed';
        nextBook.finishedAt = nowIso;
        completedBook = input.completedBook ?? (kind === 'reread' ? true : !wasCompleted);
      } else if (kind === 'reread') {
        nextBook.status = 'in_progress';
        nextBook.finishedAt = null;
      } else if (kind === 'correction') {
        if (book.status === 'completed') {
          nextBook.status = 'in_progress';
          nextBook.finishedAt = null;
        } else if (toPage === 0 && book.status === 'in_progress') {
          nextBook.status = 'planned';
          nextBook.finishedAt = null;
        }
      } else if (book.status === 'planned' || book.status === 'paused') {
        nextBook.status = 'in_progress';
      }
      nextBook.updatedAt = nowIso;
    } else if (input.completedBook) {
      completedBook = true;
    }
  }

  return {
    book: nextBook,
    session: {
      id: sessionId,
      bookId: book.id,
      bookTitle: book.title,
      bookAuthor: book.details.author,
      mediaType: 'book',
      kind,
      source,
      amount,
      unit: 'pages',
      fromPage,
      toPage,
      fromTotalPages,
      toTotalPages,
      durationMinutes: input.durationMinutes ?? null,
      completedBook,
      loggedDate,
      timezone,
      note: (input.note ?? '').trim(),
      createdAt: nowIso,
    },
  };
}

export type ReadingHeatmapLevel = 0 | 1 | 2 | 3 | 4;

export interface ReadingConsistencyStreaks {
  currentStreak: number;
  bestStreak: number;
  activeDays: number;
  totalPages: number;
  totalDurationMinutes: number;
}

export interface ReadingHeatmapCell {
  date: string;
  pagesRead: number;
  sessionsCount: number;
  durationMinutes: number;
  level: ReadingHeatmapLevel;
  inRange: boolean;
  isToday: boolean;
  label: string;
}

export interface ReadingHeatmapWeek {
  weekIndex: number;
  weekStart: string;
  days: ReadingHeatmapCell[];
}

export interface ReadingHeatmapMonthLabel {
  weekIndex: number;
  label: string;
}

export interface ReadingHeatmapData {
  weeks: ReadingHeatmapWeek[];
  monthLabels: ReadingHeatmapMonthLabel[];
  streaks: ReadingConsistencyStreaks;
  startDate: string;
  endDate: string;
}

const SHORT_MONTHS_PT = [
  'Jan',
  'Fev',
  'Mar',
  'Abr',
  'Mai',
  'Jun',
  'Jul',
  'Ago',
  'Set',
  'Out',
  'Nov',
  'Dez',
] as const;

function civilDayNumber(dateIso: string): number {
  return Math.floor(parseUtcCivilDate(dateIso).getTime() / 86_400_000);
}

export function getReadingHeatmapLevel(
  pagesRead: number,
  sessionsCount: number,
): ReadingHeatmapLevel {
  if (sessionsCount <= 0 && pagesRead <= 0) return 0;
  if (pagesRead <= 15) return 1;
  if (pagesRead <= 35) return 2;
  if (pagesRead <= 60) return 3;
  return 4;
}

export function computeReadingStreaks(
  daily: readonly ReadingDailyPointData[],
  todayStr: string,
): ReadingConsistencyStreaks {
  const activeDayNumbersSet = new Set<number>();
  let totalPages = 0;
  let totalDurationMinutes = 0;

  for (const point of daily) {
    if (point.date > todayStr) continue;
    totalPages += point.pagesRead;
    totalDurationMinutes += point.durationMinutes;
    if (point.sessionsCount > 0 || point.pagesRead > 0) {
      activeDayNumbersSet.add(civilDayNumber(point.date));
    }
  }

  const activeDayNumbers = Array.from(activeDayNumbersSet).sort((a, b) => a - b);
  if (activeDayNumbers.length === 0) {
    return {
      currentStreak: 0,
      bestStreak: 0,
      activeDays: 0,
      totalPages,
      totalDurationMinutes,
    };
  }

  let bestStreak = 1;
  let trailing = 1;
  for (let i = 1; i < activeDayNumbers.length; i += 1) {
    const prev = activeDayNumbers[i - 1];
    const curr = activeDayNumbers[i];
    if (prev !== undefined && curr !== undefined && curr === prev + 1) {
      trailing += 1;
    } else {
      trailing = 1;
    }
    if (trailing > bestStreak) {
      bestStreak = trailing;
    }
  }

  const todayNumber = civilDayNumber(todayStr);
  const lastActive = activeDayNumbers[activeDayNumbers.length - 1] ?? todayNumber;
  const currentStreak = lastActive < todayNumber - 1 ? 0 : trailing;

  return {
    currentStreak,
    bestStreak,
    activeDays: activeDayNumbers.length,
    totalPages,
    totalDurationMinutes,
  };
}

export function buildReadingHeatmapWeeks(
  daily: readonly ReadingDailyPointData[],
  todayStr: string,
  weeksCount = 52,
): ReadingHeatmapData {
  const safeWeeks = Math.max(1, Math.floor(weeksCount));
  const todayDate = parseUtcCivilDate(todayStr);
  const currentMonday = weekMondayUtc(todayDate);
  const gridStart = addUtcDays(currentMonday, -7 * (safeWeeks - 1));
  const startDate = formatUtcCivilDate(gridStart);

  const byDate = new Map<string, ReadingDailyPointData>();
  for (const point of daily) {
    byDate.set(point.date, point);
  }

  const weeks: ReadingHeatmapWeek[] = [];
  const monthLabels: ReadingHeatmapMonthLabel[] = [];
  const inRangePoints: ReadingDailyPointData[] = [];

  for (let w = 0; w < safeWeeks; w += 1) {
    const weekStartDate = addUtcDays(gridStart, w * 7);
    const weekStart = formatUtcCivilDate(weekStartDate);
    const days: ReadingHeatmapCell[] = [];
    let firstDayOfMonthFound: number | null = null;
    let firstInRangeMonth: number | null = null;

    for (let d = 0; d < 7; d += 1) {
      const cellDate = addUtcDays(weekStartDate, d);
      const iso = formatUtcCivilDate(cellDate);
      const inRange = iso >= startDate && iso <= todayStr;
      const point = byDate.get(iso);
      const pagesRead = inRange ? (point?.pagesRead ?? 0) : 0;
      const sessionsCount = inRange ? (point?.sessionsCount ?? 0) : 0;
      const durationMinutes = inRange ? (point?.durationMinutes ?? 0) : 0;
      const level = inRange ? getReadingHeatmapLevel(pagesRead, sessionsCount) : 0;

      if (inRange) {
        inRangePoints.push({
          date: iso,
          pagesRead,
          sessionsCount,
          booksCompleted: point?.booksCompleted ?? 0,
          durationMinutes,
        });
        if (firstInRangeMonth === null) {
          firstInRangeMonth = cellDate.getUTCMonth();
        }
        if (cellDate.getUTCDate() === 1) {
          firstDayOfMonthFound = cellDate.getUTCMonth();
        }
      }

      const dd = String(cellDate.getUTCDate()).padStart(2, '0');
      const mm = String(cellDate.getUTCMonth() + 1).padStart(2, '0');
      const label = !inRange
        ? ''
        : sessionsCount === 0 && pagesRead === 0
          ? `${dd}/${mm}: sem leitura`
          : `${dd}/${mm}: ${pagesRead} págs · ${sessionsCount} ${sessionsCount === 1 ? 'sessão' : 'sessões'}`;

      days.push({
        date: iso,
        pagesRead,
        sessionsCount,
        durationMinutes,
        level,
        inRange,
        isToday: iso === todayStr,
        label,
      });
    }

    if (firstDayOfMonthFound !== null) {
      const label = SHORT_MONTHS_PT[firstDayOfMonthFound] ?? '';
      if (label) monthLabels.push({ weekIndex: w, label });
    } else if (w === 0 && firstInRangeMonth !== null) {
      const nextWeekStart = addUtcDays(gridStart, 7);
      const nextWeekEndsInNewMonth =
        safeWeeks > 1 && nextWeekStart.getUTCMonth() !== firstInRangeMonth;
      if (!nextWeekEndsInNewMonth) {
        const label = SHORT_MONTHS_PT[firstInRangeMonth] ?? '';
        if (label) monthLabels.push({ weekIndex: w, label });
      }
    }

    weeks.push({
      weekIndex: w,
      weekStart,
      days,
    });
  }

  return {
    weeks,
    monthLabels,
    streaks: computeReadingStreaks(inRangePoints, todayStr),
    startDate,
    endDate: todayStr,
  };
}

export function formatFocusTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function elapsedSecondsToDurationMinutes(elapsedSeconds: number): number {
  return Math.min(1440, Math.max(1, Math.round(Math.max(0, elapsedSeconds) / 60)));
}

export interface ActiveGoalCard {
  id: string;
  title: string;
  subtitle: string;
  current: number;
  target: number;
  unitLabel: string;
  percentage: number;
  achieved: boolean;
  isCustom: boolean;
  tone: 'primary' | 'success';
}

function goalUnitLabel(metric: ReadingGoalMetric): string {
  if (metric === 'pages') return 'páginas';
  if (metric === 'sessions') return 'sessões';
  return 'livros';
}

function formatGoalWindowSubtitle(windowStart: string, windowEnd: string): string {
  const s = `${windowStart.slice(8, 10)}/${windowStart.slice(5, 7)}`;
  const e = `${windowEnd.slice(8, 10)}/${windowEnd.slice(5, 7)}`;
  return s === e ? s : `${s} – ${e}`;
}

function countScheduledDaysInMonth(schedule: BiblePlanSchedule, todayStr: string): number {
  const today = parseUtcCivilDate(todayStr);
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const activeDays = new Set(getActiveDaysOfWeek(schedule.frequency, schedule.daysOfWeek));
  let count = 0;
  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(year, month, day));
    if (activeDays.has(dt.getUTCDay())) {
      count += 1;
    }
  }
  return count;
}

export function buildActiveGoalCards(input: {
  goalProgress: ReadingGoalProgressData | null;
  readingSummary: ReadingSummaryData | null;
  heatmapSummary: ReadingSummaryData | null;
  booksCompletedTotal: number;
  bibleMonthlyChapters: number;
  bibleSchedule: BiblePlanSchedule | null;
  todayStr: string;
}): ActiveGoalCard[] {
  const cards: ActiveGoalCard[] = [];
  const {
    goalProgress,
    readingSummary,
    heatmapSummary,
    booksCompletedTotal,
    bibleMonthlyChapters,
    bibleSchedule,
    todayStr,
  } = input;

  if (goalProgress) {
    cards.push({
      id: 'custom-goal',
      title: `Meta ${READING_GOAL_PERIOD_LABELS[goalProgress.goal.period]} · ${READING_GOAL_METRIC_LABELS[goalProgress.goal.metric]}`,
      subtitle: formatGoalWindowSubtitle(goalProgress.windowStart, goalProgress.windowEnd),
      current: goalProgress.current,
      target: goalProgress.target,
      unitLabel: goalUnitLabel(goalProgress.goal.metric),
      percentage: goalProgress.percentage,
      achieved: goalProgress.achieved,
      isCustom: true,
      tone: goalProgress.achieved ? 'success' : 'primary',
    });
  } else {
    cards.push({
      id: 'custom-goal',
      title: 'Meta Personalizada',
      subtitle: 'Configure sua meta em Editar meta',
      current: readingSummary?.period.pagesRead ?? 0,
      target: 100,
      unitLabel: 'páginas',
      percentage: Math.min(
        100,
        Number((((readingSummary?.period.pagesRead ?? 0) / 100) * 100).toFixed(1)),
      ),
      achieved: (readingSummary?.period.pagesRead ?? 0) >= 100,
      isCustom: true,
      tone: (readingSummary?.period.pagesRead ?? 0) >= 100 ? 'success' : 'primary',
    });
  }

  if (goalProgress?.goal.metric === 'books_completed') {
    const currentWeek =
      readingSummary?.weekly.find((w) => w.weekStart <= todayStr && w.weekEnd >= todayStr) ??
      readingSummary?.weekly[readingSummary.weekly.length - 1];
    const weeklyPages = Math.max(0, currentWeek?.pagesRead ?? 0);
    const weeklyTarget = 100;
    const pct = Math.min(100, Number(((weeklyPages / weeklyTarget) * 100).toFixed(1)));
    cards.push({
      id: 'weekly-pages',
      title: 'Páginas na Semana',
      subtitle: 'Referência semanal',
      current: weeklyPages,
      target: weeklyTarget,
      unitLabel: 'páginas',
      percentage: pct,
      achieved: weeklyPages >= weeklyTarget,
      isCustom: false,
      tone: weeklyPages >= weeklyTarget ? 'success' : 'primary',
    });
  } else {
    const currentYear = todayStr.slice(0, 4);
    let annualCompleted = 0;
    for (const point of heatmapSummary?.daily ?? []) {
      if (point.date.startsWith(currentYear)) {
        annualCompleted += point.booksCompleted;
      }
    }
    const booksCurrent = annualCompleted > 0 ? annualCompleted : booksCompletedTotal;
    const booksTarget =
      booksCurrent >= 12 ? Math.max(12, Math.ceil((booksCurrent + 1) / 6) * 6) : 12;
    const pct = Math.min(100, Number(((booksCurrent / booksTarget) * 100).toFixed(1)));
    cards.push({
      id: 'annual-books',
      title: 'Meta Anual de Livros',
      subtitle: annualCompleted > 0 ? `Concluídos em ${currentYear}` : 'Referência da estante',
      current: booksCurrent,
      target: booksTarget,
      unitLabel: 'livros',
      percentage: pct,
      achieved: booksCurrent >= booksTarget,
      isCustom: false,
      tone: booksCurrent >= booksTarget ? 'success' : 'primary',
    });
  }

  const scheduledDays = bibleSchedule ? countScheduledDaysInMonth(bibleSchedule, todayStr) : 0;
  const bibleTarget =
    bibleSchedule && scheduledDays > 0
      ? Math.max(1, scheduledDays * bibleSchedule.chaptersPerDay)
      : 30;
  const biblePct = Math.min(100, Number(((bibleMonthlyChapters / bibleTarget) * 100).toFixed(1)));
  const bibleAchieved = bibleMonthlyChapters >= bibleTarget;
  cards.push({
    id: 'bible-monthly',
    title: 'Capítulos Bíblicos (Mês)',
    subtitle: bibleSchedule ? 'Ritmo do plano ativo' : 'Referência mensal',
    current: bibleMonthlyChapters,
    target: bibleTarget,
    unitLabel: 'capítulos',
    percentage: biblePct,
    achieved: bibleAchieved,
    isCustom: false,
    tone: bibleAchieved ? 'success' : 'primary',
  });

  return cards;
}

export interface ReadingMilestone {
  id: string;
  title: string;
  description: string;
  unlocked: boolean;
  progressLabel: string;
  icon: 'flame' | 'bible' | 'pages' | 'multimedia' | 'timer';
  tone: 'primary' | 'success' | 'feature' | 'secondary';
}

const PENTATEUCH_CODES = ['GEN', 'EXO', 'LEV', 'NUM', 'DEU'] as const;
const PENTATEUCH_BOOK_CHAPTERS = new Map(
  BIBLE_BOOKS.filter((b) => (PENTATEUCH_CODES as readonly string[]).includes(b.code)).map((b) => [
    b.code,
    b.chapters,
  ]),
);
const PENTATEUCH_TOTAL_CHAPTERS = Array.from(PENTATEUCH_BOOK_CHAPTERS.values()).reduce(
  (sum, chapters) => sum + chapters,
  0,
);

export function deriveReadingMilestones(input: {
  bestStreak: number;
  pagesReadTotal: number;
  booksTotal: number;
  mediaTotal: number;
  completedChapters: Readonly<Record<string, readonly number[]>> | null | undefined;
  hasTimerSession: boolean;
}): ReadingMilestone[] {
  const { bestStreak, pagesReadTotal, booksTotal, mediaTotal, completedChapters, hasTimerSession } =
    input;

  const streakUnlocked = bestStreak >= 7;

  let pentateuchRead = 0;
  if (completedChapters) {
    for (const code of PENTATEUCH_CODES) {
      const total = PENTATEUCH_BOOK_CHAPTERS.get(code) ?? 0;
      const chapters = completedChapters[code] ?? [];
      const validUnique = new Set(chapters.filter((ch) => ch >= 1 && ch <= total));
      pentateuchRead += validUnique.size;
    }
  }
  const pentateuchUnlocked = pentateuchRead >= PENTATEUCH_TOTAL_CHAPTERS;

  const pagesTier =
    pagesReadTotal >= 10000
      ? { title: '10.000 Páginas', desc: 'Marco histórico na biblioteca', unlocked: true }
      : pagesReadTotal >= 5000
        ? { title: '5.000 Páginas', desc: 'Marco avançado de leitura', unlocked: true }
        : pagesReadTotal >= 1000
          ? { title: '1.000 Páginas', desc: 'Primeiro milhar de páginas lidas', unlocked: true }
          : {
              title: '1.000 Páginas',
              desc: 'Alcance 1.000 páginas lidas na estante',
              unlocked: false,
            };

  const multimediaUnlocked = booksTotal > 0 && mediaTotal > 0;

  return [
    {
      id: 'streak',
      title: streakUnlocked ? `Leitor Constante (${bestStreak}d)` : 'Leitor Constante (7d)',
      description: streakUnlocked
        ? `${bestStreak} dias seguidos de leitura`
        : 'Leia por 7 dias seguidos',
      unlocked: streakUnlocked,
      progressLabel: streakUnlocked ? 'Conquistado' : `${bestStreak}/7 dias`,
      icon: 'flame',
      tone: 'primary',
    },
    {
      id: 'pentateuch',
      title: 'Pentateuco Concluído',
      description: 'Gênesis a Deuteronômio lidos',
      unlocked: pentateuchUnlocked,
      progressLabel: pentateuchUnlocked
        ? 'Conquistado'
        : `${pentateuchRead}/${PENTATEUCH_TOTAL_CHAPTERS} caps`,
      icon: 'bible',
      tone: 'success',
    },
    {
      id: 'pages',
      title: pagesTier.title,
      description: pagesTier.desc,
      unlocked: pagesTier.unlocked,
      progressLabel: pagesTier.unlocked ? 'Conquistado' : `${pagesReadTotal}/1.000 págs`,
      icon: 'pages',
      tone: 'feature',
    },
    {
      id: 'multimedia',
      title: 'Curador Multi-mídia',
      description: 'Livros, filmes, séries ou músicas catalogados',
      unlocked: multimediaUnlocked,
      progressLabel: multimediaUnlocked
        ? 'Conquistado'
        : booksTotal === 0
          ? 'Adicione 1 livro'
          : 'Adicione 1 mídia',
      icon: 'multimedia',
      tone: 'secondary',
    },
    {
      id: 'focus',
      title: 'Sessão de Foco',
      description: 'Complete uma leitura com o Cronômetro',
      unlocked: hasTimerSession,
      progressLabel: hasTimerSession ? 'Conquistado' : 'Pendente',
      icon: 'timer',
      tone: 'primary',
    },
  ];
}
