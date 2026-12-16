import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  const { colors, scaleFont, scaleLineHeight } = useMobileTheme();
  const titleScale = DESIGN_TOKENS.typography.scale.displayLgMobile;
  const bodyScale = DESIGN_TOKENS.typography.scale.bodyMd;

  return (
    <View
      style={{
        gap: DESIGN_TOKENS.spacing.md,
        paddingBottom: DESIGN_TOKENS.spacing.lg,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View style={{ gap: 6 }}>
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: Platform.select({ ios: 'Georgia', android: 'serif', default: 'Georgia' }),
            fontSize: scaleFont(titleScale.fontSize),
            lineHeight: scaleLineHeight(titleScale.lineHeight),
            fontWeight: titleScale.fontWeight,
            letterSpacing: -0.4,
            color: colors.foreground,
          }}
        >
          {title}
        </Text>
        {description ? (
          <Text
            style={{
              fontSize: scaleFont(bodyScale.fontSize),
              lineHeight: scaleLineHeight(bodyScale.lineHeight),
              color: colors.mutedForeground,
            }}
          >
            {description}
          </Text>
        ) : null}
      </View>
      {action ? <View style={{ alignSelf: 'flex-start' }}>{action}</View> : null}
    </View>
  );
}
