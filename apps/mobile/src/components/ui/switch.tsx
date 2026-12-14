import { DESIGN_TOKENS } from '@bookself/shared';
import * as SwitchPrimitive from '@rn-primitives/switch';
import { StyleSheet, View } from 'react-native';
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
      <View
        style={[
          styles.track,
          {
            alignItems: checked ? 'flex-end' : 'flex-start',
            backgroundColor: checked ? colors.primary : colors.muted,
            borderColor: checked ? colors.primary : colors.input,
          },
        ]}
      >
        <SwitchPrimitive.Thumb
          style={{
            ...styles.thumb,
            backgroundColor: checked ? colors.primaryForeground : colors.card,
            borderColor: checked ? colors.primaryForeground : colors.input,
          }}
        />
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
