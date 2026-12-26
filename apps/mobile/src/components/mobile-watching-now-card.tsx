import { computeNextEpisodeUpdate, formatSeriesPosition } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { ProgressBar } from './ui';

interface MobileWatchingNowCardProps {
  seriesList: readonly MediaItem[];
  advancingId: string | null;
  onAdvanceEpisode: (series: MediaItem) => Promise<void> | void;
  onOpenDetails?: (series: MediaItem) => void;
}

export function MobileWatchingNowCard({
  seriesList,
  advancingId,
  onAdvanceEpisode,
  onOpenDetails,
}: MobileWatchingNowCardProps) {
  const { colors } = useMobileTheme();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const activeIndex = useMemo(() => {
    if (seriesList.length === 0) return -1;
    if (selectedId) {
      const idx = seriesList.findIndex((item) => item.id === selectedId);
      if (idx >= 0) return idx;
    }
    return 0;
  }, [selectedId, seriesList]);

  const active = activeIndex >= 0 ? (seriesList[activeIndex] ?? null) : null;
  if (!active) return null;

  const position = formatSeriesPosition(active.details);
  const next = computeNextEpisodeUpdate(active);
  const isPending = advancingId === active.id;

  function cycleSeries() {
    if (seriesList.length <= 1) return;
    const nextIndex = (activeIndex + 1) % seriesList.length;
    const nextItem = seriesList[nextIndex];
    if (nextItem) {
      setSelectedId(nextItem.id);
    }
  }

  return (
    <View
      style={{
        borderRadius: 20,
        backgroundColor: colors.feature,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.border,
        padding: 16,
        gap: 14,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="tv-outline" size={14} color={colors.featureAccent} accessible={false} />
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: colors.featureMuted,
            }}
          >
            Assistindo agora
          </Text>
        </View>

        {seriesList.length > 1 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Alternar série em andamento (${activeIndex + 1} de ${seriesList.length})`}
            onPress={cycleSeries}
            hitSlop={6}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 9999,
              backgroundColor: 'rgba(255,255,255,0.12)',
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Ionicons name="swap-horizontal" size={13} color={colors.featureForeground} />
            <Text
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: colors.featureForeground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {activeIndex + 1}/{seriesList.length}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver detalhes de ${active.title}`}
        onPress={() => onOpenDetails?.(active)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <MobileCover
          type="series"
          title={active.title}
          coverUrl={active.coverUrl}
          width={64}
          height={96}
          priority="high"
        />

        <View style={{ flex: 1, gap: 6 }}>
          <Text
            numberOfLines={2}
            style={{
              fontSize: 17,
              lineHeight: 22,
              fontWeight: '700',
              color: colors.featureForeground,
            }}
          >
            {active.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.featureMuted }}>
            {active.details.creator ?? 'Série em andamento'}
            {active.details.releaseYear ? ` · ${active.details.releaseYear}` : ''}
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {position.badge ? (
              <View
                style={{
                  borderRadius: 9999,
                  backgroundColor: 'rgba(255,255,255,0.14)',
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '600',
                    color: colors.featureForeground,
                    fontVariant: ['tabular-nums'],
                  }}
                >
                  {position.badge}
                </Text>
              </View>
            ) : null}
            {position.progressLabel ? (
              <Text
                style={{
                  fontSize: 12,
                  color: colors.featureMuted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.progressLabel}
              </Text>
            ) : null}
            {position.percentage !== null ? (
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: '600',
                  color: colors.featureAccent,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.percentage}%
              </Text>
            ) : null}
          </View>

          {position.percentage !== null ? (
            <ProgressBar
              value={position.percentage}
              label={`Progresso de ${active.title}`}
              valueText={position.progressLabel ?? `${position.percentage}%`}
              tone="feature"
              height={5}
            />
          ) : null}
        </View>
      </Pressable>

      {next ? (
        <Pressable
          testID="media-hero-advance-episode"
          accessibilityRole="button"
          accessibilityLabel={`Avançar +1 episódio em ${active.title} (${next.displayLabel})`}
          disabled={isPending}
          onPress={() => void onAdvanceEpisode(active)}
          style={({ pressed }) => ({
            minHeight: 42,
            borderRadius: 12,
            backgroundColor: colors.featureForeground,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            opacity: isPending ? 0.5 : pressed ? 0.85 : 1,
          })}
        >
          <Ionicons name="play-skip-forward" size={16} color={colors.feature} />
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.feature }}>
            {isPending ? 'Salvando...' : `+1 ep (${next.displayLabel})`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
