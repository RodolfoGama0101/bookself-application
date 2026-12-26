import type { BookFormat, MediaStatus, MediaType } from './media.ts';

export const MEDIA_STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export const BOOK_STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Quero ler',
  in_progress: 'Lendo',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

export const BOOK_FORMAT_LABELS: Record<BookFormat, string> = {
  physical: 'Físico',
  ebook: 'E-book',
  audiobook: 'Audiobook',
};

export const MEDIA_TYPE_LABELS: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
};

export function formatShortDatePtBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
  }).format(date);
}

export function formatLongDatePtBr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
