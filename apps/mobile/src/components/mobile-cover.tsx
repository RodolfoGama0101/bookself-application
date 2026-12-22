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
  music: 'musical-notes-outline',
  series: 'tv-outline',
};

interface MobileCoverProps {
  type: CoverType;
  title: string;
  coverUrl?: string | null;
  width?: number;
  height?: number;
  framed?: boolean;
  priority?: 'low' | 'normal' | 'high';
}

export function MobileCover({
  coverUrl,
  width: explicitWidth,
  height: explicitHeight,
  framed,
  priority = 'normal',
  ...props
}: MobileCoverProps) {
  const { colors } = useMobileTheme();
  const width = explicitWidth ?? (props.type === 'music' ? 68 : 60);
  const height = explicitHeight ?? (props.type === 'music' ? width : Math.round((width * 3) / 2));
  const original = getCoverImageUrl(coverUrl);
  const targetPx = Math.round(width * Math.min(PixelRatio.get(), 2));
  const source = getCoverImageUrl(original, targetPx);
  const showFrame = props.type === 'music' && Boolean(framed);

  const coverNode = (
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

  if (!showFrame) {
    return coverNode;
  }

  return (
    <View
      style={{
        padding: 5,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSubtle,
        alignSelf: 'flex-start',
        flexShrink: 0,
      }}
    >
      {coverNode}
    </View>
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
    music: { background: colors.successSubtle, icon: colors.success, text: colors.foreground },
  }[type];
  const name = title || 'Sem título';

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
      ) : (
        <View style={{ flex: 1, justifyContent: 'space-between', padding: 6 }}>
          <Text
            numberOfLines={type === 'book' && height >= 64 ? 3 : 2}
            style={{ fontSize: 10, fontWeight: '700', color: palette.text }}
          >
            {name}
          </Text>
          <Ionicons name={COVER_ICONS[type]} size={13} color={palette.icon} accessible={false} />
        </View>
      )}
    </View>
  );
}
