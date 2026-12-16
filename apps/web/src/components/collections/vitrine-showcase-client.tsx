'use client';

import {
  extractApiErrorMessage,
  formatCollectionTypeBreakdown,
  getStatusTone,
  type MediaStatus,
  type MediaType,
} from '@bookself/shared';
import { ArrowRight, Layers, Lock, Star } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookCover } from '@/components/book-cover';
import { CollectionMosaic } from '@/components/collections/collection-mosaic';
import { MediaCover } from '@/components/media-cover';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { createWebApiClient } from '@/lib/api';
import type { SharedCollectionShowcase } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const MEDIA_TYPE_OPTIONS: Array<{ value: MediaType; label: string }> = [
  { value: 'book', label: 'Livros' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
  { value: 'music', label: 'Músicas' },
];

const MEDIA_TYPE_SINGULAR: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

const STATUS_LABELS: Record<MediaStatus, string> = {
  planned: 'Planejado',
  in_progress: 'Em andamento',
  completed: 'Concluído',
  paused: 'Pausado',
  dropped: 'Abandonado',
};

const BADGE_VARIANT_BY_TONE: Record<ReturnType<typeof getStatusTone>, BadgeProps['variant']> = {
  primary: 'secondary',
  muted: 'muted',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

function formatDatePt(raw: string): string {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(
    parsed,
  );
}

export function VitrineShowcaseClient() {
  const searchParams = useSearchParams();
  const shareId = searchParams.get('id')?.trim() ?? '';

  const client = useMemo(() => createWebApiClient(), []);
  const [showcase, setShowcase] = useState<SharedCollectionShowcase | null>(null);
  const [loading, setLoading] = useState(Boolean(shareId));
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<'all' | MediaType>('all');

  const loadShowcase = useCallback(async () => {
    if (!shareId) {
      setShowcase(null);
      setLoading(false);
      setNotFound(false);
      setError(null);
      return;
    }

    setLoading(true);
    setNotFound(false);
    setError(null);
    try {
      const res = await client.GET('/v1/shared/collections/{shareId}', {
        params: { path: { shareId } },
      });
      if (res.response.status === 404 || res.response.status === 400) {
        setShowcase(null);
        setNotFound(true);
        return;
      }
      if (res.error || !res.response.ok || !res.data) {
        setShowcase(null);
        setError(
          extractApiErrorMessage(res.error, 'Não foi possível carregar esta vitrine no momento.'),
        );
        return;
      }
      setShowcase(res.data);
    } catch (err) {
      setShowcase(null);
      setError(extractApiErrorMessage(err, 'Erro de conexão ao carregar a vitrine pública.'));
    } finally {
      setLoading(false);
    }
  }, [client, shareId]);

  useEffect(() => {
    void loadShowcase();
  }, [loadShowcase]);

  const filteredItems = useMemo(() => {
    if (!showcase) return [];
    if (typeFilter === 'all') return showcase.items;
    return showcase.items.filter((item) => item.type === typeFilter);
  }, [showcase, typeFilter]);

  if (!shareId) {
    return (
      <EmptyState
        icon={Layers}
        title="Nenhuma vitrine selecionada"
        description="Use um link completo de vitrine compartilhada do Bookself para visualizar uma coleção."
        action={
          <Button asChild size="sm">
            <Link href="/">
              <span>Ir para o Bookself</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        }
      />
    );
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-52 w-full rounded-2xl" />
        <div className="grid gap-3 md:grid-cols-2">
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <EmptyState
        icon={Lock}
        title="Vitrine indisponível ou revogada"
        description="Este link não está mais ativo. O autor pode ter revogado o compartilhamento ou removido a coleção."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/">
              <span>Conhecer o Bookself</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        }
      />
    );
  }

  if (error || !showcase) {
    return (
      <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
        <span>{error ?? 'Não foi possível exibir a vitrine.'}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void loadShowcase()}>
          Tentar novamente
        </Button>
      </Alert>
    );
  }

  const completionPct =
    showcase.itemCount > 0 ? Math.round((showcase.completedCount / showcase.itemCount) * 100) : 0;
  const breakdown = formatCollectionTypeBreakdown(showcase.typeCounts);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-feature bg-feature p-5 text-feature-foreground shadow-sm sm:p-7">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <CollectionMosaic
              items={showcase.previewItems}
              name={showcase.name}
              totalCount={showcase.itemCount}
              size="lg"
            />
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-feature-accent">
                  Vitrine somente leitura
                </span>
                {breakdown.map((entry) => (
                  <span
                    key={entry.type}
                    className="font-metric inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-feature-foreground tabular-nums"
                  >
                    {entry.label}
                  </span>
                ))}
              </div>
              <h1 className="font-serif text-2xl font-bold tracking-tight text-white sm:text-3xl break-words">
                {showcase.name}
              </h1>
              {showcase.description ? (
                <p className="max-w-2xl text-sm leading-relaxed text-feature-muted">
                  {showcase.description}
                </p>
              ) : null}
              <p className="text-xs text-feature-muted">
                Snapshot compartilhado em {formatDatePt(showcase.sharedAt)} · Atualizado em{' '}
                {formatDatePt(showcase.updatedAt)}
              </p>
            </div>
          </div>

          <Button
            asChild
            size="sm"
            variant="outline"
            className="shrink-0 border-white/25 bg-white/10 text-white hover:bg-white/20"
          >
            <Link href="/">
              <span>Abrir Bookself</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-feature-accent">
              Total na estante
            </p>
            <p className="font-metric mt-1 text-2xl font-bold text-white tabular-nums">
              {showcase.itemCount} {showcase.itemCount === 1 ? 'item' : 'itens'}
            </p>
            <p className="mt-1 text-xs text-feature-muted">
              {breakdown.length > 0 ? breakdown.map((b) => b.label).join(' · ') : 'Sem mídias'}
            </p>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-feature-accent">
                Concluídos
              </p>
              <span className="font-metric text-sm font-bold text-white tabular-nums">
                {completionPct}%
              </span>
            </div>
            <Progress
              value={completionPct}
              tone="feature"
              size="sm"
              label={`Progresso de conclusão da vitrine ${showcase.name}`}
              valueText={`${completionPct}%`}
            />
            <p className="text-xs text-feature-muted tabular-nums">
              {showcase.completedCount} de {showcase.itemCount}{' '}
              {showcase.itemCount === 1 ? 'obra finalizada' : 'obras finalizadas'}
            </p>
          </div>

          <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-feature-accent">
              Nota média
            </p>
            <p className="font-metric mt-1 flex items-center gap-1.5 text-2xl font-bold text-white tabular-nums">
              <Star className="h-5 w-5 text-feature-accent" aria-hidden="true" />
              <span>
                {showcase.averageRating !== null ? showcase.averageRating.toFixed(1) : '—'}
              </span>
            </p>
            <p className="mt-1 text-xs text-feature-muted tabular-nums">
              {showcase.ratedCount > 0
                ? `Baseado em ${showcase.ratedCount} ${showcase.ratedCount === 1 ? 'avaliação' : 'avaliações'}`
                : 'Ainda sem avaliações'}
            </p>
          </div>
        </div>
      </section>

      {showcase.truncated ? (
        <Alert tone="info">
          Esta vitrine pública exibe os {showcase.items.length} itens mais recentes dos{' '}
          {showcase.itemCount} registrados na coleção.
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([{ value: 'all', label: 'Todos' }, ...MEDIA_TYPE_OPTIONS] as const).map((option) => {
            const count =
              option.value === 'all' ? showcase.items.length : showcase.typeCounts[option.value];
            const selected = typeFilter === option.value;
            return (
              <Button
                key={option.value}
                type="button"
                variant="ghost"
                size="bare"
                aria-pressed={selected}
                onClick={() => setTypeFilter(option.value)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors tabular-nums',
                  selected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label} ({count})
              </Button>
            );
          })}
        </div>
      </div>

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="Nenhum item nesta categoria"
          description="Selecione outra mídia acima para explorar os itens incluídos nesta vitrine."
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredItems.map((item) => (
            <Card key={item.id}>
              <CardContent className="flex items-start gap-3.5">
                {item.type === 'book' ? (
                  <BookCover
                    title={item.title}
                    author={item.subtitle ?? undefined}
                    coverUrl={item.coverUrl}
                    size="sm"
                  />
                ) : (
                  <MediaCover
                    type={item.type}
                    title={item.title}
                    creator={item.subtitle}
                    coverUrl={item.coverUrl}
                    size="sm"
                  />
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{MEDIA_TYPE_SINGULAR[item.type]}</Badge>
                    <Badge variant={BADGE_VARIANT_BY_TONE[getStatusTone(item.status)]}>
                      {STATUS_LABELS[item.status]}
                    </Badge>
                    {item.rating ? (
                      <Badge variant="muted" className="font-metric gap-1 tabular-nums">
                        <Star className="h-3 w-3" aria-hidden="true" />
                        <span>{item.rating}/5</span>
                      </Badge>
                    ) : null}
                  </div>

                  <p className="font-serif text-base font-bold leading-snug text-foreground break-words">
                    {item.title}
                  </p>
                  {item.subtitle ? (
                    <p className="text-xs text-muted-foreground break-words">{item.subtitle}</p>
                  ) : null}

                  {item.tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {item.tags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-border bg-surface-subtle px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
