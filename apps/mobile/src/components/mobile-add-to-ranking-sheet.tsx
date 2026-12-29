import type { components } from '@bookself/api-client';
import {
  DESIGN_TOKENS,
  extractApiErrorMessage,
  RANKING_MEDIA_LABELS,
  RANKING_NOTE_MAX_LENGTH,
  type RankingMediaType,
} from '@bookself/shared';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { createMobileApiClient } from '../lib/api';
import { useMobileAuth } from '../lib/auth-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { AlertBanner, Button, Card, EmptyState, InputField, Sheet } from './ui';

type Ranking = components['schemas']['Ranking'];

export interface RankingCandidateItem {
  id: string;
  title: string;
  subtitle?: string | null;
  coverUrl?: string | null;
}

interface MobileAddToRankingSheetProps {
  open: boolean;
  onClose: () => void;
  rankingId: string;
  rankingLabel: string;
  mediaType: RankingMediaType;
  candidates: readonly RankingCandidateItem[];
  existingIds: ReadonlySet<string>;
  onAdded: (updated: Ranking) => void;
}

export function MobileAddToRankingSheet({
  open,
  onClose,
  rankingId,
  rankingLabel,
  mediaType,
  candidates,
  existingIds,
  onAdded,
}: MobileAddToRankingSheetProps) {
  const { getAuthToken } = useMobileAuth();
  const { colors } = useMobileTheme();

  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setSelectedId(null);
      setNote('');
      setError(null);
    }
  }, [open]);

  const available = useMemo(() => {
    const q = query.trim().toLowerCase();
    return candidates.filter((item) => {
      if (existingIds.has(item.id)) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) || (item.subtitle?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [candidates, existingIds, query]);

  async function handleAdd() {
    if (!selectedId) return;
    setSaving(true);
    setError(null);
    try {
      const api = createMobileApiClient(getAuthToken);
      const { data, error: apiErr } = await api.POST('/v1/rankings/{rankingId}/entries', {
        params: { path: { rankingId } },
        body: {
          mediaItemId: selectedId,
          ...(note.trim() ? { note: note.trim().slice(0, RANKING_NOTE_MAX_LENGTH) } : {}),
        },
      });
      if (apiErr || !data) {
        setError(extractApiErrorMessage(apiErr, 'Não foi possível adicionar ao ranking.'));
        return;
      }
      onAdded(data);
      onClose();
    } catch (err) {
      setError(extractApiErrorMessage(err, 'Erro de conexão ao adicionar item ao ranking.'));
    } finally {
      setSaving(false);
    }
  }

  const label = RANKING_MEDIA_LABELS[mediaType].plural;

  return (
    <Sheet open={open} onClose={onClose}>
      <ScrollView
        style={{ flexShrink: 1, minHeight: 0 }}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ gap: DESIGN_TOKENS.spacing.md, paddingBottom: 16 }}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <View style={{ flex: 1 }}>
            <Text
              accessibilityRole="header"
              style={{ fontSize: 18, fontWeight: '600', color: colors.foreground }}
            >
              Adicionar a {rankingLabel}
            </Text>
            <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
              Escolha um item concluído de {label.toLowerCase()}.
            </Text>
          </View>
          <Button
            accessibilityLabel="Fechar"
            variant="ghost"
            size="icon"
            icon="close"
            onPress={onClose}
          />
        </View>

        {error ? <AlertBanner tone="error" message={error} /> : null}

        <InputField
          label="Buscar item concluído"
          placeholder="Título ou autor..."
          value={query}
          onChangeText={setQuery}
        />

        {available.length === 0 ? (
          <EmptyState
            icon="trophy-outline"
            title="Nenhum item elegível"
            description="Conclua obras nesta categoria para adicioná-las ao ranking."
          />
        ) : (
          <View style={{ gap: DESIGN_TOKENS.spacing.xs }}>
            {available.slice(0, 20).map((item) => {
              const isSelected = selectedId === item.id;
              return (
                <Card
                  key={item.id}
                  style={{
                    padding: 10,
                    borderColor: isSelected ? colors.primary : colors.border,
                    backgroundColor: isSelected ? colors.surfaceSubtle : colors.card,
                  }}
                >
                  <Button
                    accessibilityLabel={`Selecionar ${item.title}`}
                    variant="ghost"
                    size="bare"
                    style={{
                      width: '100%',
                      justifyContent: 'flex-start',
                      minHeight: 48,
                    }}
                    onPress={() => setSelectedId(item.id)}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                      <MobileCover
                        coverUrl={item.coverUrl ?? null}
                        title={item.title}
                        type={mediaType}
                        width={36}
                        height={52}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          numberOfLines={1}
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
                      </View>
                    </View>
                  </Button>
                </Card>
              );
            })}
          </View>
        )}

        {selectedId ? (
          <InputField
            label="Nota opcional"
            placeholder="Por que esta obra entrou no ranking?"
            value={note}
            onChangeText={setNote}
            maxLength={RANKING_NOTE_MAX_LENGTH}
            multiline
          />
        ) : null}

        <Button
          label={saving ? 'Adicionando...' : 'Adicionar ao ranking'}
          icon="trophy-outline"
          disabled={!selectedId || saving}
          fullWidth
          onPress={() => void handleAdd()}
        />
      </ScrollView>
    </Sheet>
  );
}
