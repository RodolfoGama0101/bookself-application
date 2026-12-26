import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface FilterChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
}

export function FilterChip({ label, active, onPress, icon, disabled = false }: FilterChipProps) {
  const { colors } = useMobileTheme();

  return (
    <Pressable
      hitSlop={{ top: 7, bottom: 7 }}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => ({
        minHeight: 34,
        borderRadius: 9999,
        paddingHorizontal: 13,
        paddingVertical: 6,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        backgroundColor: active ? colors.primary : colors.surfaceSubtle,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: active ? colors.primary : colors.border,
        flexShrink: 0,
        maxWidth: '100%',
        opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
      })}
    >
      {icon ? (
        <Ionicons
          accessible={false}
          name={icon}
          size={14}
          color={active ? colors.primaryForeground : colors.mutedForeground}
        />
      ) : null}
      <Text
        numberOfLines={1}
        style={{
          fontSize: 13,
          fontWeight: active ? '600' : '500',
          color: active ? colors.primaryForeground : colors.foreground,
          fontVariant: ['tabular-nums'],
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
