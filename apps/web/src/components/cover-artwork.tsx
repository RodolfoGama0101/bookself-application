'use client';

import { getCoverImageUrl } from '@bookself/shared';
import { type ReactNode, useEffect, useRef, useState } from 'react';

const MAX_LOADED_COVER_URLS = 400;
const loadedCoverUrls = new Set<string>();

function rememberLoadedCoverUrl(url: string) {
  if (!url) return;
  if (loadedCoverUrls.has(url)) {
    loadedCoverUrls.delete(url);
  } else if (loadedCoverUrls.size >= MAX_LOADED_COVER_URLS) {
    const oldest = loadedCoverUrls.values().next().value;
    if (oldest !== undefined) {
      loadedCoverUrls.delete(oldest);
    }
  }
  loadedCoverUrls.add(url);
}

interface CoverArtworkProps {
  coverUrl?: string | null;
  title: string;
  width: number;
  height: number;
  priority?: boolean;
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
  priority = false,
  fallback,
}: Omit<CoverArtworkProps, 'coverUrl'> & { original: string }) {
  const variants = [1, 2].map((density) => getCoverImageUrl(original, width * density) ?? original);
  const primarySrc = variants[0] ?? original;
  const initiallyCached = loadedCoverUrls.has(primarySrc) || loadedCoverUrls.has(original);

  const container = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [nearViewport, setNearViewport] = useState(priority || initiallyCached);
  const [attempt, setAttempt] = useState<'sized' | 'original' | 'failed'>('sized');
  const [loaded, setLoaded] = useState(initiallyCached);
  const [wasCachedOnMount] = useState(initiallyCached);

  useEffect(() => {
    if (nearViewport) return;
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
      { rootMargin: '320px 0px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport]);

  useEffect(() => {
    if (!nearViewport || attempt === 'failed') return;
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      rememberLoadedCoverUrl(img.currentSrc || primarySrc);
      rememberLoadedCoverUrl(primarySrc);
      setLoaded(true);
    }
  }, [attempt, nearViewport, primarySrc]);

  const useVariants = attempt === 'sized' && variants.some((variant) => variant !== original);

  return (
    <div ref={container} className="relative h-full w-full">
      {attempt === 'failed' ? (
        <div className="h-full w-full">{fallback}</div>
      ) : !loaded ? (
        <div aria-hidden="true" className="skeleton-shimmer h-full w-full bg-surface-subtle" />
      ) : null}

      {nearViewport && attempt !== 'failed' ? (
        <img
          ref={imgRef}
          key={attempt}
          src={useVariants ? primarySrc : original}
          srcSet={
            useVariants
              ? variants.map((url, index) => `${url} ${index + 1}x`).join(', ')
              : undefined
          }
          alt={`Capa de ${title}`}
          width={width}
          height={height}
          loading={priority ? 'eager' : 'lazy'}
          fetchPriority={priority ? 'high' : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(event) => {
            rememberLoadedCoverUrl(event.currentTarget.currentSrc || primarySrc);
            rememberLoadedCoverUrl(attempt === 'original' ? original : primarySrc);
            setLoaded(true);
          }}
          onError={(event) => {
            loadedCoverUrls.delete(primarySrc);
            loadedCoverUrls.delete(original);
            setLoaded(false);
            setAttempt(
              useVariants && event.currentTarget.currentSrc !== original ? 'original' : 'failed',
            );
          }}
          className={`absolute inset-0 h-full w-full object-cover ${
            wasCachedOnMount
              ? ''
              : 'transition-opacity duration-200 ease-out motion-reduce:transition-none'
          } ${loaded ? 'opacity-100' : 'opacity-0'}`}
          aria-hidden={!loaded || undefined}
        />
      ) : null}
    </div>
  );
}
