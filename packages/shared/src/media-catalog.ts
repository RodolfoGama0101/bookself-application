import type { DashboardMediaSummaryData } from './dashboard.ts';
import type { MediaStatus, MediaType } from './media.ts';
import type { MediaSearchSuggestion } from './media-search.ts';
import {
  type CatalogMediaType,
  createMediaItemSchema,
  type UpdateMediaItemInput,
} from './schemas.ts';

export interface SeriesProgressPosition {
  season: number;
  episode: number;
}

export interface SeriesProgressMediaLike {
  id?: string;
  type: MediaType;
  status: MediaStatus;
  updatedAt?: string;
  details: {
    currentEpisode?: number | null;
    totalEpisodes?: number | null;
    seriesProgress?: SeriesProgressPosition | null;
  };
}

export interface NextEpisodeUpdate {
  patch: Pick<UpdateMediaItemInput, 'currentEpisode' | 'seriesProgress' | 'status'>;
  displayLabel: string;
  completed: boolean;
}

export function computeNextEpisodeUpdate(item: SeriesProgressMediaLike): NextEpisodeUpdate | null {
  if (item.type !== 'series' || item.status === 'completed') {
    return null;
  }

  const totalEp =
    item.details.totalEpisodes && item.details.totalEpisodes > 0 ? item.details.totalEpisodes : 0;
  const currEp = item.details.currentEpisode ?? null;
  const sp = item.details.seriesProgress ?? null;

  if (sp !== null) {
    if (totalEp > 0 && currEp !== null && currEp >= totalEp) {
      return {
        patch: {
          status: 'completed',
          currentEpisode: totalEp,
          seriesProgress: sp,
        },
        displayLabel: `T${sp.season} · E${sp.episode}`,
        completed: true,
      };
    }

    const nextSeriesProgress: SeriesProgressPosition = {
      season: sp.season,
      episode: Math.min(5000, sp.episode + 1),
    };

    if (currEp !== null || totalEp > 0) {
      const nextCurr =
        totalEp > 0 ? Math.min(totalEp, (currEp ?? 0) + 1) : Math.min(5000, (currEp ?? 0) + 1);
      const completed = totalEp > 0 && nextCurr >= totalEp;
      return {
        patch: {
          currentEpisode: nextCurr,
          seriesProgress: nextSeriesProgress,
          status: completed ? 'completed' : 'in_progress',
        },
        displayLabel: `T${nextSeriesProgress.season} · E${nextSeriesProgress.episode}`,
        completed,
      };
    }

    return {
      patch: {
        seriesProgress: nextSeriesProgress,
        status: 'in_progress',
      },
      displayLabel: `T${nextSeriesProgress.season} · E${nextSeriesProgress.episode}`,
      completed: false,
    };
  }

  if (currEp === null || currEp === 0) {
    const nextCurr = totalEp > 0 ? Math.min(totalEp, 1) : 1;
    const nextSeriesProgress: SeriesProgressPosition = {
      season: 1,
      episode: nextCurr,
    };
    const completed = totalEp > 0 && nextCurr >= totalEp;
    return {
      patch: {
        currentEpisode: nextCurr,
        seriesProgress: nextSeriesProgress,
        status: completed ? 'completed' : 'in_progress',
      },
      displayLabel: `T1 · E${nextCurr}`,
      completed,
    };
  }

  const nextCurr = totalEp > 0 ? Math.min(totalEp, currEp + 1) : Math.min(5000, currEp + 1);
  const completed = totalEp > 0 && nextCurr >= totalEp;
  return {
    patch: {
      currentEpisode: nextCurr,
      status: completed ? 'completed' : 'in_progress',
    },
    displayLabel: `Ep. ${nextCurr}`,
    completed,
  };
}

export interface SeriesPositionDisplay {
  badge: string | null;
  progressLabel: string | null;
  percentage: number | null;
  currentEpisode: number;
  totalEpisodes: number;
}

export function formatSeriesPosition(
  details: SeriesProgressMediaLike['details'],
): SeriesPositionDisplay {
  const totalEp = details.totalEpisodes && details.totalEpisodes > 0 ? details.totalEpisodes : 0;
  const currEp = details.currentEpisode ?? 0;

  let badge: string | null = null;
  if (details.seriesProgress) {
    badge = `T${details.seriesProgress.season} · E${details.seriesProgress.episode}`;
  } else if (currEp > 0 && totalEp === 0) {
    badge = `Ep. ${currEp}`;
  }

  const progressLabel = totalEp > 0 ? `Ep. ${currEp} de ${totalEp}` : null;
  const percentage = totalEp > 0 ? Math.min(100, Math.round((currEp / totalEp) * 100)) : null;

  return {
    badge,
    progressLabel,
    percentage,
    currentEpisode: currEp,
    totalEpisodes: totalEp,
  };
}

export function pickWatchingNowSeries<
  T extends { id: string; type: MediaType; status: MediaStatus; updatedAt: string },
>(items: readonly T[]): T[] {
  return items
    .filter((item) => item.type === 'series' && item.status === 'in_progress')
    .sort((a, b) => {
      const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      if (!Number.isNaN(timeDiff) && timeDiff !== 0) {
        return timeDiff;
      }
      return b.id.localeCompare(a.id);
    });
}

export type MediaTypeCounts = Record<'all' | CatalogMediaType, number | null>;

export interface MediaTypeFilterState {
  type: 'all' | CatalogMediaType;
  status: 'all' | MediaStatus;
  query: string;
  collectionId: string;
}

