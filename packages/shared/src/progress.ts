export interface BookProgress {
  currentPage: number;
  totalPages: number;
  percentage: number;
  remainingPages: number;
  isCompleted: boolean;
}

export function calculateBookProgress(currentPage: number, totalPages: number): BookProgress {
  const safeTotal = Math.max(0, Math.trunc(totalPages));
  if (safeTotal === 0) {
    return {
      currentPage: 0,
      totalPages: 0,
      percentage: 0,
      remainingPages: 0,
      isCompleted: false,
    };
  }

  const safeCurrent = Math.max(0, Math.min(safeTotal, Math.trunc(currentPage)));
  const remainingPages = safeTotal - safeCurrent;
  const percentage = Number(((safeCurrent / safeTotal) * 100).toFixed(1));

  return {
    currentPage: safeCurrent,
    totalPages: safeTotal,
    percentage,
    remainingPages,
    isCompleted: safeCurrent >= safeTotal,
  };
}

export interface ReadingStreakSummary {
  currentStreakDays: number;
  longestStreakDays: number;
  lastReadDate: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoDayUtc(isoDate: string): number | null {
  if (!ISO_DATE_RE.test(isoDate)) {
    return null;
  }
  const parsed = Date.parse(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(parsed)) {
    return null;
  }
  return Math.floor(parsed / 86_400_000);
}

export function calculateReadingStreak(
  activityDates: readonly string[],
  todayIsoDate: string,
): ReadingStreakSummary {
  const uniqueDays = new Map<number, string>();

  for (const rawDate of activityDates) {
    const dayNumber = parseIsoDayUtc(rawDate);
    if (dayNumber !== null && !uniqueDays.has(dayNumber)) {
      uniqueDays.set(dayNumber, rawDate);
    }
  }

  if (uniqueDays.size === 0) {
    return {
      currentStreakDays: 0,
      longestStreakDays: 0,
      lastReadDate: null,
    };
  }

  const sortedDays = Array.from(uniqueDays.keys()).sort((a, b) => a - b);
  const lastDay = sortedDays[sortedDays.length - 1] ?? 0;
  const lastReadDate = uniqueDays.get(lastDay) ?? null;

  let longestStreakDays = 1;
  let running = 1;
  for (let i = 1; i < sortedDays.length; i += 1) {
    const prev = sortedDays[i - 1];
    const curr = sortedDays[i];
    if (prev !== undefined && curr !== undefined && curr === prev + 1) {
      running += 1;
      if (running > longestStreakDays) {
        longestStreakDays = running;
      }
    } else {
      running = 1;
    }
  }

  const todayDay = parseIsoDayUtc(todayIsoDate);
  if (todayDay === null || (lastDay !== todayDay && lastDay !== todayDay - 1)) {
    return {
      currentStreakDays: 0,
      longestStreakDays,
      lastReadDate,
    };
  }

  let currentStreakDays = 1;
  for (let i = sortedDays.length - 2; i >= 0; i -= 1) {
    const prev = sortedDays[i];
    const next = sortedDays[i + 1];
    if (prev !== undefined && next !== undefined && next === prev + 1) {
      currentStreakDays += 1;
    } else {
      break;
    }
  }

  return {
    currentStreakDays,
    longestStreakDays,
    lastReadDate,
  };
}
export function localBibleActivity(planId: string, today: string, days: Record<string, number>) {
  const month = today.slice(0, 7);
  const totalChaptersInMonth = Object.entries(days).reduce(
    (total, [day, count]) => (day.startsWith(month + '-') ? total + count : total),
    0,
  );
  const readDates = Object.keys(days).filter((day) => (days[day] ?? 0) > 0);
  return {
    planId,
    today,
    month,
    days,
    totalChaptersInMonth,
    ...calculateReadingStreak(readDates, today),
  };
}
