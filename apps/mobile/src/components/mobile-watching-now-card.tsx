import { computeNextEpisodeUpdate, DESIGN_TOKENS, formatSeriesPosition } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import type { MediaItem } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';
import { MobileCover } from './mobile-cover';
import { Card, ProgressBar } from './ui';

interface MobileWatchingNowCardProps {
  seriesList: readonly MediaItem[];
  advancingId: string | null;
  onAdvanceEpisode: (series: MediaItem) => Promise<void> | void;
}

export function MobileWatchingNowCard({
  seriesList,
  advancingId,
  onAdvanceEpisode,
}: MobileWatchingNowCardProps) {
  const { colors } = useMobileTheme();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const serifFont = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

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
    <Card style={{ backgroundColor: colors.feature, borderColor: colors.feature, gap: 14 }}>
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
              fontSize: 11,
              fontWeight: '700',
              letterSpacing: 0.6,
              color: colors.featureAccent,
            }}
          >
            ASSISTINDO AGORA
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
              borderRadius: 9999,
              backgroundColor: 'rgba(166, 198, 255, 0.18)',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: colors.featureAccent,
                fontVariant: ['tabular-nums'],
              }}
            >
              {activeIndex + 1}/{seriesList.length} ⇄
            </Text>
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <MobileCover
          type="series"
          title={active.title}
          coverUrl={active.coverUrl}
          width={68}
          height={102}
        />

        <View style={{ flex: 1, gap: 6 }}>
          <Text
            numberOfLines={2}
            style={{
              fontFamily: serifFont,
              fontSize: 18,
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
                  backgroundColor: 'rgba(166, 198, 255, 0.2)',
                  borderRadius: 6,
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                }}
              >
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: '700',
                    color: colors.featureAccent,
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
                  fontSize: 11,
                  color: colors.featureAccent,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.progressLabel}
              </Text>
            ) : null}
            {position.percentage !== null ? (
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: colors.featureMuted,
                  fontVariant: ['tabular-nums'],
                }}
              >
                {position.percentage}%
              </Text>
            ) : null}
            {!position.badge && !position.progressLabel ? (
              <Text style={{ fontSize: 11, color: colors.featureMuted }}>
                Pronta para registrar o 1º episódio
              </Text>
            ) : null}
          </View>

          {position.percentage !== null ? (
            <ProgressBar
              value={position.percentage}
              label={`Progresso de ${active.title}`}
              valueText={position.progressLabel ?? `${position.percentage}%`}
              tone="feature"
              height={6}
            />
          ) : null}
        </View>
      </View>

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
            backgroundColor: colors.featureAccent,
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
            color={colors.feature}
            accessible={false}
          />
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.feature }}>
            {isPending ? 'Salvando...' : `+1 ep (${next.displayLabel})`}
          </Text>
        </Pressable>
      ) : null}
    </Card>
  );
}
