import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  Text,
  type ViewStyle,
} from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'link';
export type ButtonSize = 'sm' | 'md' | 'icon' | 'bare';

export type ButtonProps = Omit<PressableProps, 'children' | 'accessibilityLabel' | 'style'> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ComponentProps<typeof Ionicons>['name'];
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
} & (
    | { label: string; accessibilityLabel?: string; children?: never }
    | { accessibilityLabel: string; label?: never; children?: ReactNode }
  );

export function Button({
  label,
  children,
  variant = 'primary',
  size = 'sm',
  icon,
  disabled = false,
  fullWidth = false,
  style,
  hitSlop,
  accessibilityRole = 'button',
  accessibilityLabel,
  accessibilityState,
  ...props
}: ButtonProps) {
  const { colors } = useMobileTheme();

  const palette = {
    primary: { bg: colors.primary, text: colors.primaryForeground, border: 'transparent' },
    secondary: { bg: colors.secondary, text: colors.secondaryForeground, border: 'transparent' },
    outline: { bg: colors.card, text: colors.foreground, border: colors.border },
    ghost: { bg: 'transparent', text: colors.mutedForeground, border: 'transparent' },
    link: { bg: 'transparent', text: colors.primary, border: 'transparent' },
    destructive: {
      bg: colors.destructiveSubtle,
      text: colors.destructiveForeground,
      border: 'transparent',
    },
  }[variant];

  const resolvedHitSlop = hitSlop ?? (size === 'sm' ? 5 : size === 'icon' ? 4 : undefined);
  const minHeight =
    size === 'md'
      ? DESIGN_TOKENS.layout.minTouchTarget
      : size === 'sm'
        ? 38
        : size === 'icon'
          ? 40
          : 0;
  const borderRadius = size === 'md' ? 12 : size === 'icon' ? 12 : 10;

  return (
    <Pressable
      {...props}
      hitSlop={resolvedHitSlop}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{
        ...accessibilityState,
        disabled: disabled || accessibilityState?.disabled,
      }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          flexShrink: 1,
          minWidth: size === 'icon' ? 40 : 0,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' ? StyleSheet.hairlineWidth : 0,
          borderRadius,
          paddingHorizontal: size === 'sm' ? 14 : size === 'md' ? 18 : 0,
          paddingVertical: size === 'md' ? 11 : size === 'sm' ? 8 : 0,
          minHeight,
          opacity: disabled ? 0.42 : pressed ? 0.78 : 1,
          width: size === 'icon' ? 40 : fullWidth ? '100%' : undefined,
        },
        style,
      ]}
    >
      {icon ? (
        <Ionicons
          accessible={false}
          name={icon}
          size={size === 'icon' ? 19 : size === 'sm' ? 15 : 17}
          color={palette.text}
        />
      ) : null}
      {label ? (
        <Text
          numberOfLines={1}
          style={{
            color: palette.text,
            fontSize: size === 'md' ? 15 : 13,
            fontWeight: '600',
            flexShrink: 1,
            textAlign: 'center',
          }}
        >
          {label}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}
