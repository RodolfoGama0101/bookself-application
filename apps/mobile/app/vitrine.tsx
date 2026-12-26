import type { components } from '@bookself/api-client';
import {
  DESIGN_TOKENS,
  extractApiErrorMessage,
  formatCollectionTypeBreakdown,
  getStatusTone,
  isAbortError,
  MEDIA_STATUS_LABELS,
  MEDIA_TYPE_LABELS,
  type MediaType,
} from '@bookself/shared';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { MobileCollectionMosaic } from '../src/components/mobile-collection-mosaic';
import { MobileCover } from '../src/components/mobile-cover';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  ScreenScrollView,
  SkeletonBox,
} from '../src/components/ui';
import { createMobileApiClient } from '../src/lib/api';
import { useMobileTheme } from '../src/lib/theme-provider';

type SharedCollectionShowcase = components['schemas']['SharedCollectionShowcase'];

export default function VitrineScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const shareId = (Array.isArray(params.id) ? params.id[0] : params.id)?.trim() ?? '';
  const { colors } = useMobileTheme();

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
        const api = createMobileApiClient(async () => null);
        const res = await api.GET('/v1/shared/collections/{shareId}', {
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
          setError(extractApiErrorMessage(res.error, 'Não foi possível carregar esta vitrine.'));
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
    [shareId],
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

  return (
    <ScreenScrollView
      pushed
      refreshing={loading}
      onRefresh={() => {
        void loadShowcase();
      }}
    >
      {!shareId ? (
        <EmptyState
          icon="layers-outline"
          title="Vitrine não especificada"
          description="Abra um link válido de coleção compartilhada para visualizar esta vitrine."
        />
      ) : loading && !showcase ? (
        <View style={{ gap: 12 }}>
          <SkeletonBox height={110} />
          <SkeletonBox height={76} />
          <SkeletonBox height={76} />
        </View>
      ) : notFound ? (
        <EmptyState
          icon="lock-closed-outline"
          title="Vitrine indisponível"
          description="Esta coleção não existe ou o link público foi revogado."
        />
      ) : error ? (
        <View style={{ gap: 10 }}>
          <AlertBanner tone="error" message={error} />
          <Button label="Tentar novamente" variant="outline" onPress={() => void loadShowcase()} />
        </View>
      ) : showcase ? (
        <View style={{ gap: DESIGN_TOKENS.spacing.lg }}>
          <Card
            style={{ flexDirection: 'row', gap: DESIGN_TOKENS.spacing.md, alignItems: 'center' }}
          >
            <MobileCollectionMosaic
              items={showcase.items.slice(0, 4).map((it) => ({
                id: it.id,
                type: it.type,
                title: it.title,
                coverUrl: it.coverUrl ?? null,
              }))}
              name={showcase.name}
              totalCount={showcase.itemCount}
              size={84}
            />
            <View style={{ flex: 1, gap: 4 }}>
              <Text
                accessibilityRole="header"
                style={{ fontSize: 20, fontWeight: '600', color: colors.foreground }}
              >
                {showcase.name}
              </Text>
              {showcase.description ? (
                <Text style={{ fontSize: 13, color: colors.mutedForeground }}>
                  {showcase.description}
                </Text>
              ) : null}
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                {showcase.itemCount} {showcase.itemCount === 1 ? 'item' : 'itens'} ·{' '}
                {formatCollectionTypeBreakdown({
                  book: showcase.typeCounts.book,
                  movie: showcase.typeCounts.movie,
                  series: showcase.typeCounts.series,
                })
                  .map((entry) => entry.label)
                  .join(' · ')}
              </Text>
            </View>
          </Card>

          <FilterList>
            <FilterChip
              label="Todos"
              active={typeFilter === 'all'}
              onPress={() => setTypeFilter('all')}
            />
            {(['book', 'movie', 'series'] as const).map((type) => (
              <FilterChip
                key={type}
                label={MEDIA_TYPE_LABELS[type]}
                active={typeFilter === type}
                onPress={() => setTypeFilter(type)}
              />
            ))}
          </FilterList>

          {filteredItems.length === 0 ? (
            <EmptyState
              icon="albums-outline"
              title="Nenhum item nesta categoria"
              description="Tente selecionar outro filtro acima."
            />
          ) : (
            <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
              {filteredItems.map((item) => (
                <Card
                  key={item.id}
                  style={{ flexDirection: 'row', gap: 12, alignItems: 'center', padding: 12 }}
                >
                  <MobileCover
                    coverUrl={item.coverUrl}
                    title={item.title}
                    type={item.type}
                    width={46}
                    height={66}
                  />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                    >
                      {item.title}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                      <Badge
                        label={MEDIA_STATUS_LABELS[item.status]}
                        tone={getStatusTone(item.status)}
                      />
                      <Badge label={MEDIA_TYPE_LABELS[item.type]} tone="secondary" />
                    </View>
                  </View>
                </Card>
              ))}
            </View>
          )}
        </View>
      ) : null}
    </ScreenScrollView>
  );
}
