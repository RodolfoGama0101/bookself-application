import {
  BIBLE_BOOKS,
  BIBLE_PLAN_TYPE_LABELS,
  buildBibleReadingGuidance,
  calculateBookProgress,
  estimateBibleRemainingMinutes,
  estimateBookRemainingMinutes,
  findNextUnreadChapterForPlan,
  formatRemainingReadingTime,
  sortLibraryItemsDesc,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import type { BiblePlan, BookItem, MediaItem } from './bookself-provider';

export type ResumeKind = 'book' | 'bible' | 'series';

export interface ResumeActivity {
  id: string;
  updatedAt: string;
  kind: ResumeKind;
  title: string;
  subtitle?: string;
  position: string;
  next?: string;
  remainingLabel?: string;
  percentage: number | null;
  href: string;
  focusHref: string;
  switchLabel: string;
  coverUrl?: string | null;
}

export function bookResumeHref(id: string) {
  return `/books?book=${encodeURIComponent(id)}`;
}

export function getDashboardResume(
  books: BookItem[],
  plan: BiblePlan | null,
  series: MediaItem | null,
  todayIso = new Date().toISOString().slice(0, 10),
) {
  const activities: ResumeActivity[] = books
    .filter((book) => book.status === 'in_progress')
    .map((book) => {
      const progress = calculateBookProgress(book.details.currentPage, book.details.totalPages);
      const remainingMinutes = estimateBookRemainingMinutes(
        progress.currentPage,
        progress.totalPages,
      );
      return {
        kind: 'book',
        id: book.id,
        updatedAt: book.updatedAt,
        title: book.title,
        subtitle: book.details.author,
        position: `${progress.percentage}% — Página ${progress.currentPage} de ${progress.totalPages}`,
        remainingLabel:
          remainingMinutes !== null ? formatRemainingReadingTime(remainingMinutes) : undefined,
        percentage: progress.percentage,
        href: bookResumeHref(book.id),
        focusHref: `/reading?book=${encodeURIComponent(book.id)}&log=1`,
        switchLabel: book.title,
        coverUrl: book.coverUrl ?? null,
      };
    });

  if (plan?.status === 'active') {
    const next = findNextUnreadChapterForPlan(plan.completedChapters, plan.planType, plan.lastRead);
    const guidance = buildBibleReadingGuidance(plan, todayIso);
    const lastBook = BIBLE_BOOKS.find((book) => book.code === plan.lastRead?.bookCode);
    if (next) {
      const params = new URLSearchParams({
        plan: plan.id,
        book: next.book.code,
        chapter: String(next.chapter),
      });
      const nextHint =
        guidance.status === 'paused'
          ? `Plano pausado · Próximo: ${next.book.namePt} ${next.chapter}`
          : guidance.todaySummaryLabel && guidance.todayTargetCount > 1 && plan.planType !== 'free'
            ? `Leitura de hoje: ${guidance.todaySummaryLabel}`
            : `Próximo capítulo: ${next.book.namePt} ${next.chapter}`;
      const bibleMinutes = estimateBibleRemainingMinutes(
        guidance.todayTargetCount > 0 ? guidance.todayTargetCount : 1,
      );
      const shortBibleLabel = guidance.todaySummaryLabel ?? `${next.book.namePt} ${next.chapter}`;

      activities.push({
        kind: 'bible',
        id: plan.id,
        updatedAt:
          plan.lastRead?.readAt ?? (plan.completedCount > 0 ? plan.updatedAt : plan.startedAt),
        title: plan.name,
        subtitle: `${BIBLE_PLAN_TYPE_LABELS[plan.planType]} · ${plan.completedCount}/${TOTAL_BIBLE_CHAPTERS} capítulos`,
        position:
          plan.lastRead && lastBook
            ? `Última leitura em ${lastBook.namePt} ${plan.lastRead.chapter} · ${plan.completedCount}/${TOTAL_BIBLE_CHAPTERS} capítulos`
            : `${plan.completedCount} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos`,
        next: nextHint,
        remainingLabel: formatRemainingReadingTime(bibleMinutes),
        percentage: Number(((plan.completedCount / TOTAL_BIBLE_CHAPTERS) * 100).toFixed(1)),
        href: `/bible?${params}`,
        focusHref: '/reading?log=1',
        switchLabel: shortBibleLabel,
      });
    }
  }

  if (series?.type === 'series' && series.status === 'in_progress') {
    const current = series.details.currentEpisode ?? 0;
    const total = series.details.totalEpisodes ?? 0;
    const next = total > 0 ? Math.min(total, current + 1) : current + 1;
    activities.push({
      kind: 'series',
      id: series.id,
      updatedAt: series.updatedAt,
      title: series.title,
      subtitle: series.details.creator ?? 'Série em andamento',
      position: total
        ? `${current} de ${total} episódios assistidos`
        : `${current} episódios assistidos`,
      ...(total === 0 || current < total ? { next: `Próximo episódio: ${next}` } : {}),
      percentage: total ? Math.round((current / total) * 100) : null,
      href: `/media?item=${encodeURIComponent(series.id)}`,
      focusHref: '/reading?log=1',
      switchLabel: series.title,
      coverUrl: series.coverUrl ?? null,
    });
  }

  return sortLibraryItemsDesc(activities);
}
