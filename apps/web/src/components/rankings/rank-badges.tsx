'use client';

import {
  formatAllTimeRankBadge,
  formatYearRankBadge,
  getPrimaryYearRank,
  type ItemRankSummary,
} from '@bookself/shared';
import { Award, Crown } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export interface RankBadgesProps {
  rankSummary: ItemRankSummary | null | undefined;
  className?: string;
}

export function RankBadges({ rankSummary, className }: RankBadgesProps) {
  if (!rankSummary) return null;

  const primaryYear = getPrimaryYearRank(rankSummary);
  const allTimePosition = rankSummary.allTimePosition;
  if (!primaryYear && allTimePosition === null) return null;

  const allYearsTitle =
    rankSummary.years.length > 1
      ? `Rankings anuais: ${rankSummary.years
          .map((entry) => formatYearRankBadge(entry))
          .join(', ')}`
      : primaryYear
        ? `Ranking anual de ${primaryYear.year}`
        : undefined;

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5', className)}>
      {primaryYear ? (
        <Badge
          variant="outline"
          title={allYearsTitle}
          className="font-metric border-border bg-surface-subtle/70 px-2 py-0.5 text-[11px] font-semibold text-foreground"
        >
          <Award aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />
          <span>{formatYearRankBadge(primaryYear)}</span>
          {rankSummary.years.length > 1 ? (
            <span className="text-[10px] font-normal text-muted-foreground">
              +{rankSummary.years.length - 1}
            </span>
          ) : null}
        </Badge>
      ) : null}

      {allTimePosition !== null ? (
        <Badge
          variant="success"
          title="Posição no Ranking da Vida"
          className="font-metric px-2 py-0.5 text-[11px] font-semibold"
        >
          <Crown aria-hidden="true" className="h-3 w-3 shrink-0" />
          <span>{formatAllTimeRankBadge(allTimePosition)}</span>
        </Badge>
      ) : null}
    </span>
  );
}
