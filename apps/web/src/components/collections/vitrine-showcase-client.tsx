'use client';

import {
  extractApiErrorMessage,
  formatCollectionTypeBreakdown,
  getStatusTone,
  isAbortError,
  MEDIA_STATUS_LABELS as STATUS_LABELS,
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
import { PageSkeleton } from '@/components/ui/page-skeleton';
import { Progress } from '@/components/ui/progress';
import { createWebApiClient } from '@/lib/api';
import type { SharedCollectionShowcase } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const MEDIA_TYPE_OPTIONS: Array<{ value: MediaType; label: string }> = [
  { value: 'book', label: 'Livros' },
  { value: 'movie', label: 'Filmes' },
  { value: 'series', label: 'Séries' },
];

const MEDIA_TYPE_SINGULAR: Record<MediaType, string> = {
  book: 'Livro',
  movie: 'Filme',
  series: 'Série',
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

  const loadShowcase = useCallback(
    async (signal?: AbortSignal) => {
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
          ...(signal ? { signal } : {}),
        });
        if (signal?.aborted) return;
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
        if (signal?.aborted || isAbortError(err)) return;
        setShowcase(null);
        setError(extractApiErrorMessage(err, 'Erro de conexão ao carregar a vitrine pública.'));
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [client, shareId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadShowcase(controller.signal);
    return () => {
      controller.abort();
    };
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
    return <PageSkeleton variant="vitrine" label="Carregando vitrine…" />;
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
      <Alert tone="error">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <span>{error ?? 'Não foi possível exibir a vitrine.'}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="w-full shrink-0 sm:w-auto"
            onClick={() => void loadShowcase()}
          >
            Tentar novamente
          </Button>
        </div>
      </Alert>
    );
  }

  const completionPct =
    showcase.itemCount > 0 ? Math.round((showcase.completedCount / showcase.itemCount) * 100) : 0;
  const breakdown = formatCollectionTypeBreakdown(showcase.typeCounts);

  return (
    <div className="space-y-6">
      <Card className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <CollectionMosaic
              items={showcase.previewItems}
              name={showcase.name}
              totalCount={showcase.itemCount}
              size="lg"
              priority
            />
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">Vitrine pública</Badge>
                {breakdown.map((entry) => (
                  <Badge key={entry.type} variant="outline" className="font-metric">
                    {entry.label}
                  </Badge>
                ))}
              </div>
              <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {showcase.name}
              </h1>
              {showcase.description ? (
                <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  {showcase.description}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Snapshot compartilhado em {formatDatePt(showcase.sharedAt)} · Atualizado em{' '}
                {formatDatePt(showcase.updatedAt)}
              </p>
            </div>
          </div>

          <Button asChild size="sm" variant="outline" className="shrink-0">
            <Link href="/">
              <span>Abrir Bookself</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>

        <div className="mt-6 grid grid-cols-1 divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-subtle/50 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Total na estante</p>
            <p className="font-metric mt-1 text-2xl font-semibold text-foreground">
              {showcase.itemCount} {showcase.itemCount === 1 ? 'item' : 'itens'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {breakdown.length > 0 ? breakdown.map((b) => b.label).join(' · ') : 'Sem mídias'}
            </p>
          </div>

          <div className="space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-muted-foreground">Concluídos</p>
              <span className="font-metric text-sm font-semibold text-foreground">
                {completionPct}%
              </span>
            </div>
            <Progress
              value={completionPct}
              tone="success"
              size="sm"
              label={`Progresso de conclusão da vitrine ${showcase.name}`}
              valueText={`${completionPct}%`}
            />
            <p className="font-metric text-xs text-muted-foreground">
              {showcase.completedCount} de {showcase.itemCount}{' '}
              {showcase.itemCount === 1 ? 'obra finalizada' : 'obras finalizadas'}
            </p>
          </div>

          <div className="p-4">
            <p className="text-xs font-medium text-muted-foreground">Nota média</p>
            <p className="font-metric mt-1 flex items-center gap-1.5 text-2xl font-semibold text-foreground">
              <Star className="h-5 w-5 text-warning" aria-hidden="true" />
              <span>
                {showcase.averageRating !== null ? showcase.averageRating.toFixed(1) : '—'}
              </span>
            </p>
            <p className="font-metric mt-1 text-xs text-muted-foreground">
              {showcase.ratedCount > 0
                ? `Baseado em ${showcase.ratedCount} ${showcase.ratedCount === 1 ? 'avaliação' : 'avaliações'}`
                : 'Ainda sem avaliações'}
            </p>
          </div>
        </div>
      </Card>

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
              option.value === 'all'
                ? showcase.items.length
                : showcase.truncated
                  ? showcase.items.filter((item) => item.type === option.value).length
                  : showcase.typeCounts[option.value];
            const selected = typeFilter === option.value;
            return (
              <Button
                key={option.value}
                type="button"
                variant={selected ? 'secondary' : 'outline'}
                size="sm"
                aria-pressed={selected}
                onClick={() => setTypeFilter(option.value)}
                className={cn(
                  'font-metric min-h-9 text-xs',
                  selected && 'border-foreground/30 font-medium text-foreground',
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
          {filteredItems.map((item, idx) => (
            <Card key={item.id}>
              <CardContent className="flex items-start gap-3.5">
                {item.type === 'book' ? (
                  <BookCover
                    title={item.title}
                    author={item.subtitle ?? undefined}
                    coverUrl={item.coverUrl}
                    size="sm"
                    priority={idx < 4}
                  />
                ) : (
                  <MediaCover
                    type={item.type}
                    title={item.title}
                    creator={item.subtitle}
                    coverUrl={item.coverUrl}
                    size="sm"
                    priority={idx < 4}
                  />
                )}

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{MEDIA_TYPE_SINGULAR[item.type]}</Badge>
                    <Badge variant={BADGE_VARIANT_BY_TONE[getStatusTone(item.status)]}>
                      {STATUS_LABELS[item.status]}
                    </Badge>
                    {item.rating ? (
                      <Badge variant="muted" className="font-metric gap-1">
                        <Star className="h-3 w-3 text-warning" aria-hidden="true" />
                        <span>{item.rating}/5</span>
                      </Badge>
                    ) : null}
                  </div>

                  <p className="break-words text-base font-semibold leading-snug text-foreground">
                    {item.title}
                  </p>
                  {item.subtitle ? (
                    <p className="break-words text-xs text-muted-foreground">{item.subtitle}</p>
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
