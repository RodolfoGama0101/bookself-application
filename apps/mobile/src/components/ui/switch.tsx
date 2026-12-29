import { DESIGN_TOKENS } from '@bookself/shared';
import * as SwitchPrimitive from '@rn-primitives/switch';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { FieldLabel } from './field';

export function SwitchField({
  label,
  checked,
  onCheckedChange,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  const { colors } = useMobileTheme();
  const trackStyle = [
    styles.track,
    {
      alignItems: checked ? ('flex-end' as const) : ('flex-start' as const),
      backgroundColor: checked ? colors.primary : colors.muted,
      borderColor: checked ? colors.primary : colors.input,
    },
  ];
  const thumbStyle = [
    styles.thumb,
    {
      backgroundColor: checked ? colors.primaryForeground : colors.card,
      borderColor: checked ? colors.primaryForeground : colors.input,
    },
  ];

  if (Platform.OS === 'web') {
    return (
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel={label}
        accessibilityState={{ checked, disabled }}
        aria-checked={checked}
        disabled={disabled}
        onPress={() => onCheckedChange(!checked)}
        style={({ pressed }) => [styles.row, { opacity: disabled ? 0.5 : pressed ? 0.8 : 1 }]}
      >
        <FieldLabel style={styles.label}>{label}</FieldLabel>
        <View style={trackStyle}>
          <View style={thumbStyle} />
        </View>
      </Pressable>
    );
  }

  return (
    <SwitchPrimitive.Root
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityRole="switch"
      style={{ ...styles.row, opacity: disabled ? 0.5 : undefined }}
    >
      <FieldLabel style={styles.label}>{label}</FieldLabel>
      <View style={trackStyle}>
        <SwitchPrimitive.Thumb style={thumbStyle} />
      </View>
    </SwitchPrimitive.Root>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: DESIGN_TOKENS.spacing.md,
    minHeight: DESIGN_TOKENS.layout.minTouchTarget,
    paddingVertical: 4,
  },
  label: { flex: 1, lineHeight: 18 },
  track: {
    width: 44,
    height: 26,
    justifyContent: 'center',
    padding: 2,
    borderWidth: 1,
    borderRadius: 99,
  },
  thumb: { width: 20, height: 20, borderWidth: 1, borderRadius: 99 },
});
