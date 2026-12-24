'use client';

import { CoverArtwork } from '@/components/cover-artwork';
import { cn } from '@/lib/utils';

export type BookCoverSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface BookCoverProps {
  title: string;
  author?: string;
  coverUrl?: string | null;
  size?: BookCoverSize;
  priority?: boolean;
  className?: string;
}

const COVER_SIZES: Record<BookCoverSize, { width: number; height: number; radius: string }> = {
  xs: { width: 44, height: 64, radius: 'rounded-md' },
  sm: { width: 52, height: 78, radius: 'rounded-lg' },
  md: { width: 76, height: 114, radius: 'rounded-lg' },
  lg: { width: 96, height: 144, radius: 'rounded-xl' },
  xl: { width: 116, height: 174, radius: 'rounded-xl' },
};

const FALLBACK_PALETTES = [
  'from-[#1E3A8A] to-[#172554] text-[#EFF6FF]',
  'from-[#0F4C5C] to-[#0A323D] text-[#ECFEFF]',
  'from-[#334155] to-[#1E293B] text-[#F8FAFC]',
  'from-[#4C1D95] to-[#2E1065] text-[#F5F3FF]',
  'from-[#1F4E46] to-[#13312C] text-[#ECFDF5]',
] as const;

function pickPalette(title: string): string {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTES[hash % FALLBACK_PALETTES.length] ?? FALLBACK_PALETTES[0];
}

export function BookCover({
  title,
  author,
  coverUrl,
  size = 'md',
  priority = false,
  className,
}: BookCoverProps) {
  const { width, height, radius } = COVER_SIZES[size];
  const palette = pickPalette(title || 'Livro');

  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden border border-border/80 bg-surface-subtle transition-transform duration-200 [transition-timing-function:var(--ease-editorial)] group-hover:-translate-y-0.5 group-hover:scale-[1.03]',
        radius,
        className,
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
              palette,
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
            {author && size !== 'xs' ? (
              <span className="truncate text-[9px] font-medium opacity-75">{author}</span>
            ) : null}
          </div>
        }
      />

      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-1.5 bg-gradient-to-r from-black/25 via-black/10 to-transparent"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-black/10 dark:ring-white/10"
      />
    </div>
  );
}
