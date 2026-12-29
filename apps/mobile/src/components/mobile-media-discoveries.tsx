import {
  type CatalogMediaType,
  type DiscoverRecommendationContext,
  filterRecommendedDiscoveries,
  getExternalMediaKey,
  type MediaSearchSuggestion,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { AlertBanner, Badge, Button, FilterChip, FilterList, SkeletonBox } from './ui';

const TYPE_LABEL: Record<CatalogMediaType, string> = {
  movie: 'Filme',
  series: 'Série',
};

const TYPE_CHIP_LABEL: Record<CatalogMediaType, string> = {
  movie: 'Filmes',
  series: 'Séries',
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
  onOpenDetails?: (suggestion: MediaSearchSuggestion) => void;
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
  onOpenDetails,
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
    <View style={{ gap: 12 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          paddingHorizontal: 2,
        }}
      >
        <View style={{ flex: 1, gap: 1 }}>
          <Text
            accessibilityRole="header"
            style={{
              fontSize: 16,
              fontWeight: '600',
              color: colors.foreground,
            }}
          >
            {context.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
            {context.subtitle}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Explorar catálogo completo"
          onPress={() => onOpenExplore(activeType)}
          hitSlop={8}
          style={({ pressed }) => ({ opacity: pressed ? 0.65 : 1 })}
        >
          <Text style={{ fontSize: 13, fontWeight: '500', color: colors.mutedForeground }}>
            Ver tudo
          </Text>
        </Pressable>
      </View>

      <FilterList>
        {(['movie', 'series'] as const).map((type) => (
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
          style={{ marginHorizontal: -16 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        >
          <SkeletonBox width={136} height={240} borderRadius={14} />
          <SkeletonBox width={136} height={240} borderRadius={14} />
          <SkeletonBox width={136} height={240} borderRadius={14} />
        </ScrollView>
      ) : error ? (
        <AlertBanner
          tone="warning"
          message="Não foi possível carregar as descobertas recomendadas agora."
          actionLabel="Tentar novamente"
          onAction={onRetry}
        />
      ) : items.length === 0 ? (
        <Text style={{ fontSize: 13, color: colors.mutedForeground, paddingHorizontal: 2 }}>
          Nenhuma sugestão disponível nesta categoria no momento.
        </Text>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -16 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        >
          {items.map((item, idx) => {
            const key = getExternalMediaKey(item.type, item.source, item.id);
            const savedItem = savedLookup.get(key);
            const isSaving = savingId === item.id;
            const priority = idx < 3 ? 'high' : 'normal';

            return (
              <View
                key={key}
                style={{
                  width: 136,
                  gap: 8,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Ver detalhes de ${item.title}`}
                  onPress={() => onOpenDetails?.(item)}
                  style={({ pressed }) => ({
                    gap: 6,
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 136,
                      height: 200,
                      borderRadius: 14,
                      overflow: 'hidden',
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <MobileCover
                      type={item.type}
                      title={item.title}
                      coverUrl={item.coverUrl}
                      width={136}
                      height={200}
                      priority={priority}
                    />
                  </View>

                  <View style={{ gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 13,
                        fontWeight: '600',
                        color: colors.foreground,
                      }}
                    >
                      {item.title}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 11, color: colors.mutedForeground }}
                      >
                        {item.releaseYear ?? TYPE_LABEL[item.type]}
                      </Text>
                      {item.externalRating ? (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                          <Ionicons
                            name="star"
                            size={10}
                            color={colors.warning}
                            accessible={false}
                          />
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: '600',
                              color: colors.foreground,
                              fontVariant: ['tabular-nums'],
                            }}
                          >
                            {item.externalRating.toFixed(1)}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Pressable>

                {savedItem ? (
                  <View style={{ minHeight: 38, justifyContent: 'center' }}>
                    <Badge label="Na lista" tone="success" />
                  </View>
                ) : (
                  <Button
                    label={isSaving ? '...' : 'Salvar'}
                    icon="add"
                    variant="secondary"
                    size="sm"
                    fullWidth
                    disabled={isSaving}
                    onPress={() => void handleQuickSave(item)}
                  />
                )}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
