import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function PageHeader({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const { colors, scaleFont, scaleLineHeight } = useMobileTheme();

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: eyebrow ? 'flex-end' : 'center',
        justifyContent: 'space-between',
        gap: 12,
        paddingTop: 4,
        paddingBottom: 6,
      }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        {eyebrow ? (
          <Text
            numberOfLines={1}
            style={{
              fontSize: scaleFont(13),
              lineHeight: scaleLineHeight(17),
              fontWeight: '500',
              color: colors.mutedForeground,
            }}
          >
            {eyebrow}
          </Text>
        ) : null}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{
            fontSize: scaleFont(26),
            lineHeight: scaleLineHeight(32),
            fontWeight: '700',
            letterSpacing: -0.5,
            color: colors.foreground,
          }}
        >
          {title}
        </Text>
        {description ? (
          <Text
            numberOfLines={2}
            style={{
              marginTop: 2,
              fontSize: scaleFont(13),
              lineHeight: scaleLineHeight(19),
              color: colors.mutedForeground,
            }}
          >
            {description}
          </Text>
        ) : null}
      </View>
      {action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {action}
        </View>
      ) : null}
    </View>
  );
}
