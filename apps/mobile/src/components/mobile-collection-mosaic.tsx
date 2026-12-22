import {
  buildCollectionMonogram,
  type CollectionPreviewSlot,
  getCoverImageUrl,
  type MediaType,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { type ComponentProps, useState } from 'react';
import { PixelRatio, Platform, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../lib/theme-provider';

const COVER_ICONS: Record<MediaType, ComponentProps<typeof Ionicons>['name']> = {
  book: 'book-outline',
  movie: 'film-outline',
  series: 'tv-outline',
  music: 'musical-notes-outline',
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
  const sized = getCoverImageUrl(original, PixelRatio.getPixelSizeForLayoutSize(cellSize));
  const [attempt, setAttempt] = useState<'sized' | 'original' | 'failed'>('sized');
  const uri = attempt === 'sized' ? sized : attempt === 'original' ? original : null;

  const palette = {
    book: { background: '#18181B', text: '#FAFAFA', icon: '#D4D4D8' },
    movie: { background: '#27272A', text: '#FAFAFA', icon: '#D4D4D8' },
    series: { background: '#0C4A6E', text: '#F0F9FF', icon: '#7DD3FC' },
    music: { background: '#14532D', text: '#F0FDF4', icon: '#86EFAC' },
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
  const serifFont = Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' });

  if (visible.length === 0) {
    return (
      <View
        accessible={false}
        style={{
          width: size,
          height: size,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: colors.primary,
          backgroundColor: colors.feature,
          padding: 10,
          justifyContent: 'space-between',
          flexShrink: 0,
        }}
      >
        <Text
          style={{
            fontFamily: serifFont,
            fontSize: size >= 96 ? 28 : 22,
            fontWeight: '700',
            color: colors.featureForeground,
          }}
        >
          {monogram}
        </Text>
        <View style={{ alignItems: 'flex-end' }}>
          <Ionicons name="layers-outline" size={16} color={colors.featureAccent} />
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
        borderRadius: 14,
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
                      fontFamily: serifFont,
                      fontSize: 10,
                      fontWeight: '700',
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
                      backgroundColor: colors.primary,
                      opacity: 0.35,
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
            backgroundColor: 'rgba(16, 38, 87, 0.92)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.25)',
          }}
        >
          <Text
            style={{
              fontSize: 10,
              fontWeight: '700',
              color: '#FFFFFF',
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
