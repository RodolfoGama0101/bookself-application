import type { components } from '@bookself/api-client';
import {
  buildRankingId,
  buildRankingYearOptions,
  DESIGN_TOKENS,
  extractApiErrorMessage,
  isAbortError,
  moveItemInArray,
  RANKING_MEDIA_LABELS,
  type RankingMediaType,
  type RankingScope,
} from '@bookself/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { createMobileApiClient } from '../lib/api';
import { useMobileAuth } from '../lib/auth-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileAddToRankingSheet, type RankingCandidateItem } from './mobile-add-to-ranking-sheet';
import { MobileCover } from './mobile-cover';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  EmptyState,
  FilterChip,
  FilterList,
  SegmentedControl,
  showAlertDialog,
  SkeletonBox,
} from './ui';

type Ranking = components['schemas']['Ranking'];
type RankingSummary = components['schemas']['RankingSummary'];

interface MobileRankingViewProps {
  mediaType: RankingMediaType;
  candidates: readonly RankingCandidateItem[];
}

export function MobileRankingView({ mediaType, candidates }: MobileRankingViewProps) {
  const { getAuthToken } = useMobileAuth();
  const { colors } = useMobileTheme();

  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const [scope, setScope] = useState<RankingScope>('year');
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [summaries, setSummaries] = useState<RankingSummary[]>([]);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const rankingId = useMemo(
    () => buildRankingId(mediaType, scope, scope === 'year' ? selectedYear : null),
    [mediaType, scope, selectedYear],
  );

  const yearOptions = useMemo(() => {
    const fromApi = summaries
      .filter((item) => item.scope === 'year' && item.year !== null)
      .map((item) => item.year as number);
    return buildRankingYearOptions([...fromApi, selectedYear], currentYear);
  }, [currentYear, selectedYear, summaries]);

  const loadRanking = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setLoading(true);
    setError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const [listRes, rkRes] = await Promise.all([
        api.GET('/v1/rankings', { params: { query: { mediaType } }, signal: controller.signal }),
        api.GET('/v1/rankings/{rankingId}', {
          params: { path: { rankingId } },
          signal: controller.signal,
        }),
      ]);
      if (controller.signal.aborted || seq !== reqSeqRef.current) return;
      if (listRes.error || !listRes.data) {
        setError(extractApiErrorMessage(listRes.error, 'Não foi possível listar rankings.'));
        return;
      }
      if (rkRes.error || !rkRes.data) {
        setError(extractApiErrorMessage(rkRes.error, 'Não foi possível carregar o ranking.'));
        return;
      }
      setSummaries(listRes.data.items);
      setRanking(rkRes.data);
    } catch (err) {
      if (controller.signal.aborted || seq !== reqSeqRef.current || isAbortError(err)) return;
      setError(extractApiErrorMessage(err, 'Erro de conexão ao carregar ranking.'));
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [getAuthToken, mediaType, rankingId]);

  useEffect(() => {
    void loadRanking();
    return () => {
      abortRef.current?.abort();
    };
  }, [loadRanking]);

  const existingIds = useMemo(
    () => new Set((ranking?.entries ?? []).map((entry) => entry.mediaItemId)),
    [ranking?.entries],
  );

  async function handleMove(index: number, delta: -1 | 1) {
    if (!ranking) return;
    const target = index + delta;
    if (target < 0 || target >= ranking.entries.length) return;
    const nextOrder = moveItemInArray(ranking.entries, index, target).map((e) => e.mediaItemId);
    setBusyId(ranking.entries[index]?.mediaItemId ?? null);
    setError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error: apiErr } = await api.PUT('/v1/rankings/{rankingId}/order', {
        params: { path: { rankingId } },
        body: { orderedMediaItemIds: nextOrder },
      });
      if (apiErr || !data) {
        setError(extractApiErrorMessage(apiErr, 'Não foi possível reordenar o ranking.'));
        return;
      }
      setRanking(data);
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Erro ao reordenar ranking.'));
    } finally {
      setBusyId(null);
    }
  }

  async function handlePromote(mediaItemId: string) {
    if (scope !== 'year') return;
    setBusyId(mediaItemId);
    setError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { error: apiErr } = await api.POST('/v1/rankings/{mediaType}/all-time/promote', {
        params: { path: { mediaType } },
        body: { mediaItemId, sourceYear: selectedYear },
      });
      if (apiErr) {
        setError(
          extractApiErrorMessage(apiErr, 'Não foi possível promover para o Ranking da Vida.'),
        );
        return;
      }
      setScope('all_time');
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Erro ao promover item.'));
    } finally {
      setBusyId(null);
    }
  }

  function confirmRemove(mediaItemId: string, title: string) {
    showAlertDialog(
      {
        title: 'Remover do ranking',
        targetName: title,
        description: `Remover "${title}" deste ranking?`,
        details: ['A obra continuará salva na sua biblioteca.'],
        confirmLabel: 'Remover',
        pendingLabel: 'Removendo...',
        cancelLabel: 'Cancelar',
        tone: 'destructive',
      },
      () => {
        void (async () => {
          setBusyId(mediaItemId);
          setError(null);
          try {
            const api = createMobileApiClient(getAuthToken);
            const { data, error: apiErr } = await api.DELETE(
              '/v1/rankings/{rankingId}/entries/{mediaItemId}',
              { params: { path: { rankingId, mediaItemId } } },
            );
            if (apiErr || !data) {
              setError(extractApiErrorMessage(apiErr, 'Não foi possível remover do ranking.'));
              return;
            }
            setRanking(data);
          } catch (err) {
            setError(extractApiErrorMessage(err, 'Erro ao remover item do ranking.'));
          } finally {
            setBusyId(null);
          }
        })();
      },
    );
  }

  const label = RANKING_MEDIA_LABELS[mediaType].plural;
  const rankingTitle = scope === 'all_time' ? `Top da Vida (${label})` : `Top ${selectedYear}`;

  return (
    <View style={{ gap: DESIGN_TOKENS.spacing.md }}>
      <SegmentedControl
        role="tab"
        label="Escopo do ranking"
        value={scope}
        onValueChange={(value) => setScope(value as RankingScope)}
        options={[
          { value: 'year', label: 'Anual' },
          { value: 'all_time', label: 'Da Vida' },
        ]}
      />

      {scope === 'year' ? (
        <FilterList>
          {yearOptions.map((year) => (
            <FilterChip
              key={year}
              label={String(year)}
              active={selectedYear === year}
              onPress={() => setSelectedYear(year)}
            />
          ))}
        </FilterList>
      ) : null}

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: '600', color: colors.foreground }}>
          {rankingTitle}
        </Text>
        <Button
          label="Adicionar"
          icon="add-circle-outline"
          size="sm"
          onPress={() => setAddOpen(true)}
        />
      </View>

      {error ? (
        <AlertBanner
          tone="error"
          message={error}
          actionLabel="Tentar novamente"
          onAction={() => void loadRanking()}
        />
      ) : null}

      {loading ? (
        <View style={{ gap: 8 }}>
          <SkeletonBox height={80} />
          <SkeletonBox height={80} />
          <SkeletonBox height={80} />
        </View>
      ) : !ranking || ranking.entries.length === 0 ? (
        <EmptyState
          icon="trophy-outline"
          title="Ranking vazio"
          description={`Adicione obras concluídas de ${label.toLowerCase()} para montar seu ranking.`}
        />
      ) : (
        <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
          {ranking.entries.map((entry, index) => {
            const isBusy = busyId === entry.mediaItemId;
            return (
              <Card key={entry.mediaItemId} style={{ gap: 10, padding: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Badge
                    label={`#${entry.position}`}
                    tone={entry.position <= 3 ? 'success' : 'secondary'}
                  />
                  <MobileCover
                    coverUrl={entry.coverUrl}
                    title={entry.title}
                    type={mediaType}
                    width={42}
                    height={60}
                  />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                    >
                      {entry.title}
                    </Text>
                    {entry.note ? (
                      <Text
                        numberOfLines={2}
                        style={{ fontSize: 12, color: colors.mutedForeground }}
                      >
                        {entry.note}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                >
                  <Button
                    accessibilityLabel={`Mover ${entry.title} para cima`}
                    variant="outline"
                    size="icon"
                    icon="arrow-up"
                    disabled={isBusy || index === 0}
                    onPress={() => void handleMove(index, -1)}
                  />
                  <Button
                    accessibilityLabel={`Mover ${entry.title} para baixo`}
                    variant="outline"
                    size="icon"
                    icon="arrow-down"
                    disabled={isBusy || index === ranking.entries.length - 1}
                    onPress={() => void handleMove(index, 1)}
                  />
                  {scope === 'year' ? (
                    <Button
                      label="Promover"
                      variant="outline"
                      icon="sparkles-outline"
                      disabled={isBusy}
                      onPress={() => void handlePromote(entry.mediaItemId)}
                    />
                  ) : null}
                  <Button
                    accessibilityLabel={`Remover ${entry.title} do ranking`}
                    variant="destructive"
                    size="icon"
                    icon="trash-outline"
                    disabled={isBusy}
                    onPress={() => confirmRemove(entry.mediaItemId, entry.title)}
                  />
                </View>
              </Card>
            );
          })}
        </View>
      )}

      <MobileAddToRankingSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        rankingId={rankingId}
        rankingLabel={rankingTitle}
        mediaType={mediaType}
        candidates={candidates}
        existingIds={existingIds}
        onAdded={(updated) => {
          setRanking(updated);
          void loadRanking();
        }}
      />
    </View>
  );
}
