import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, Text } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface FilterChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
}

export function FilterChip({ label, active, onPress, icon }: FilterChipProps) {
  const { colors } = useMobileTheme();

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={6}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        borderRadius: 9999,
        paddingHorizontal: 14,
        paddingVertical: 8,
        minHeight: 44,
        backgroundColor: active ? colors.secondary : colors.card,
        borderWidth: 1,
        borderColor: active ? colors.primary : colors.border,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      {icon ? (
        <Ionicons
          name={icon}
          size={13}
          color={active ? colors.secondaryForeground : colors.mutedForeground}
        />
      ) : null}
      <Text
        style={{
          fontSize: 12,
          fontWeight: '600',
          color: active ? colors.secondaryForeground : colors.foreground,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
