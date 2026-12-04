'use client';

import type { CatalogMediaType } from '@bookself/shared';
import { Film, Music, Tv } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

export type MediaCoverSize = 'xs' | 'sm' | 'md' | 'lg';

export interface MediaCoverProps {
  type: CatalogMediaType;
  title: string;
  creator?: string | null;
  coverUrl?: string | null;
  size?: MediaCoverSize;
  className?: string;
}

const POSTER_SIZE_CLASSES: Record<MediaCoverSize, string> = {
  xs: 'h-14 w-10 rounded-md',
  sm: 'h-[78px] w-[52px] rounded-lg',
  md: 'h-[108px] w-[72px] rounded-lg',
  lg: 'h-[144px] w-[96px] rounded-xl',
};

const SQUARE_SIZE_CLASSES: Record<MediaCoverSize, string> = {
  xs: 'h-12 w-12 rounded-md',
  sm: 'h-16 w-16 rounded-lg',
  md: 'h-20 w-20 rounded-xl',
  lg: 'h-28 w-28 rounded-xl',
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
  className,
}: MediaCoverProps) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [coverUrl]);

  const trimmedUrl = coverUrl?.trim() ?? '';
  const showImage = trimmedUrl.length > 0 && !imageFailed;
  const sizeClass = type === 'music' ? SQUARE_SIZE_CLASSES[size] : POSTER_SIZE_CLASSES[size];
  const Icon = type === 'movie' ? Film : type === 'series' ? Tv : Music;

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden border border-border/80 bg-surface-subtle shadow-sm',
        sizeClass,
        className,
      )}
    >
      {showImage ? (
        <img
          src={trimmedUrl}
          alt={`Capa de ${title}`}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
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
              <span className="truncate text-[9px] font-medium opacity-75">{creator}</span>
            ) : (
              <span />
            )}
            <Icon className="h-3 w-3 shrink-0 opacity-85" />
          </div>
        </div>
      )}

      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-black/10 dark:ring-white/10"
      />
    </div>
  );
}
