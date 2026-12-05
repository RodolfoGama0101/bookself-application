'use client';

import { getCoverImageUrl } from '@bookself/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';

interface CoverArtworkProps {
  coverUrl?: string | null;
  title: string;
  width: number;
  height: number;
  fallback: ReactNode;
}

export function CoverArtwork({ coverUrl, ...props }: CoverArtworkProps) {
  const original = getCoverImageUrl(coverUrl);
  return original ? <RemoteCover key={original} original={original} {...props} /> : props.fallback;
}

function RemoteCover({
  original,
  title,
  width,
  height,
  fallback,
}: Omit<CoverArtworkProps, 'coverUrl'> & { original: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const [attempt, setAttempt] = useState<'sized' | 'original' | 'failed'>('sized');
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const variants = [1, 2, 3].map(
    (density) => getCoverImageUrl(original, width * density) ?? original,
  );
  const useVariants = attempt === 'sized' && variants.some((variant) => variant !== original);

  return (
    <div ref={container} className="relative h-full w-full">
      <div className="h-full w-full" aria-hidden={loaded || undefined}>
        {fallback}
      </div>
      {nearViewport && attempt !== 'failed' ? (
        <img
          key={attempt}
          src={useVariants ? (variants[0] ?? original) : original}
          srcSet={
            useVariants
              ? variants.map((url, index) => `${url} ${index + 1}x`).join(', ')
              : undefined
          }
          alt={`Capa de ${title}`}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={(event) => {
            setLoaded(false);
            setAttempt(
              useVariants && event.currentTarget.currentSrc !== original ? 'original' : 'failed',
            );
          }}
          className={`absolute inset-0 h-full w-full object-cover ${loaded ? '' : 'opacity-0'}`}
          aria-hidden={!loaded || undefined}
        />
      ) : null}
    </div>
  );
}