export function computeMediaTypeCounts(
  items: readonly { type: MediaType }[],
  summary: DashboardMediaSummaryData | null,
  filter: MediaTypeFilterState,
  hasMore: boolean,
): MediaTypeCounts {
  const isUnfiltered =
    filter.status === 'all' && filter.query.trim() === '' && filter.collectionId.trim() === '';

  if (summary && isUnfiltered) {
    return {
      all: summary.total,
      movie: summary.movies,
      series: summary.series,
      music: summary.music,
    };
  }

  if (!hasMore && filter.type === 'all') {
    const counts: MediaTypeCounts = {
      all: items.length,
      movie: 0,
      series: 0,
      music: 0,
    };
    for (const item of items) {
      if (item.type === 'movie' || item.type === 'series' || item.type === 'music') {
        counts[item.type] = (counts[item.type] ?? 0) + 1;
      }
    }
    return counts;
  }

  return {
    all: filter.type === 'all' && !hasMore ? items.length : null,
    movie: filter.type === 'movie' && !hasMore ? items.length : null,
    series: filter.type === 'series' && !hasMore ? items.length : null,
    music: filter.type === 'music' && !hasMore ? items.length : null,
  };
}

export interface DiscoverRecommendationContext {
  mediaType: CatalogMediaType;
  title: string;
  subtitle: string;
}

export function resolveDiscoverRecommendationContext(
  items: readonly { type: MediaType; status: MediaStatus }[],
  activeFilterType: 'all' | CatalogMediaType,
  summary: DashboardMediaSummaryData | null,
): DiscoverRecommendationContext {
  if (activeFilterType === 'movie') {
    return {
      mediaType: 'movie',
      title: 'Descobertas recomendadas',
      subtitle: 'Filmes em alta para sua lista',
    };
  }
  if (activeFilterType === 'series') {
    return {
      mediaType: 'series',
      title: 'Descobertas recomendadas',
      subtitle: 'Séries em destaque para maratonar',
    };
  }
  if (activeFilterType === 'music') {
    return {
      mediaType: 'music',
      title: 'Descobertas recomendadas',
      subtitle: 'Álbuns e faixas recomendados para ouvir',
    };
  }

  if (items.some((item) => item.type === 'series' && item.status === 'in_progress')) {
    return {
      mediaType: 'series',
      title: 'Descobertas recomendadas',
      subtitle: 'Baseado nas séries que você acompanha',
    };
  }

  let movieCount = 0;
  let seriesCount = 0;
  let musicCount = 0;

  if (summary && summary.total > 0) {
    movieCount = summary.movies;
    seriesCount = summary.series;
    musicCount = summary.music;
  } else {
    for (const item of items) {
      if (item.type === 'movie') movieCount += 1;
      else if (item.type === 'series') seriesCount += 1;
      else if (item.type === 'music') musicCount += 1;
    }
  }

  const totalCount = movieCount + seriesCount + musicCount;
  if (totalCount === 0) {
    return {
      mediaType: 'movie',
      title: 'Descobertas recomendadas',
      subtitle: 'Sugestões populares do catálogo para começar',
    };
  }

  if (seriesCount > 0 && seriesCount >= movieCount && seriesCount >= musicCount) {
    return {
      mediaType: 'series',
      title: 'Descobertas recomendadas',
      subtitle: 'Baseado nas séries que você acompanha',
    };
  }

  if (musicCount > movieCount && musicCount > seriesCount) {
    return {
      mediaType: 'music',
      title: 'Descobertas recomendadas',
      subtitle: 'Álbuns e faixas para expandir sua coleção',
    };
  }

  return {
    mediaType: 'movie',
    title: 'Descobertas recomendadas',
    subtitle: 'Filmes em alta combinando com sua lista',
  };
}

export function getExternalMediaKey(type: CatalogMediaType, provider: string, id: string): string {
  return `${type}|${provider}|${id}`;
}

export function filterRecommendedDiscoveries(
  suggestions: readonly MediaSearchSuggestion[],
  savedKeys: ReadonlySet<string>,
  limit = 6,
): MediaSearchSuggestion[] {
  if (limit <= 0) return [];
  const unsaved: MediaSearchSuggestion[] = [];
  const saved: MediaSearchSuggestion[] = [];
  const seen = new Set<string>();

  for (const item of suggestions) {
    const key = getExternalMediaKey(item.type, item.source, item.id);
    if (seen.has(key)) continue;
    seen.add(key);

    if (savedKeys.has(key)) {
      saved.push(item);
    } else {
      unsaved.push(item);
    }
  }

  return [...unsaved, ...saved].slice(0, limit);
}

export function buildCreateMediaInputFromSuggestion(
  suggestion: MediaSearchSuggestion,
  status: MediaStatus = 'planned',
) {
  return createMediaItemSchema.safeParse({
    title: suggestion.title,
    type: suggestion.type,
    externalSource: { provider: suggestion.source, id: suggestion.id },
    coverUrl: suggestion.coverUrl,
    status,
    creator: suggestion.creator,
    releaseYear: suggestion.releaseYear,
    runtimeMinutes: suggestion.type === 'movie' ? suggestion.runtimeMinutes : null,
    totalEpisodes: suggestion.type === 'series' ? suggestion.totalEpisodes : null,
    currentEpisode: suggestion.type === 'series' && suggestion.totalEpisodes ? 0 : null,
    album: suggestion.type === 'music' ? suggestion.album : null,
    totalTracks: suggestion.type === 'music' ? suggestion.totalTracks : null,
    tags: suggestion.genres,
    notes: suggestion.description ?? '',
  });
}
