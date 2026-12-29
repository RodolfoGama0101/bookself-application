import {
  buildReadingHeatmapWeeks,
  type ReadingDailyPointData,
  type ReadingHeatmapLevel,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Card } from '../ui';

const CELL_SIZE = 11;
const CELL_GAP = 3;
const COLUMN_WIDTH = CELL_SIZE + CELL_GAP;
const WEEKDAY_LABELS = ['Seg', '', 'Qua', '', 'Sex', '', ''] as const;

export interface MobileConsistencyHeatmapProps {
  daily: readonly ReadingDailyPointData[];
  todayStr: string;
}

export function MobileConsistencyHeatmap({ daily, todayStr }: MobileConsistencyHeatmapProps) {
  const { colors, resolvedTheme, colorTheme } = useMobileTheme();
  const scrollRef = useRef<ScrollView | null>(null);
  const didInitialScrollRef = useRef(false);

  const heatmap = useMemo(() => buildReadingHeatmapWeeks(daily, todayStr, 52), [daily, todayStr]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<string | null>(null);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [scrollX, setScrollX] = useState(0);

  const levelPalette = useMemo<
    Record<ReadingHeatmapLevel, { bg: string; opacity: number; borderColor?: string }>
  >(() => {
    const emptyBorder =
      resolvedTheme === 'dark' ? 'rgba(255, 255, 255, 0.06)' : 'rgba(27, 31, 35, 0.06)';

    if (colorTheme === 'papel') {
      if (resolvedTheme === 'dark') {
        return {
          0: { bg: colors.muted, opacity: 1, borderColor: emptyBorder },
          1: { bg: '#0e4429', opacity: 1 },
          2: { bg: '#006d32', opacity: 1 },
          3: { bg: '#26a641', opacity: 1 },
          4: { bg: '#39d353', opacity: 1 },
        };
      }
      return {
        0: { bg: '#ebedf0', opacity: 1, borderColor: emptyBorder },
        1: { bg: '#9be9a8', opacity: 1 },
        2: { bg: '#40c463', opacity: 1 },
        3: { bg: '#30a14e', opacity: 1 },
        4: { bg: '#216e39', opacity: 1 },
      };
    }

    return {
      0: { bg: colors.muted, opacity: 1, borderColor: emptyBorder },
      1: { bg: colors.success, opacity: 0.28 },
      2: { bg: colors.success, opacity: 0.52 },
      3: { bg: colors.success, opacity: 0.76 },
      4: { bg: colors.success, opacity: 1 },
    };
  }, [colorTheme, colors.muted, colors.success, resolvedTheme]);

  // Filter month labels so adjacent text never collides
  const visibleMonthLabels = useMemo(() => {
    const out: Array<{ weekIndex: number; label: string }> = [];
    let lastWeek = -10;
    for (const item of heatmap.monthLabels) {
      if (item.weekIndex >= heatmap.weeks.length - 2) continue;
      if (item.weekIndex - lastWeek < 3) continue;
      out.push(item);
      lastWeek = item.weekIndex;
    }
    return out;
  }, [heatmap.monthLabels, heatmap.weeks.length]);

  const gridWidth = heatmap.weeks.length * COLUMN_WIDTH - CELL_GAP;
  const { currentStreak, bestStreak, activeDays } = heatmap.streaks;

  useEffect(() => {
    if (didInitialScrollRef.current || viewportWidth <= 0) return;
    didInitialScrollRef.current = true;
    const initialX = Math.max(0, gridWidth + 2 - viewportWidth);
    setScrollX(initialX);
    scrollRef.current?.scrollTo({ x: initialX, animated: false });
  }, [gridWidth, viewportWidth]);

  return (
    <Card style={{ gap: 12, overflow: 'hidden' }}>
      {/* Header */}
      <View style={{ gap: 2 }}>
        <Text
          style={{
            fontSize: 15,
            fontWeight: '600',
            color: colors.foreground,
            fontVariant: ['tabular-nums'],
          }}
        >
          {activeDays} {activeDays === 1 ? 'dia ativo' : 'dias ativos'} no último ano
        </Text>
        <Text numberOfLines={1} style={{ fontSize: 12, color: colors.mutedForeground }}>
          {selectedLabel ?? 'Deslize para ver o ano · toque em um dia'}
        </Text>
      </View>

      {/* GitHub-style matrix: fixed weekday column + scrollable 52-week grid */}
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {/* Weekday labels */}
        <View style={{ width: 28, marginRight: 4, flexShrink: 0 }} accessible={false}>
          <View style={{ height: 16 }} />
          <View style={{ gap: CELL_GAP }}>
            {WEEKDAY_LABELS.map((dayLabel, idx) => (
              <View key={idx} style={{ height: CELL_SIZE, justifyContent: 'center' }}>
                {dayLabel ? (
                  <Text
                    style={{
                      fontSize: 10,
                      lineHeight: 11,
                      color: colors.mutedForeground,
                    }}
                  >
                    {dayLabel}
                  </Text>
                ) : null}
              </View>
            ))}
          </View>
        </View>

        {/* Scrollable 52-week columns */}
        <ScrollView
          ref={scrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingEnd: 2 }}
          onLayout={(event) => {
            setViewportWidth(Math.round(event.nativeEvent.layout.width));
          }}
          scrollEventThrottle={16}
          onScroll={(event) => {
            setScrollX(event.nativeEvent.contentOffset.x);
          }}
          style={{ flex: 1, overflow: 'hidden' }}
        >
          <View style={{ width: gridWidth, paddingVertical: 2 }}>
            {/* Month labels row */}
            <View style={{ height: 16, position: 'relative' }} accessible={false}>
              {visibleMonthLabels.map((item) => {
                const left = item.weekIndex * COLUMN_WIDTH;
                if (viewportWidth > 0 && left < scrollX - 1) return null;
                return (
                  <Text
                    key={`${item.weekIndex}-${item.label}`}
                    style={{
                      position: 'absolute',
                      left,
                      top: 1,
                      fontSize: 10,
                      lineHeight: 12,
                      color: colors.mutedForeground,
                    }}
                  >
                    {item.label}
                  </Text>
                );
              })}
            </View>

            {/* Weeks x 7 days */}
            <View style={{ flexDirection: 'row', gap: CELL_GAP }}>
              {heatmap.weeks.map((week) => (
                <View key={week.weekIndex} style={{ gap: CELL_GAP }}>
                  {week.days.map((cell) => {
                    if (!cell.inRange) {
                      return (
                        <View key={cell.date} style={{ width: CELL_SIZE, height: CELL_SIZE }} />
                      );
                    }
                    const styleToken = levelPalette[cell.level];
                    const isSelected = selectedDate === cell.date;
                    const borderWidth = isSelected
                      ? 1.5
                      : cell.isToday
                        ? 1
                        : styleToken.borderColor
                          ? StyleSheet.hairlineWidth
                          : 0;
                    const borderColor =
                      isSelected || cell.isToday
                        ? colors.foreground
                        : (styleToken.borderColor ?? 'transparent');

                    return (
                      <Pressable
                        key={cell.date}
                        hitSlop={2}
                        accessibilityRole="button"
                        accessibilityLabel={cell.label}
                        accessibilityState={{ selected: isSelected }}
                        onPress={() => {
                          setSelectedDate(cell.date);
                          setSelectedLabel(cell.label);
                        }}
                        style={{
                          width: CELL_SIZE,
                          height: CELL_SIZE,
                          borderRadius: 2.5,
                          backgroundColor: styleToken.bg,
                          opacity: styleToken.opacity,
                          borderWidth,
                          borderColor,
                        }}
                      />
                    );
                  })}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>

      {/* Footer: streak summary + GitHub legend */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: colors.border,
          paddingTop: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
          <Ionicons name="flame" size={14} color={colors.success} accessible={false} />
          <Text
            numberOfLines={1}
            style={{
              fontSize: 12,
              color: colors.mutedForeground,
              fontVariant: ['tabular-nums'],
            }}
          >
            <Text style={{ fontWeight: '600', color: colors.foreground }}>{currentStreak}d</Text> ·
            Recorde{' '}
            <Text style={{ fontWeight: '600', color: colors.foreground }}>{bestStreak}d</Text>
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Text style={{ fontSize: 10, color: colors.mutedForeground, marginRight: 2 }}>Menos</Text>
          {([0, 1, 2, 3, 4] as const).map((lvl) => {
            const token = levelPalette[lvl];
            return (
              <View
                key={lvl}
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 2,
                  backgroundColor: token.bg,
                  opacity: token.opacity,
                  borderWidth: token.borderColor ? StyleSheet.hairlineWidth : 0,
                  borderColor: token.borderColor ?? 'transparent',
                }}
              />
            );
          })}
          <Text style={{ fontSize: 10, color: colors.mutedForeground, marginLeft: 2 }}>Mais</Text>
        </View>
      </View>
    </Card>
  );
}
