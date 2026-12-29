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
import { Pressable, ScrollView, Text, View } from 'react-native';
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
  InputField,
  SegmentedControl,
  Sheet,
  showAlertDialog,
  SkeletonBox,
} from './ui';

type Ranking = components['schemas']['Ranking'];
type RankingEntry = Ranking['entries'][number];
type RankingSummary = components['schemas']['RankingSummary'];

interface MobileRankingViewProps {
  mediaType: RankingMediaType;
  candidates: readonly RankingCandidateItem[];
  onOpenItem?: (mediaItemId: string) => void;
}

export function MobileRankingView({ mediaType, candidates, onOpenItem }: MobileRankingViewProps) {
  const { getAuthToken } = useMobileAuth();
  const { colors } = useMobileTheme();

  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const [scope, setScope] = useState<RankingScope>('year');
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [summaries, setSummaries] = useState<RankingSummary[]>([]);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [allTimePositions, setAllTimePositions] = useState<Map<string, number>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<RankingEntry | null>(null);
  const [editNote, setEditNote] = useState('');
  const [editPosition, setEditPosition] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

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

  const loadRanking = useCallback(
    async (options?: { silent?: boolean }) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      const seq = ++reqSeqRef.current;

      if (!options?.silent) setLoading(true);
      setError(null);
      try {
        const api = createMobileApiClient(getAuthToken);
        const allTimeId = buildRankingId(mediaType, 'all_time', null);
        const [listRes, rkRes, allTimeRes] = await Promise.all([
          api.GET('/v1/rankings', { params: { query: { mediaType } }, signal: controller.signal }),
          api.GET('/v1/rankings/{rankingId}', {
            params: { path: { rankingId } },
            signal: controller.signal,
          }),
          scope === 'year'
            ? api.GET('/v1/rankings/{rankingId}', {
                params: { path: { rankingId: allTimeId } },
                signal: controller.signal,
              })
            : Promise.resolve(null),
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
        const posMap = new Map<string, number>();
        const sourceEntries = scope === 'all_time' ? rkRes.data.entries : allTimeRes?.data?.entries;
        for (const entry of sourceEntries ?? []) {
          posMap.set(entry.mediaItemId, entry.position);
        }
        setAllTimePositions(posMap);
      } catch (err) {
        if (controller.signal.aborted || seq !== reqSeqRef.current || isAbortError(err)) return;
        setError(extractApiErrorMessage(err, 'Erro de conexão ao carregar ranking.'));
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [getAuthToken, mediaType, rankingId, scope],
  );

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

  async function handlePromote(mediaItemId: string, title: string) {
    if (scope !== 'year') return;
    setBusyId(mediaItemId);
    setError(null);
    setFeedback(null);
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
      setAllTimePositions((prev) => {
        const next = new Map(prev);
        next.set(mediaItemId, prev.size + 1);
        return next;
      });
      setFeedback(`"${title}" promovido para o Ranking da Vida.`);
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

  function openEditEntry(entry: RankingEntry) {
    setEditingEntry(entry);
    setEditNote(entry.note ?? '');
    setEditPosition(String(entry.position));
    setEditError(null);
  }

  async function handleSaveEntryEdit() {
    if (!editingEntry || !ranking) return;
    const parsedPos = Number(editPosition);
    if (
      !Number.isInteger(parsedPos) ||
      parsedPos < 1 ||
      parsedPos > Math.max(ranking.entries.length, 1)
    ) {
      setEditError(`Informe uma posição entre 1 e ${ranking.entries.length}.`);
      return;
    }
    setEditSaving(true);
    setEditError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error: apiErr } = await api.PATCH(
        '/v1/rankings/{rankingId}/entries/{mediaItemId}',
        {
          params: { path: { rankingId, mediaItemId: editingEntry.mediaItemId } },
          body: {
            note: editNote.trim() || null,
            position: parsedPos,
          },
        },
      );
      if (apiErr || !data) {
        setEditError(extractApiErrorMessage(apiErr, 'Não foi possível salvar as alterações.'));
        return;
      }
      setRanking(data);
      setEditingEntry(null);
      setFeedback(`"${editingEntry.title}" atualizado no ranking.`);
    } catch (err) {
      setEditError(extractApiErrorMessage(err, 'Erro ao atualizar item do ranking.'));
    } finally {
      setEditSaving(false);
    }
  }

  const label = RANKING_MEDIA_LABELS[mediaType].plural;
  const rankingTitle = scope === 'all_time' ? `Ranking da Vida (${label})` : `Top ${selectedYear}`;

  return (
    <View style={{ gap: DESIGN_TOKENS.spacing.md }}>
      <SegmentedControl
        role="tab"
        label="Escopo do ranking"
        value={scope}
        onValueChange={(value) => setScope(value as RankingScope)}
        options={[
          { value: 'year', label: 'Por ano' },
          { value: 'all_time', label: 'Ranking da Vida' },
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

      {feedback ? (
        <AlertBanner tone="success" message={feedback} onDismiss={() => setFeedback(null)} />
      ) : null}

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
          {ranking.entries.length >= 2 ? (
            <Card subtle style={{ gap: 10, padding: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: '600', color: colors.mutedForeground }}>
                Pódio
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {ranking.entries.slice(0, 3).map((entry) => (
                  <Pressable
                    key={`podium-${entry.mediaItemId}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Ver #${entry.position} ${entry.title}`}
                    disabled={!onOpenItem}
                    onPress={() => onOpenItem?.(entry.mediaItemId)}
                    style={{
                      flex: 1,
                      alignItems: 'center',
                      gap: 6,
                      borderRadius: DESIGN_TOKENS.radius.md,
                      borderWidth: 1,
                      borderColor: entry.position === 1 ? colors.success : colors.border,
                      backgroundColor: colors.card,
                      padding: 8,
                    }}
                  >
                    <Badge
                      label={`#${entry.position}`}
                      tone={entry.position === 1 ? 'success' : 'secondary'}
                      style={{ alignSelf: 'center' }}
                    />
                    <MobileCover
                      coverUrl={entry.coverUrl}
                      title={entry.title}
                      type={mediaType}
                      width={44}
                      height={64}
                    />
                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: 11,
                        fontWeight: '600',
                        color: colors.foreground,
                        textAlign: 'center',
                      }}
                    >
                      {entry.title}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Card>
          ) : null}

          {ranking.entries.map((entry, index) => {
            const isBusy = busyId === entry.mediaItemId;
            const allTimePos = allTimePositions.get(entry.mediaItemId);
            return (
              <Card key={entry.mediaItemId} style={{ gap: 10, padding: 12 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Ver detalhes de ${entry.title}`}
                  disabled={!onOpenItem}
                  onPress={() => onOpenItem?.(entry.mediaItemId)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
                >
                  <Badge
                    label={`#${entry.position}`}
                    tone={entry.position <= 3 ? 'success' : 'secondary'}
                    style={{ alignSelf: 'center' }}
                  />
                  <MobileCover
                    coverUrl={entry.coverUrl}
                    title={entry.title}
                    type={mediaType}
                    width={42}
                    height={60}
                  />
                  <View style={{ flex: 1, gap: 3 }}>
                    <Text
                      numberOfLines={2}
                      style={{ fontSize: 14, fontWeight: '600', color: colors.foreground }}
                    >
                      {entry.title}
                    </Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {entry.sourceYear ? (
                        <Text
                          style={{
                            fontSize: 11,
                            color: colors.mutedForeground,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          {entry.sourceYear}
                        </Text>
                      ) : null}
                      {scope === 'year' && typeof allTimePos === 'number' ? (
                        <Badge label={`No geral (#${allTimePos})`} tone="info" />
                      ) : null}
                    </View>
                    {entry.note ? (
                      <Text
                        numberOfLines={2}
                        style={{ fontSize: 12, color: colors.mutedForeground }}
                      >
                        {entry.note}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>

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
                  <Button
                    accessibilityLabel={`Editar ${entry.title} no ranking`}
                    variant="outline"
                    size="icon"
                    icon="create-outline"
                    disabled={isBusy}
                    onPress={() => openEditEntry(entry)}
                  />
                  {scope === 'year' && typeof allTimePos !== 'number' ? (
                    <Button
                      label="Para a vida"
                      variant="outline"
                      icon="sparkles-outline"
                      disabled={isBusy}
                      onPress={() => void handlePromote(entry.mediaItemId, entry.title)}
                    />
                  ) : null}
                  <Button
                    accessibilityLabel={`Remover ${entry.title} do ranking`}
                    variant="ghost"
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

      <Sheet
        open={editingEntry !== null}
        onClose={() => {
          if (!editSaving) setEditingEntry(null);
        }}
      >
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 16 }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontSize: 17, fontWeight: '600', color: colors.foreground }}
            >
              {editingEntry ? `Editar: ${editingEntry.title}` : 'Editar entrada'}
            </Text>
            <Button
              accessibilityLabel="Fechar edição"
              variant="ghost"
              size="icon"
              icon="close"
              onPress={() => {
                if (!editSaving) setEditingEntry(null);
              }}
            />
          </View>
          <InputField
            label={`Posição (1–${ranking?.entries.length ?? 1})`}
            keyboardType="number-pad"
            value={editPosition}
            onChangeText={setEditPosition}
          />
          <InputField
            label="Nota ou comentário (opcional)"
            placeholder="Por que esta obra merece essa posição?"
            multiline
            numberOfLines={3}
            maxLength={400}
            value={editNote}
            onChangeText={setEditNote}
          />
          {editError ? <AlertBanner tone="error" message={editError} /> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              label="Cancelar"
              variant="outline"
              style={{ flex: 1 }}
              disabled={editSaving}
              onPress={() => setEditingEntry(null)}
            />
            <Button
              label={editSaving ? 'Salvando...' : 'Salvar'}
              style={{ flex: 1 }}
              disabled={editSaving}
              onPress={() => void handleSaveEntryEdit()}
            />
          </View>
        </ScrollView>
      </Sheet>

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
          setFeedback('Item adicionado ao ranking.');
          void loadRanking({ silent: true });
        }}
      />
    </View>
  );
}
