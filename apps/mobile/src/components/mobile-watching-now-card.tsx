import { computeNextEpisodeUpdate, DESIGN_TOKENS, formatSeriesPosition } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { Badge, Card, ProgressBar } from './ui';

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
    <Card style={{ backgroundColor: colors.card, borderColor: colors.border, gap: 14 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="tv-outline" size={14} color={colors.mutedForeground} accessible={false} />
          <Text
            style={{
              fontSize: 12,
              fontWeight: '600',
              color: colors.mutedForeground,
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
            style={{
              minHeight: DESIGN_TOKENS.layout.minTouchTarget,
              paddingHorizontal: 12,
              paddingVertical: 6,
              borderRadius: DESIGN_TOKENS.radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surfaceSubtle,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: '500',
                color: colors.foreground,
                fontVariant: ['tabular-nums'],
              }}
            >
              {activeIndex + 1}/{seriesList.length} ⇄
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver detalhes de ${active.title}`}
        onPress={() => onOpenDetails?.(active)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}
      >
        <MobileCover
          type="series"
          title={active.title}
          coverUrl={active.coverUrl}
          width={68}
          height={102}
          priority="high"
        />

        <View style={{ flex: 1, gap: 6 }}>
          <Text
            numberOfLines={2}
            style={{
              fontSize: 17,
              fontWeight: '600',
              color: colors.foreground,
            }}
          >
            {active.title}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
            {active.details.creator ?? 'Série em andamento'}
            {active.details.releaseYear ? ` · ${active.details.releaseYear}` : ''}
          </Text>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {position.badge ? <Badge label={position.badge} tone="secondary" /> : null}
            {position.progressLabel ? (
              <Text
                style={{
                  fontSize: 12,
                  color: colors.mutedForeground,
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
                  color: colors.foreground,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.percentage}%
              </Text>
            ) : null}
            {!position.badge && !position.progressLabel ? (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Pronta para registrar o 1º episódio
              </Text>
            ) : null}
          </View>

          {position.percentage !== null ? (
            <ProgressBar
              value={position.percentage}
              label={`Progresso de ${active.title}`}
              valueText={position.progressLabel ?? `${position.percentage}%`}
              tone="success"
              height={6}
            />
          ) : null}
        </View>
      </Pressable>

      {next ? (
        <Pressable
          testID="media-hero-advance-episode"
          accessibilityRole="button"
          accessibilityLabel={`Avançar +1 episódio em ${active.title} (${next.displayLabel})`}
          accessibilityState={{ disabled: isPending }}
          disabled={isPending}
          onPress={() => void onAdvanceEpisode(active)}
          style={{
            minHeight: DESIGN_TOKENS.layout.minTouchTarget,
            borderRadius: DESIGN_TOKENS.radius.md,
            backgroundColor: colors.primary,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            paddingHorizontal: 16,
            paddingVertical: 10,
            opacity: isPending ? 0.65 : 1,
          }}
        >
          <Ionicons
            name="play-skip-forward-outline"
            size={18}
            color={colors.primaryForeground}
            accessible={false}
          />
          <Text style={{ fontSize: 13, fontWeight: '600', color: colors.primaryForeground }}>
            {isPending ? 'Salvando...' : `+1 ep (${next.displayLabel})`}
          </Text>
        </Pressable>
      ) : null}
    </Card>
  );
}
