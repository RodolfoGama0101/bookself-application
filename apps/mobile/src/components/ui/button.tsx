import { DESIGN_TOKENS } from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, type PressableProps, type StyleProp, Text, type ViewStyle } from 'react-native';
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

  return (
    <Pressable
      {...props}
      className="active:opacity-75"
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{
        ...accessibilityState,
        disabled: disabled || accessibilityState?.disabled,
      }}
      style={[
        {
          flexDirection: 'row',
          flexShrink: 1,
          minWidth: size === 'icon' ? DESIGN_TOKENS.layout.minTouchTarget : 0,
          alignItems: 'center',
          justifyContent: 'center',
          gap: DESIGN_TOKENS.spacing.sm,
          backgroundColor: palette.bg,
          borderColor: palette.border,
          borderWidth: variant === 'outline' ? 1 : 0,
          borderRadius: DESIGN_TOKENS.radius.md,
          paddingHorizontal: size === 'sm' ? 12 : size === 'md' ? 16 : 0,
          paddingVertical: size === 'md' ? 11 : size === 'sm' ? 8 : 0,
          minHeight: DESIGN_TOKENS.layout.minTouchTarget,
          opacity: disabled ? 0.5 : undefined,
          width:
            size === 'icon' ? DESIGN_TOKENS.layout.minTouchTarget : fullWidth ? '100%' : undefined,
        },
        style,
      ]}
    >
      {icon ? (
        <Ionicons
          accessible={false}
          name={icon}
          size={size === 'icon' ? 18 : size === 'sm' ? 14 : 16}
          color={palette.text}
        />
      ) : null}
      {label ? (
        <Text
          style={{
            color: palette.text,
            fontSize: size === 'md' ? 14 : 12,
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
