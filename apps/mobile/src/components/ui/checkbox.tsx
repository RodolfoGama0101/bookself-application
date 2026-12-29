import { DESIGN_TOKENS } from '@bookself/shared';
import * as CheckboxPrimitive from '@rn-primitives/checkbox';
import type { ComponentProps } from 'react';
import { type StyleProp, StyleSheet, Text, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function Checkbox({
  checked,
  highlighted = false,
  tone = 'primary',
  label,
  style,
  disabled,
  ...props
}: Omit<ComponentProps<typeof CheckboxPrimitive.Root>, 'style'> & {
  highlighted?: boolean;
  tone?: 'primary' | 'success';
  label: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useMobileTheme();
  const checkedBackground = tone === 'success' ? colors.successSubtle : colors.primary;
  const checkedBorder = tone === 'success' ? colors.success : colors.primary;
  const checkedForeground =
    tone === 'success' ? colors.successForeground : colors.primaryForeground;

  return (
    <CheckboxPrimitive.Root
      checked={checked}
      disabled={disabled}
      {...props}
      style={StyleSheet.flatten([
        {
          minWidth: DESIGN_TOKENS.layout.minTouchTarget,
          minHeight: DESIGN_TOKENS.layout.minTouchTarget,
          justifyContent: 'center',
          alignItems: 'center',
          borderRadius: DESIGN_TOKENS.radius.md,
          borderWidth: highlighted ? 2 : 1,
          borderColor: highlighted ? colors.ring : checked ? checkedBorder : colors.border,
          backgroundColor: checked ? checkedBackground : colors.surfaceSubtle,
          opacity: disabled ? 0.5 : undefined,
        },
        style,
      ])}
    >
      <Text
        style={{
          color: checked ? checkedForeground : colors.foreground,
          fontWeight: '600',
          fontSize: 14,
          fontVariant: ['tabular-nums'],
        }}
      >
        {label}
      </Text>
    </CheckboxPrimitive.Root>
  );
}
