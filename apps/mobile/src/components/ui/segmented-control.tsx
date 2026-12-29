import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onValueChange,
  role = 'radio',
}: {
  label: string;
  value: T;
  options: readonly {
    value: T;
    label: string;
    icon?: ComponentProps<typeof Ionicons>['name'];
    testID?: string;
  }[];
  onValueChange: (value: T) => void;
  role?: 'radio' | 'tab';
}) {
  const { colors, resolvedTheme } = useMobileTheme();

  return (
    <View
      accessibilityRole={role === 'radio' ? 'radiogroup' : 'tablist'}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        padding: 4,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: resolvedTheme === 'dark' ? colors.background : colors.surfaceSubtle,
        borderRadius: 12,
        gap: 4,
      }}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            testID={option.testID}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole={role}
            accessibilityLabel={option.label}
            accessibilityState={role === 'radio' ? { checked: selected } : { selected }}
            onPress={() => onValueChange(option.value)}
            style={({ pressed }) => ({
              flex: 1,
              minWidth: 0,
              minHeight: 38,
              borderRadius: 9,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              paddingHorizontal: 8,
              backgroundColor: selected
                ? resolvedTheme === 'dark'
                  ? colors.muted
                  : colors.card
                : 'transparent',
              borderWidth: selected ? 1 : 0,
              borderColor: selected ? colors.border : 'transparent',
              opacity: pressed ? 0.78 : 1,
              ...(selected
                ? {
                    shadowColor: '#000',
                    shadowOpacity: 0.06,
                    shadowRadius: 3,
                    shadowOffset: { width: 0, height: 1 },
                    elevation: 1,
                  }
                : null),
            })}
          >
            {option.icon ? (
              <Ionicons
                accessible={false}
                name={option.icon}
                size={15}
                color={selected ? colors.foreground : colors.mutedForeground}
              />
            ) : null}
            <Text
              numberOfLines={1}
              style={{
                fontSize: 13,
                fontWeight: selected ? '600' : '500',
                color: selected ? colors.foreground : colors.mutedForeground,
                flexShrink: 1,
              }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
