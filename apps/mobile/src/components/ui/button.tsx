import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, type StyleProp, Text, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
export type ButtonSize = 'sm' | 'md';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'sm',
  icon,
  disabled = false,
  fullWidth = false,
  style,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ButtonProps) {
  const { colors } = useMobileTheme();

  const palette = {
    primary: { bg: colors.primary, text: colors.primaryForeground, border: 'transparent' },
    secondary: { bg: colors.secondary, text: colors.secondaryForeground, border: 'transparent' },
    outline: { bg: colors.card, text: colors.foreground, border: colors.border },
    ghost: { bg: colors.muted, text: colors.mutedForeground, border: 'transparent' },
    destructive: {
      bg: colors.destructiveSubtle,
      text: colors.destructiveForeground,
      border: 'transparent',
    },
  }[variant];

  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' ? 1 : 0,
          borderRadius: DESIGN_TOKENS.radius.md,
          paddingHorizontal: size === 'sm' ? 12 : 16,
          paddingVertical: size === 'sm' ? 8 : 11,
          minHeight: 44,
          opacity: disabled ? 0.5 : pressed ? 0.82 : 1,
          width: fullWidth ? '100%' : undefined,
        },
        style,
      ]}
    >
      {icon ? <Ionicons name={icon} size={size === 'sm' ? 14 : 16} color={palette.text} /> : null}
      <Text
        style={{
          color: palette.text,
          fontSize: size === 'sm' ? 12 : 14,
          fontWeight: '600',
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
