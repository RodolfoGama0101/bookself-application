import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, type StyleProp, Text, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface FilterChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function FilterChip({
  label,
  active,
  onPress,
  icon,
  disabled = false,
  style,
}: FilterChipProps) {
  const { colors } = useMobileTheme();

  return (
    <Pressable
      hitSlop={{ top: 6, bottom: 6 }}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => [
        {
          minHeight: 36,
          borderRadius: 9999,
          paddingHorizontal: 14,
          paddingVertical: 7,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          backgroundColor: active ? colors.primary : colors.surfaceSubtle,
          borderWidth: 1,
          borderColor: active ? colors.primary : colors.border,
          flexShrink: 0,
          opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        },
        style,
      ]}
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
