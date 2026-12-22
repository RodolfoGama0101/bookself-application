import {
  type CatalogMediaType,
  DESIGN_TOKENS,
  type DiscoverRecommendationContext,
  filterRecommendedDiscoveries,
  getExternalMediaKey,
  type MediaSearchSuggestion,
} from '@bookself/shared';
import { useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { AlertBanner, Badge, Button, Card, FilterChip, FilterList, SkeletonBox } from './ui';

const TYPE_LABEL: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
  music: 'Música',
};

const TYPE_CHIP_LABEL: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  series: 'Séries',
  music: 'Músicas',
};

interface MobileMediaDiscoveriesProps {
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
}

export function MobileMediaDiscoveries({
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
}: MobileMediaDiscoveriesProps) {
  const { colors } = useMobileTheme();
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
    <Card style={{ gap: 12 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={{
              fontSize: 17,
              fontWeight: '600',
              color: colors.foreground,
            }}
          >
            {context.title}
          </Text>
          <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{context.subtitle}</Text>
        </View>
        <Button
          label="Explorar"
          icon="compass-outline"
          variant="ghost"
          onPress={() => onOpenExplore(activeType)}
        />
      </View>

      <FilterList>
        {(['movie', 'series', 'music'] as const).map((type) => (
          <FilterChip
            key={type}
            label={TYPE_CHIP_LABEL[type]}
            active={activeType === type}
            onPress={() => onSelectType(type)}
          />
        ))}
      </FilterList>

      {loading ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 12 }}
        >
          <SkeletonBox width={172} height={268} borderRadius={DESIGN_TOKENS.radius.lg} />
          <SkeletonBox width={172} height={268} borderRadius={DESIGN_TOKENS.radius.lg} />
        </ScrollView>
      ) : error ? (
        <AlertBanner
          tone="warning"
          message="Não foi possível carregar as descobertas recomendadas."
          actionLabel="Tentar novamente"
          onAction={onRetry}
        />
      ) : items.length === 0 ? (
        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
          Nenhuma sugestão disponível nesta categoria no momento.
        </Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingEnd: 4 }}
        >
          {items.map((item, idx) => {
            const key = getExternalMediaKey(item.type, item.source, item.id);
            const savedItem = savedLookup.get(key);
            const isSaving = savingId === item.id;
            const priority = idx < 3 ? 'high' : 'normal';

            return (
              <Card
                key={key}
                subtle
                style={{
                  width: 176,
                  padding: 12,
                  gap: 10,
                  justifyContent: 'space-between',
                }}
              >
                <View style={{ gap: 8 }}>
                  <View
                    style={{
                      height: 156,
                      borderRadius: DESIGN_TOKENS.radius.lg,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {item.type === 'music' ? (
                      <MobileCover
                        type="music"
                        title={item.title}
                        coverUrl={item.coverUrl}
                        width={112}
                        height={112}
                        framed
                        priority={priority}
                      />
                    ) : (
                      <MobileCover
                        type={item.type}
                        title={item.title}
                        coverUrl={item.coverUrl}
                        width={96}
                        height={144}
                        priority={priority}
                      />
                    )}
                  </View>

                  <View style={{ gap: 4 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <Badge label={TYPE_LABEL[item.type]} tone="muted" />
                      {item.externalRating ? (
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: '700',
                            color: colors.warning,
                            fontVariant: ['tabular-nums'],
                          }}
                        >
                          ★ {item.externalRating.toFixed(1)}
                        </Text>
                      ) : null}
                    </View>

                    <Text
                      numberOfLines={2}
                      style={{
                        fontSize: 14,
                        fontWeight: '600',
                        color: colors.foreground,
                      }}
                    >
                      {item.title}
                    </Text>

                    <Text numberOfLines={1} style={{ fontSize: 11, color: colors.mutedForeground }}>
                      {item.creator ?? TYPE_LABEL[item.type]}
                      {item.releaseYear ? ` · ${item.releaseYear}` : ''}
                    </Text>
                  </View>
                </View>

                {savedItem ? (
                  <Badge label="Na lista" tone="success" />
                ) : (
                  <Button
                    label={isSaving ? 'Salvando...' : 'Salvar na lista'}
                    icon="add"
                    variant="outline"
                    fullWidth
                    disabled={isSaving}
                    onPress={() => void handleQuickSave(item)}
                  />
                )}
              </Card>
            );
          })}
        </ScrollView>
      )}
    </Card>
  );
}
