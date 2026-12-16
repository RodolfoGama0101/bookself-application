'use client';

import {
  buildCollectionMonogram,
  type CollectionPreviewSlot,
  type MediaType,
} from '@bookself/shared';
import { BookOpen, Film, Layers, Music, Tv } from 'lucide-react';
import { CoverArtwork } from '@/components/cover-artwork';
import { cn } from '@/lib/utils';

export type CollectionMosaicSize = 'sm' | 'md' | 'lg';

export interface CollectionMosaicProps {
  items: readonly CollectionPreviewSlot[];
  name: string;
  totalCount?: number;
  size?: CollectionMosaicSize;
  className?: string;
}

const SIZE_CONFIG: Record<
  CollectionMosaicSize,
  { frameClass: string; radiusClass: string; cellSize: number; monogramClass: string }
> = {
  sm: {
    frameClass: 'h-14 w-14',
    radiusClass: 'rounded-xl',
    cellSize: 28,
    monogramClass: 'text-base',
  },
  md: {
    frameClass: 'h-20 w-20',
    radiusClass: 'rounded-xl',
    cellSize: 40,
    monogramClass: 'text-xl',
  },
  lg: {
    frameClass: 'h-28 w-28',
    radiusClass: 'rounded-2xl',
    cellSize: 56,
    monogramClass: 'text-3xl',
  },
};

const CELL_PALETTES: Record<MediaType, string> = {
  book: 'from-[#1E3A8A] to-[#172554] text-[#EFF6FF]',
  movie: 'from-[#102657] to-[#234CD4] text-[#EFF6FF]',
  series: 'from-[#0369A1] to-[#0C4A6E] text-[#F0F9FF]',
  music: 'from-[#0F766E] to-[#134E4A] text-[#F0FDFA]',
};

function MediaTypeMiniIcon({ type, className }: { type: MediaType; className?: string }) {
  if (type === 'book') return <BookOpen className={className} aria-hidden="true" />;
  if (type === 'movie') return <Film className={className} aria-hidden="true" />;
  if (type === 'series') return <Tv className={className} aria-hidden="true" />;
  return <Music className={className} aria-hidden="true" />;
}

export function CollectionMosaic({
  items,
  name,
  totalCount,
  size = 'md',
  className,
}: CollectionMosaicProps) {
  const { frameClass, radiusClass, cellSize, monogramClass } = SIZE_CONFIG[size];
  const visible = items.slice(0, 4);
  const monogram = buildCollectionMonogram(name);
  const effectiveTotal = Math.max(totalCount ?? visible.length, visible.length);
  const extraCount = Math.max(0, effectiveTotal - 4);

  if (visible.length === 0) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'relative shrink-0 overflow-hidden border border-primary/25 bg-gradient-to-br from-[#102657] via-[#1B3A7A] to-[#234CD4] text-white shadow-sm select-none',
          frameClass,
          radiusClass,
          className,
        )}
      >
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(166,198,255,0.28),transparent_55%)]" />
        <div className="relative flex h-full w-full flex-col justify-between p-2">
          <span
            className={cn(
              'font-serif font-bold tracking-tight leading-none text-white',
              monogramClass,
            )}
          >
            {monogram}
          </span>
          <div className="flex items-center justify-end">
            <Layers className="h-3.5 w-3.5 text-white/75" aria-hidden="true" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        'relative shrink-0 overflow-hidden border border-border bg-surface-subtle shadow-sm',
        frameClass,
        radiusClass,
        className,
      )}
    >
      <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-0.5 bg-border/60 p-0.5">
        {Array.from({ length: 4 }, (_, idx) => {
          const slot = visible[idx];
          if (slot) {
            return (
              <div
                key={`${slot.id}-${idx}`}
                className="relative h-full w-full overflow-hidden rounded-[4px] bg-surface-subtle"
              >
                <CoverArtwork
                  coverUrl={slot.coverUrl}
                  title={slot.title}
                  width={cellSize}
                  height={cellSize}
                  fallback={
                    <div
                      className={cn(
                        'flex h-full w-full flex-col justify-between bg-gradient-to-br p-1 select-none',
                        CELL_PALETTES[slot.type],
                      )}
                    >
                      <span className="font-serif text-[8px] font-semibold leading-tight line-clamp-2">
                        {slot.title || 'Sem título'}
                      </span>
                      <MediaTypeMiniIcon type={slot.type} className="h-2.5 w-2.5 opacity-80" />
                    </div>
                  }
                />
              </div>
            );
          }

          return (
            <div
              key={`empty-${idx}`}
              className="flex h-full w-full items-center justify-center rounded-[4px] bg-gradient-to-br from-[#EEF4FF] to-[#DCE7FA] text-[#234CD4]/75 dark:from-[#15284A] dark:to-[#0F1E37] dark:text-[#78AAFF]/70 select-none"
            >
              {idx === visible.length ? (
                <span className="font-serif text-[10px] font-bold tracking-tight">{monogram}</span>
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-current opacity-35" />
              )}
            </div>
          );
        })}
      </div>

      {extraCount > 0 ? (
        <span className="font-metric pointer-events-none absolute bottom-1 right-1 rounded-md bg-[#102657]/90 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm ring-1 ring-white/20 tabular-nums">
          +{extraCount}
        </span>
      ) : null}
    </div>
  );
}
