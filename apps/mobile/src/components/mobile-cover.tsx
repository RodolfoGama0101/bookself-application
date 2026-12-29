import { Ionicons } from '@expo/vector-icons';
import { getCoverImageUrl, type CatalogMediaType } from '@bookself/shared';
import { Image } from 'expo-image';
import { type ComponentProps, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../lib/theme-provider';

type CoverType = CatalogMediaType | 'book';

const COVER_ICONS: Record<CoverType, ComponentProps<typeof Ionicons>['name']> = {
  book: 'book-outline',
  movie: 'film-outline',
  series: 'tv-outline',
};

function buildCoverMonogram(title: string): string {
  const words = title
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  if (words.length === 0) return 'BK';
  if (words.length === 1) {
    return (words[0] ?? '').slice(0, 2).toUpperCase();
  }
  const first = words[0]?.[0] ?? '';
  const second = words[1]?.[0] ?? '';
  return `${first}${second}`.toUpperCase();
}

interface MobileCoverProps {
  type: CoverType;
  title: string;
  coverUrl?: string | null;
  width?: number;
  height?: number;
  priority?: 'low' | 'normal' | 'high';
}

export function MobileCover({
  coverUrl,
  width: explicitWidth,
  height: explicitHeight,
  priority = 'normal',
  ...props
}: MobileCoverProps) {
  const width = explicitWidth ?? 60;
  const height = explicitHeight ?? Math.round((width * 3) / 2);
  const original = getCoverImageUrl(coverUrl);
  const targetPx = Math.round(width * Math.min(PixelRatio.get(), 2));
  const source = getCoverImageUrl(original, targetPx);

  return (
    <CoverContent
      key={`${original}:${source}`}
      original={original}
      source={source}
      width={width}
      height={height}
      priority={priority}
      {...props}
    />
  );
}

function CoverContent({
  type,
  title,
  original,
  source,
  width,
  height,
  priority,
}: Pick<MobileCoverProps, 'type' | 'title'> & {
  original: string | null;
  source: string | null;
  width: number;
  height: number;
  priority: 'low' | 'normal' | 'high';
}) {
  const { colors } = useMobileTheme();
  const [attempt, setAttempt] = useState<'sized' | 'original' | 'failed'>('sized');
  const uri = attempt === 'sized' ? source : attempt === 'original' ? original : null;
  const palette = {
    book: { background: colors.secondary, icon: colors.primary, text: colors.secondaryForeground },
    movie: { background: colors.secondary, icon: colors.primary, text: colors.foreground },
    series: { background: colors.infoSubtle, icon: colors.info, text: colors.foreground },
  }[type];
  const name = title || 'Sem título';
  const monogram = buildCoverMonogram(name);

  return (
    <View
      style={{
        width,
        height,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: uri ? colors.surfaceSubtle : palette.background,
        overflow: 'hidden',
        flexShrink: 0,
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
          priority={priority}
          accessibilityLabel={`Capa de ${name}`}
          accessible
          onError={() => setAttempt(uri !== original ? 'original' : 'failed')}
          style={StyleSheet.absoluteFill}
        />
      ) : width < 72 ? (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: 4,
            padding: 4,
          }}
        >
          <Ionicons
            name={COVER_ICONS[type]}
            size={width >= 52 ? 18 : 15}
            color={palette.icon}
            accessible={false}
          />
          <Text
            numberOfLines={1}
            style={{
              fontSize: width >= 52 ? 12 : 10,
              fontWeight: '700',
              letterSpacing: 0.5,
              color: palette.text,
            }}
          >
            {monogram}
          </Text>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: 'space-between', padding: 10 }}>
          <Text
            numberOfLines={3}
            style={{ fontSize: 12, lineHeight: 16, fontWeight: '700', color: palette.text }}
          >
            {name}
          </Text>
          <Ionicons name={COVER_ICONS[type]} size={16} color={palette.icon} accessible={false} />
        </View>
      )}
    </View>
  );
}
