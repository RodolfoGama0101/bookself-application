'use client';

import {
  type CatalogMediaType,
  type DiscoverRecommendationContext,
  filterRecommendedDiscoveries,
  getExternalMediaKey,
  type MediaSearchSuggestion,
} from '@bookself/shared';
import { ArrowRight, Check, Compass, Plus, RefreshCw, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { MediaCover } from '@/components/media-cover';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { MediaItem } from '@/lib/bookself-provider';

const TYPE_LABEL: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const TYPE_CHIP_LABELS: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  series: 'Séries',
};

interface RecommendedDiscoveriesStripProps {
  context: DiscoverRecommendationContext;
  activeType: CatalogMediaType;
  onSelectType: (type: CatalogMediaType) => void;
  suggestions: readonly MediaSearchSuggestion[] | null;
  loading: boolean;
  error: boolean;
  savedLookup: ReadonlyMap<string, MediaItem>;
  savingId: string | null;
  onRetry: () => void;
  onSave: (suggestion: MediaSearchSuggestion) => Promise<void> | void;
  onOpenExplore: (type: CatalogMediaType) => void;
  onOpenDetails?: (suggestion: MediaSearchSuggestion) => void;
}

export function RecommendedDiscoveriesStrip({
  context,
  activeType,
  onSelectType,
  suggestions,
  loading,
  error,
  savedLookup,
  savingId,
  onRetry,
  onSave,
  onOpenExplore,
  onOpenDetails,
}: RecommendedDiscoveriesStripProps) {
  const [recentlySavedKeys, setRecentlySavedKeys] = useState<string[]>([]);

  const orderingSavedKeys = useMemo(() => {
    const keys = new Set<string>(savedLookup.keys());
    for (const key of recentlySavedKeys) {
      keys.delete(key);
    }
    return keys;
  }, [recentlySavedKeys, savedLookup]);

  const items = useMemo(
    () => filterRecommendedDiscoveries(suggestions ?? [], orderingSavedKeys, 6),
    [orderingSavedKeys, suggestions],
  );

  async function handleQuickSave(suggestion: MediaSearchSuggestion) {
    const key = getExternalMediaKey(suggestion.type, suggestion.source, suggestion.id);
    setRecentlySavedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
    await onSave(suggestion);
  }

  return (
    <section
      aria-labelledby="recommended-discoveries-heading"
      className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-0.5">
          <h2
            id="recommended-discoveries-heading"
            className="text-lg font-semibold tracking-tight text-foreground"
          >
            {context.title}
          </h2>
          <p className="text-xs text-muted-foreground sm:text-sm">{context.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            aria-label="Categoria de descobertas recomendadas"
            value={activeType}
            onValueChange={(value) => {
              if (value === 'movie' || value === 'series') {
                onSelectType(value);
              }
            }}
            className="inline-flex rounded-lg border border-border bg-surface-subtle p-1"
          >
            {(['movie', 'series'] as const).map((type) => (
              <ToggleGroupItem
                key={type}
                value={type}
                className="min-h-8 rounded-md border border-transparent px-3 text-xs font-medium text-muted-foreground hover:text-foreground data-[state=on]:border-border data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-none data-[state=on]:ring-0"
              >
                {TYPE_CHIP_LABELS[type]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>

          <Button type="button" size="sm" variant="ghost" onClick={() => onOpenExplore(activeType)}>
            <Compass aria-hidden="true" className="h-3.5 w-3.5" />
            Explorar
            <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {loading ? (
        <div
          role="status"
          aria-label="Carregando descobertas recomendadas"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[0, 1, 2].map((slot) => (
            <div
              key={slot}
              aria-hidden="true"
              className="flex items-start gap-3 rounded-xl border border-border bg-surface-subtle/50 p-3"
            >
              <Skeleton className="h-[84px] w-[56px] shrink-0 rounded-lg motion-reduce:animate-none" />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-3 w-1/2" />
                <Skeleton className="h-8 w-32" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <Alert tone="warning">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <span>Não foi possível carregar as descobertas recomendadas agora.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetry}
              className="w-full shrink-0 sm:w-auto"
            >
              <RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />
              Tentar novamente
            </Button>
          </div>
        </Alert>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma sugestão disponível nesta categoria no momento.
        </p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item, idx) => {
            const key = getExternalMediaKey(item.type, item.source, item.id);
            const savedItem = savedLookup.get(key);
            const isSaving = savingId === item.id;

            return (
              <Card
                key={key}
                className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border bg-surface-subtle/50 p-3.5"
              >
                <Button
                  type="button"
                  variant="ghost"
                  size="bare"
                  onClick={() => onOpenDetails?.(item)}
                  className="group -m-1 flex min-w-0 items-start justify-start gap-3 rounded-lg p-1 text-left hover:bg-card/70"
                >
                  <MediaCover
                    type={item.type}
                    title={item.title}
                    creator={item.creator}
                    coverUrl={item.coverUrl}
                    size="sm"
                    priority={idx < 3}
                  />

                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                        {TYPE_LABEL[item.type]}
                      </Badge>
                      {item.externalRating ? (
                        <span className="font-metric inline-flex items-center gap-0.5 text-[11px] font-semibold text-warning">
                          <Star aria-hidden="true" className="h-3 w-3 fill-warning text-warning" />
                          {item.externalRating.toFixed(1)}
                        </span>
                      ) : null}
                    </div>

                    <h3 className="line-clamp-2 break-words text-sm font-semibold leading-snug text-foreground group-hover:underline">
                      {item.title}
                    </h3>

                    <p className="truncate text-xs text-muted-foreground">
                      {item.creator ?? TYPE_LABEL[item.type]}
                      {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                    </p>
                  </div>
                </Button>

                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                  {savedItem ? (
                    <Badge variant="success" className="gap-1">
                      <Check aria-hidden="true" className="h-3 w-3" />
                      Na lista
                    </Badge>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isSaving}
                      onClick={() => void handleQuickSave(item)}
                      className="w-full justify-center bg-card"
                    >
                      <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                      {isSaving ? 'Salvando…' : 'Salvar na lista'}
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
