import type { StatusTone } from '@bookself/shared';
import { type StyleProp, Text, View, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type BadgeTone = StatusTone | 'secondary' | 'info';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  style?: StyleProp<ViewStyle>;
}

export function Badge({ label, tone = 'secondary', style }: BadgeProps) {
  const { colors } = useMobileTheme();

  const styleMap: Record<BadgeTone, { bg: string; text: string }> = {
    primary: { bg: colors.primary, text: colors.primaryForeground },
    secondary: { bg: colors.secondary, text: colors.secondaryForeground },
    muted: { bg: colors.muted, text: colors.mutedForeground },
    success: { bg: colors.successSubtle, text: colors.successForeground },
    warning: { bg: colors.warningSubtle, text: colors.warningForeground },
    destructive: { bg: colors.destructiveSubtle, text: colors.destructiveForeground },
    info: { bg: colors.infoSubtle, text: colors.infoForeground },
  };

  const selected = styleMap[tone];

  return (
    <View
      style={[
        {
          backgroundColor: selected.bg,
          borderRadius: 9999,
          paddingHorizontal: 10,
          paddingVertical: 4,
          alignSelf: 'flex-start',
        },
        style,
      ]}
    >
      <Text
        style={{
          color: selected.text,
          fontSize: 11,
          fontWeight: '600',
          fontVariant: ['tabular-nums'],
        }}
      >
        {label}
      </Text>
    </View>
  );
}
