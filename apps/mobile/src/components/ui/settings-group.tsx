import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Badge, type BadgeTone } from './badge';

export function SettingsSection({
  title,
  description,
  rightAccessory,
  children,
}: {
  title?: string;
  description?: string;
  rightAccessory?: ReactNode;
  children: ReactNode;
}) {
  const { colors, scaleFont, scaleLineHeight } = useMobileTheme();
  return (
    <View style={{ gap: DESIGN_TOKENS.spacing.sm }}>
      {title || rightAccessory ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingHorizontal: 4,
          }}
        >
          {title ? (
            <Text
              accessibilityRole="header"
              style={{
                fontSize: scaleFont(11),
                lineHeight: scaleLineHeight(15),
                fontWeight: '700',
                letterSpacing: 0.7,
                textTransform: 'uppercase',
                color: colors.mutedForeground,
                flex: 1,
              }}
            >
              {title}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {rightAccessory}
        </View>
      ) : null}

      <View
        style={{
          backgroundColor: colors.card,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: DESIGN_TOKENS.radius.xl,
          overflow: 'hidden',
        }}
      >
        {children}
      </View>

      {description ? (
        <Text
          style={{
            fontSize: scaleFont(11),
            lineHeight: scaleLineHeight(16),
            color: colors.mutedForeground,
            paddingHorizontal: 4,
          }}
        >
          {description}
        </Text>
      ) : null}
    </View>
  );
}

export interface SettingsRowProps {
  title: string;
  subtitle?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  iconTone?: 'primary' | 'success' | 'warning' | 'destructive' | 'muted';
  value?: string;
  badge?: { label: string; tone?: BadgeTone };
  onPress?: () => void;
  trailing?: ReactNode;
  showChevron?: boolean;
  disabled?: boolean;
  isLast?: boolean;
  destructive?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}

export function SettingsRow({
  title,
  subtitle,
  icon,
  iconTone = 'primary',
  value,
  badge,
  onPress,
  trailing,
  showChevron,
  disabled = false,
  isLast = false,
  destructive = false,
  testID,
  accessibilityLabel,
}: SettingsRowProps) {
  const { colors, scaleFont, scaleLineHeight } = useMobileTheme();

  const toneStyle = {
    primary: { bg: colors.secondary, fg: colors.primary },
    success: { bg: colors.successSubtle, fg: colors.success },
    warning: { bg: colors.warningSubtle, fg: colors.warning },
    destructive: { bg: colors.destructiveSubtle, fg: colors.destructiveForeground },
    muted: { bg: colors.surfaceSubtle, fg: colors.mutedForeground },
  }[destructive ? 'destructive' : iconTone];

  const resolvedChevron = showChevron ?? Boolean(onPress && !trailing);

  const rowContent = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: DESIGN_TOKENS.spacing.md,
        paddingHorizontal: DESIGN_TOKENS.spacing.lg,
        paddingVertical: 12,
        minHeight: 54,
        borderBottomWidth: isLast ? 0 : StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
        opacity: disabled ? 0.55 : 1,
      }}
    >
      {icon ? (
        <View
          style={{
            width: 34,
            height: 34,
            borderRadius: 10,
            backgroundColor: toneStyle.bg,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Ionicons accessible={false} name={icon} size={18} color={toneStyle.fg} />
        </View>
      ) : null}

      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          style={{
            fontSize: scaleFont(14),
            lineHeight: scaleLineHeight(20),
            fontWeight: '600',
            color: destructive ? colors.destructiveForeground : colors.foreground,
          }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontSize: scaleFont(12),
              lineHeight: scaleLineHeight(17),
              color: colors.mutedForeground,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {badge ? <Badge label={badge.label} tone={badge.tone} /> : null}
      {value ? (
        <Text
          style={{
            fontSize: scaleFont(12),
            color: colors.mutedForeground,
            fontVariant: ['tabular-nums'],
          }}
        >
          {value}
        </Text>
      ) : null}
      {trailing}
      {resolvedChevron ? (
        <Ionicons
          accessible={false}
          name="chevron-forward"
          size={16}
          color={colors.mutedForeground}
        />
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}. ${subtitle}` : title)}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => (pressed ? { opacity: 0.75 } : undefined)}
      >
        {rowContent}
      </Pressable>
    );
  }

  return <View testID={testID}>{rowContent}</View>;
}
