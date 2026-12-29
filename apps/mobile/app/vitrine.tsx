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
import { type Href, Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
  ProgressBar,
  ScreenScrollView,
  SkeletonBox,
} from '../src/components/ui';
import { createMobileApiClient } from '../src/lib/api';
import { useMobileTheme } from '../src/lib/theme-provider';

type SharedCollectionShowcase = components['schemas']['SharedCollectionShowcase'];

const PLURAL_FILTER_LABELS: Record<MediaType, string> = {
  book: 'Livros',
  movie: 'Filmes',
  series: 'Séries',
};

function formatShareDate(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function VitrineScreen() {
  const router = useRouter();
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

  const stats = useMemo(() => {
    if (!showcase) {
      return { completedCount: 0, completionPct: 0, ratedCount: 0, averageRating: null };
    }
    const completedCount = showcase.items.filter((it) => it.status === 'completed').length;
    const base = showcase.items.length;
    const completionPct = base > 0 ? Math.round((completedCount / base) * 100) : 0;
    const rated = showcase.items.filter((it) => typeof it.rating === 'number' && it.rating > 0);
    const averageRating =
      rated.length > 0 ? rated.reduce((sum, it) => sum + (it.rating ?? 0), 0) / rated.length : null;
    return { completedCount, completionPct, ratedCount: rated.length, averageRating };
  }, [showcase]);

  const breakdownText = showcase
    ? formatCollectionTypeBreakdown({
        book: showcase.typeCounts.book,
        movie: showcase.typeCounts.movie,
        series: showcase.typeCounts.series,
      })
        .map((entry) => entry.label)
        .join(' · ')
    : '';

  const updatedLabel = formatShareDate(showcase?.updatedAt ?? showcase?.sharedAt);

  return (
    <ScreenScrollView
      pushed
      refreshing={loading}
      onRefresh={() => {
        void loadShowcase();
      }}
    >
      <Stack.Screen options={{ title: showcase?.name || 'Vitrine pública' }} />

      {!shareId ? (
        <EmptyState
          icon="layers-outline"
          title="Nenhuma vitrine selecionada"
          description="Abra um link válido de coleção compartilhada para visualizar esta vitrine."
          actionLabel="Ir para o Bookself"
          onAction={() => router.replace('/(tabs)' as Href)}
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
          title="Vitrine indisponível ou revogada"
          description="Esta coleção não existe ou o link público foi revogado."
          actionLabel="Conhecer o Bookself"
          onAction={() => router.replace('/(tabs)' as Href)}
        />
      ) : error ? (
        <View style={{ gap: 10 }}>
          <AlertBanner tone="error" message={error} />
          <Button label="Tentar novamente" variant="outline" onPress={() => void loadShowcase()} />
        </View>
      ) : showcase ? (
        <View style={{ gap: DESIGN_TOKENS.spacing.lg }}>
          <Card style={{ gap: DESIGN_TOKENS.spacing.md }}>
            <View
              style={{ flexDirection: 'row', gap: DESIGN_TOKENS.spacing.md, alignItems: 'center' }}
            >
              <MobileCollectionMosaic
                items={(showcase.previewItems?.length
                  ? showcase.previewItems
                  : showcase.items.slice(0, 4)
                ).map((it) => ({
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
                <Badge label="Vitrine pública" tone="info" />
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
                  {[
                    `${showcase.itemCount} ${showcase.itemCount === 1 ? 'item' : 'itens'}`,
                    breakdownText,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                {updatedLabel ? (
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                    Atualizada em {updatedLabel}
                  </Text>
                ) : null}
              </View>
            </View>

            <View
              style={{
                flexDirection: 'row',
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: colors.border,
                paddingTop: 12,
                gap: 12,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                  Total na coleção
                </Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {showcase.itemCount}
                </Text>
              </View>
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  gap: 4,
                  borderLeftWidth: 1,
                  borderLeftColor: colors.border,
                  paddingLeft: 12,
                }}
              >
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Concluídos</Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '600',
                    color: stats.completionPct > 0 ? colors.success : colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {stats.completionPct}%
                </Text>
                <ProgressBar
                  value={stats.completionPct}
                  label="Percentual de itens concluídos"
                  valueText={`${stats.completionPct}%`}
                  tone="success"
                  height={4}
                />
              </View>
              <View
                style={{
                  flex: 1,
                  minWidth: 0,
                  gap: 2,
                  borderLeftWidth: 1,
                  borderLeftColor: colors.border,
                  paddingLeft: 12,
                }}
              >
                <Text style={{ fontSize: 11, color: colors.mutedForeground }}>Nota média</Text>
                <Text
                  style={{
                    fontSize: 18,
                    fontWeight: '600',
                    color: colors.foreground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {stats.averageRating !== null ? stats.averageRating.toFixed(1) : '—'}
                </Text>
                {stats.ratedCount > 0 ? (
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                    {stats.ratedCount} {stats.ratedCount === 1 ? 'avaliação' : 'avaliações'}
                  </Text>
                ) : null}
              </View>
            </View>
          </Card>

          {showcase.truncated ? (
            <AlertBanner
              tone="info"
              message={`Esta vitrine exibe as 50 obras mais recentes de um total de ${showcase.itemCount}.`}
            />
          ) : null}

          <FilterList bleed>
            <FilterChip
              label={`Todos (${showcase.items.length})`}
              active={typeFilter === 'all'}
              onPress={() => setTypeFilter('all')}
            />
            {(['book', 'movie', 'series'] as const).map((type) => (
              <FilterChip
                key={type}
                label={`${PLURAL_FILTER_LABELS[type]} (${showcase.typeCounts[type] ?? 0})`}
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
                    {item.subtitle ? (
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 12, color: colors.mutedForeground }}
                      >
                        {item.subtitle}
                      </Text>
                    ) : null}
                    <View
                      style={{
                        flexDirection: 'row',
                        gap: 6,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                      }}
                    >
                      <Badge
                        label={MEDIA_STATUS_LABELS[item.status]}
                        tone={getStatusTone(item.status)}
                      />
                      <Badge label={MEDIA_TYPE_LABELS[item.type]} tone="secondary" />
                      {typeof item.rating === 'number' && item.rating > 0 ? (
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: colors.warning,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          ★ {item.rating.toFixed(1)}
                        </Text>
                      ) : null}
                    </View>
                    {item.tags && item.tags.length > 0 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
                        {item.tags.slice(0, 3).map((tag) => (
                          <Badge key={tag} label={tag} tone="muted" />
                        ))}
                      </View>
                    ) : null}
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
