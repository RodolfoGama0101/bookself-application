import type { MediaStatus } from './media.ts';
import type {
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

export type ReadingPeriodPresetKey = '7d' | '28d' | 'month' | '90d';

export const READING_PERIOD_PRESET_LABELS: Record<ReadingPeriodPresetKey, string> = {
  '7d': '7 dias',
  '28d': '28 dias',
  month: 'Este mês',
  '90d': '90 dias',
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
