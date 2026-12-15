import {
  buildReadingHeatmapWeeks,
  DESIGN_TOKENS,
  type ReadingDailyPointData,
  type ReadingHeatmapLevel,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Card } from '../ui';

export interface MobileConsistencyHeatmapProps {
  daily: readonly ReadingDailyPointData[];
  todayStr: string;
}

export function MobileConsistencyHeatmap({ daily, todayStr }: MobileConsistencyHeatmapProps) {
  const { colors, resolvedTheme } = useMobileTheme();
  const heatmap = useMemo(() => buildReadingHeatmapWeeks(daily, todayStr, 12), [daily, todayStr]);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);

  const levelColor = useMemo<Record<ReadingHeatmapLevel, string>>(
    () => ({
      0: colors.muted,
      1: resolvedTheme === 'dark' ? '#1E3A70' : '#BDDAFF',
      2: resolvedTheme === 'dark' ? '#2E5EC9' : '#78AAFF',
      3: colors.primary,
      4: resolvedTheme === 'dark' ? '#A6C6FF' : colors.feature,
    }),
    [colors.feature, colors.muted, colors.primary, resolvedTheme],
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
              fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }),
              fontSize: 17,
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
                backgroundColor: levelColor[lvl],
              }}
            />
          ))}
          <Text style={{ fontSize: 10, color: colors.mutedForeground }}>Mais</Text>
        </View>
      </View>

      {/* 12 weeks x 7 days */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 4 }}>
        {heatmap.weeks.map((week) => (
          <View key={week.weekIndex} style={{ flex: 1, gap: 4, alignItems: 'center' }}>
            {week.days.map((cell) =>
              cell.inRange ? (
                <Pressable
                  key={cell.date}
                  accessibilityRole="button"
                  accessibilityLabel={cell.label}
                  hitSlop={6}
                  onPress={() => setSelectedLabel(cell.label)}
                  style={{
                    width: '100%',
                    aspectRatio: 1,
                    maxWidth: 20,
                    borderRadius: 4,
                    backgroundColor: levelColor[cell.level],
                    borderWidth: cell.isToday ? 1.5 : 0,
                    borderColor: cell.isToday ? colors.primary : 'transparent',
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

      {/* Streak Summary Callout */}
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
        <Ionicons name="flame" size={16} color={colors.primary} />
        <Text
          style={{
            flex: 1,
            fontSize: 12,
            color: colors.foreground,
            fontVariant: ['tabular-nums'],
          }}
        >
          Sequência: <Text style={{ fontWeight: '700' }}>{heatmap.streaks.currentStreak}d</Text> ·
          Recorde: <Text style={{ fontWeight: '700' }}>{heatmap.streaks.bestStreak}d</Text> ·{' '}
          <Text style={{ fontWeight: '700' }}>{heatmap.streaks.activeDays}</Text> dias ativos
        </Text>
      </View>
    </Card>
  );
}
