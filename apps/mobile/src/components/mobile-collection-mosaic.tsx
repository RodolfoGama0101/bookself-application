import {
  buildCollectionMonogram,
  type CollectionPreviewSlot,
  getCoverImageUrl,
  type MediaType,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { type ComponentProps, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../lib/theme-provider';

const COVER_ICONS: Record<MediaType, ComponentProps<typeof Ionicons>['name']> = {
  book: 'book-outline',
  movie: 'film-outline',
  series: 'tv-outline',
};

interface MobileCollectionMosaicProps {
  items: readonly CollectionPreviewSlot[];
  name: string;
  totalCount?: number;
  size?: number;
}

function MosaicCell({ slot, cellSize }: { slot: CollectionPreviewSlot; cellSize: number }) {
  const { colors } = useMobileTheme();
  const original = getCoverImageUrl(slot.coverUrl);
  const targetPx = Math.round(cellSize * Math.min(PixelRatio.get(), 2));
  const sized = getCoverImageUrl(original, targetPx);
  const [attempt, setAttempt] = useState<'sized' | 'original' | 'failed'>('sized');
  const uri = attempt === 'sized' ? sized : attempt === 'original' ? original : null;

  const palette = {
    book: {
      background: colors.primary,
      text: colors.primaryForeground,
      icon: colors.primaryForeground,
    },
    movie: {
      background: colors.secondary,
      text: colors.secondaryForeground,
      icon: colors.mutedForeground,
    },
    series: {
      background: colors.surfaceSubtle,
      text: colors.foreground,
      icon: colors.mutedForeground,
    },
  }[slot.type];

  return (
    <View
      style={{
        width: cellSize,
        height: cellSize,
        borderRadius: 6,
        overflow: 'hidden',
        backgroundColor: uri ? colors.surfaceSubtle : palette.background,
      }}
    >
      {uri ? (
        <Image
          key={uri}
          source={uri}
          cachePolicy="memory-disk"
          contentFit="cover"
          transition={180}
          recyclingKey={uri}
          accessible={false}
          onError={() => setAttempt(uri !== original ? 'original' : 'failed')}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={{ flex: 1, justifyContent: 'space-between', padding: 4 }}>
          <Text
            numberOfLines={2}
            style={{ fontSize: 8, fontWeight: '700', lineHeight: 10, color: palette.text }}
          >
            {slot.title || 'Sem título'}
          </Text>
          <Ionicons name={COVER_ICONS[slot.type]} size={10} color={palette.icon} />
        </View>
      )}
    </View>
  );
}

export function MobileCollectionMosaic({
  items,
  name,
  totalCount,
  size = 84,
}: MobileCollectionMosaicProps) {
  const { colors } = useMobileTheme();
  const visible = items.slice(0, 4);
  const monogram = buildCollectionMonogram(name);
  const effectiveTotal = Math.max(totalCount ?? visible.length, visible.length);
  const extraCount = Math.max(0, effectiveTotal - 4);

  if (visible.length === 0) {
    return (
      <View
        accessible={false}
        style={{
          width: size,
          height: size,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.primary,
          padding: 10,
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <Text
          style={{
            fontSize: size >= 96 ? 28 : 22,
            fontWeight: '600',
            color: colors.primaryForeground,
          }}
        >
          {monogram}
        </Text>
        <View style={{ alignItems: 'flex-end' }}>
          <Ionicons name="layers-outline" size={16} color={colors.primaryForeground} />
        </View>
      </View>
    );
  }

  const gap = 2;
  const padding = 2;
  const cellSize = Math.floor((size - padding * 2 - gap - 2) / 2);

  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSubtle,
        padding,
        overflow: 'hidden',
        flexShrink: 0,
        justifyContent: 'space-between',
      }}
    >
      {[0, 1].map((rowIndex) => (
        <View key={rowIndex} style={{ flexDirection: 'row', gap }}>
          {[0, 1].map((colIndex) => {
            const idx = rowIndex * 2 + colIndex;
            const slot = visible[idx];
            if (slot) {
              return <MosaicCell key={`${slot.id}-${idx}`} slot={slot} cellSize={cellSize} />;
            }
            return (
              <View
                key={`empty-${idx}`}
                style={{
                  width: cellSize,
                  height: cellSize,
                  borderRadius: 6,
                  backgroundColor: colors.secondary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {idx === visible.length ? (
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: '600',
                      color: colors.secondaryForeground,
                    }}
                  >
                    {monogram}
                  </Text>
                ) : (
                  <View
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: 9999,
                      backgroundColor: colors.mutedForeground,
                      opacity: 0.4,
                    }}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}

      {extraCount > 0 ? (
        <View
          style={{
            position: 'absolute',
            bottom: 4,
            right: 4,
            borderRadius: 6,
            paddingHorizontal: 5,
            paddingVertical: 1,
            backgroundColor: colors.primary,
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: '600',
              color: colors.primaryForeground,
              fontVariant: ['tabular-nums'],
            }}
          >
            +{extraCount}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
