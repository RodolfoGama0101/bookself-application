import { type getStatusTone, type MediaType } from '@bookself/shared';
import type { BadgeProps } from '@/components/ui/badge';

export const MEDIA_TYPE_OPTIONS: Array<{ value: MediaType; label: string }> = [
  { value: 'book', label: 'Livros' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
];

export const MEDIA_TYPE_SINGULAR: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
};

export const BADGE_VARIANT_BY_TONE: Record<
  ReturnType<typeof getStatusTone>,
  BadgeProps['variant']
> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

export function formatAllowedTypesSummary(allowedTypes: readonly MediaType[]): string {
  if (allowedTypes.length === 0) return 'Coleção mista (todas as mídias)';
  return allowedTypes
    .map((mt) => MEDIA_TYPE_OPTIONS.find((o) => o.value === mt)?.label ?? mt)
    .join(', ');
}

export function toggleTypeInList(list: MediaType[], target: MediaType): MediaType[] {
  return list.includes(target) ? list.filter((t) => t !== target) : [...list, target];
}
