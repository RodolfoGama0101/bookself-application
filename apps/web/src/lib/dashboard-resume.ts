import {
  BIBLE_BOOKS,
  calculateBookProgress,
  findNextUnreadChapter,
  sortLibraryItemsDesc,
  TOTAL_BIBLE_CHAPTERS,
} from '@bookself/shared';
import type { BiblePlan, BookItem, MediaItem } from './bookself-provider';

type ResumeKind = 'book' | 'bible' | 'series';

interface ResumeActivity {
  id: string;
  updatedAt: string;
  kind: ResumeKind;
  title: string;
  position: string;
  next?: string;
  percentage: number | null;
  href: string;
  coverUrl?: string | null;
}

export function bookResumeHref(id: string) {
  return `/books?book=${encodeURIComponent(id)}`;
}

export function getDashboardResume(
  books: BookItem[],
  plan: BiblePlan | null,
  series: MediaItem | null,
) {
  const activities: ResumeActivity[] = books
    .filter((book) => book.status === 'in_progress')
    .map((book) => {
      const progress = calculateBookProgress(book.details.currentPage, book.details.totalPages);
      return {
        kind: 'book',
        id: book.id,
        updatedAt: book.updatedAt,
        title: book.title,
        position: `Página ${progress.currentPage} de ${progress.totalPages}`,
        percentage: progress.percentage,
        href: bookResumeHref(book.id),
        coverUrl: book.coverUrl ?? null,
      };
    });

  if (plan?.status === 'active') {
    const next = findNextUnreadChapter(plan.completedChapters, plan.lastRead);
    const lastBook = BIBLE_BOOKS.find((book) => book.code === plan.lastRead?.bookCode);
    if (next) {
      const params = new URLSearchParams({
        plan: plan.id,
        book: next.book.code,
        chapter: String(next.chapter),
      });
      activities.push({
        kind: 'bible',
        id: plan.id,
        updatedAt:
          plan.lastRead?.readAt ?? (plan.completedCount > 0 ? plan.updatedAt : plan.startedAt),
        title: plan.name,
        position:
          plan.lastRead && lastBook
            ? `Última leitura em ${lastBook.namePt} ${plan.lastRead.chapter} · ${plan.completedCount}/${TOTAL_BIBLE_CHAPTERS} capítulos`
            : `${plan.completedCount} de ${TOTAL_BIBLE_CHAPTERS} capítulos lidos`,
        next: `Próximo capítulo: ${next.book.namePt} ${next.chapter}`,
        percentage: Number(((plan.completedCount / TOTAL_BIBLE_CHAPTERS) * 100).toFixed(1)),
        href: `/bible?${params}`,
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
      position: total
        ? `${current} de ${total} episódios assistidos`
        : `${current} episódios assistidos`,
      ...(total === 0 || current < total ? { next: `Próximo episódio: ${next}` } : {}),
      percentage: total ? Math.round((current / total) * 100) : null,
      href: `/media?item=${encodeURIComponent(series.id)}`,
      coverUrl: series.coverUrl ?? null,
    });
  }

  return sortLibraryItemsDesc(activities);
}
