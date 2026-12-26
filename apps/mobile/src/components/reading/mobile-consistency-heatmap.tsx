import {
  buildReadingHeatmapWeeks,
  DESIGN_TOKENS,
  type ReadingDailyPointData,
  type ReadingHeatmapLevel,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Card } from '../ui';

export interface MobileConsistencyHeatmapProps {
  daily: readonly ReadingDailyPointData[];
  todayStr: string;
}

export function MobileConsistencyHeatmap({ daily, todayStr }: MobileConsistencyHeatmapProps) {
  const { colors } = useMobileTheme();
  const displayHeatmap = useMemo(
    () => buildReadingHeatmapWeeks(daily, todayStr, 12),
    [daily, todayStr],
  );
  const yearStreaks = useMemo(
    () => buildReadingHeatmapWeeks(daily, todayStr, 52).streaks,
    [daily, todayStr],
  );
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const levelStyle = useMemo<Record<ReadingHeatmapLevel, { bg: string; opacity: number }>>(
    () => ({
      0: { bg: colors.muted, opacity: 1 },
      1: { bg: colors.successSubtle, opacity: 0.7 },
      2: { bg: colors.successSubtle, opacity: 1 },
      3: { bg: colors.success, opacity: 0.72 },
      4: { bg: colors.success, opacity: 1 },
    }),
    [colors.muted, colors.success, colors.successSubtle],
  );

  return (
    <Card style={{ gap: 12 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text
            style={{
              fontSize: 16,
              fontWeight: '600',
              color: colors.foreground,
            }}
          >
            Constância (12 semanas)
          </Text>
          <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
            {selectedLabel ?? 'Toque em um dia para inspecionar'}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Menos</Text>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <View
              key={lvl}
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                backgroundColor: levelStyle[lvl].bg,
                opacity: levelStyle[lvl].opacity,
              }}
            />
          ))}
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Mais</Text>
        </View>
      </View>

      {/* 12 weeks x 7 days */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
        {displayHeatmap.weeks.map((week) => (
          <View key={week.weekIndex} style={{ flex: 1, gap: 4, alignItems: 'center' }}>
            {week.days.map((cell) =>
              cell.inRange ? (
                <Pressable
                  key={cell.date}
                  accessibilityRole="button"
                  accessibilityLabel={cell.label}
                  onPress={() => setSelectedLabel(cell.label)}
                  style={{
                    width: '100%',
                    aspectRatio: 1,
                    maxWidth: 20,
                    borderRadius: 4,
                    backgroundColor: levelStyle[cell.level].bg,
                    opacity: levelStyle[cell.level].opacity,
                    borderWidth: cell.isToday ? 1.5 : 0,
                    borderColor: cell.isToday ? colors.foreground : 'transparent',
                  }}
                />
              ) : (
                <View
                  key={cell.date}
                  style={{
                    width: '100%',
                    aspectRatio: 1,
                    maxWidth: 20,
                  }}
                />
              ),
            )}
          </View>
        ))}
      </View>

      {/* Streak Summary Callout (computed over 52 weeks) */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: colors.surfaceSubtle,
          borderRadius: DESIGN_TOKENS.radius.md,
          paddingHorizontal: 12,
          paddingVertical: 10,
        }}
      >
        <Ionicons name="flame" size={16} color={colors.success} />
        <Text
          style={{
            flex: 1,
            fontSize: 12,
            color: colors.foreground,
            fontVariant: ['tabular-nums'],
          }}
        >
          Sequência: <Text style={{ fontWeight: '700' }}>{yearStreaks.currentStreak}d</Text> ·
          Recorde: <Text style={{ fontWeight: '700' }}>{yearStreaks.bestStreak}d</Text> ·{' '}
          <Text style={{ fontWeight: '700' }}>{yearStreaks.activeDays}</Text> dias lidos (12m)
        </Text>
      </View>
    </Card>
  );
}
