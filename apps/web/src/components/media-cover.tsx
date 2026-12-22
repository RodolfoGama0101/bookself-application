'use client';

import type { CatalogMediaType } from '@bookself/shared';
import { Film, Music, Tv } from 'lucide-react';
import { CoverArtwork } from '@/components/cover-artwork';
import { cn } from '@/lib/utils';

export type MediaCoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'poster';

export interface MediaCoverProps {
  type: CatalogMediaType;
  title: string;
  creator?: string | null;
  coverUrl?: string | null;
  size?: MediaCoverSize;
  framed?: boolean;
  priority?: boolean;
  className?: string;
}

const POSTER_SIZES: Record<MediaCoverSize, { width: number; height: number; radius: string }> = {
  xs: { width: 40, height: 60, radius: 'rounded-md' },
  sm: { width: 56, height: 84, radius: 'rounded-lg' },
  md: { width: 80, height: 120, radius: 'rounded-lg' },
  lg: { width: 96, height: 144, radius: 'rounded-xl' },
  poster: { width: 120, height: 180, radius: 'rounded-xl' },
};

const SQUARE_SIZES: Record<MediaCoverSize, { width: number; height: number; radius: string }> = {
  xs: { width: 48, height: 48, radius: 'rounded-md' },
  sm: { width: 64, height: 64, radius: 'rounded-lg' },
  md: { width: 80, height: 80, radius: 'rounded-lg' },
  lg: { width: 112, height: 112, radius: 'rounded-xl' },
  poster: { width: 120, height: 120, radius: 'rounded-xl' },
};

const FRAME_PADDING: Record<MediaCoverSize, string> = {
  xs: 'p-1 rounded-lg',
  sm: 'p-1 rounded-xl',
  md: 'p-1.5 rounded-xl',
  lg: 'p-2 rounded-2xl',
  poster: 'p-2 rounded-2xl',
};

const FALLBACK_STYLES: Record<CatalogMediaType, string> = {
  movie: 'from-[#1E3A8A] to-[#172554] text-[#EFF6FF]',
  series: 'from-[#0369A1] to-[#0C4A6E] text-[#F0F9FF]',
  music: 'from-[#0F766E] to-[#134E4A] text-[#F0FDFA]',
};

export function MediaCover({
  type,
  title,
  creator,
  coverUrl,
  size = 'md',
  framed,
  priority = false,
  className,
}: MediaCoverProps) {
  const { width, height, radius } = (type === 'music' ? SQUARE_SIZES : POSTER_SIZES)[size];
  const Icon = type === 'movie' ? Film : type === 'series' ? Tv : Music;
  const showFrame = type === 'music' && (framed ?? size !== 'xs');

  const artwork = (
    <div
      aria-hidden="true"
      className={cn(
        'relative shrink-0 overflow-hidden border border-border/80 bg-surface-subtle',
        radius,
        !showFrame && className,
      )}
      style={{ width, height }}
    >
      <CoverArtwork
        coverUrl={coverUrl}
        title={title}
        width={width}
        height={height}
        priority={priority}
        fallback={
          <div
            className={cn(
              'flex h-full w-full flex-col justify-between bg-gradient-to-br p-2 select-none',
              FALLBACK_STYLES[type],
            )}
          >
            <span
              className={cn(
                'font-semibold leading-tight tracking-tight line-clamp-3',
                size === 'xs' ? 'text-[8px]' : size === 'sm' ? 'text-[10px]' : 'text-[11px]',
              )}
            >
              {title || 'Sem título'}
            </span>
            <div className="flex items-center justify-between gap-1">
              {creator && size !== 'xs' ? (
                <span className="truncate text-[9px] font-medium">{creator}</span>
              ) : (
                <span />
              )}
              <Icon aria-hidden="true" className="h-3 w-3 shrink-0 opacity-85" />
            </div>
          </div>
        }
      />

      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-black/10 dark:ring-white/10"
      />
    </div>
  );

  if (!showFrame) {
    return artwork;
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-border/90 bg-surface-subtle',
        FRAME_PADDING[size],
        className,
      )}
    >
      {artwork}
    </div>
  );
}
