import { DESIGN_TOKENS } from '@bookself/shared';
import type { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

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
  const { colors } = useMobileTheme();
  return (
    <View
      accessibilityRole={role === 'radio' ? 'radiogroup' : 'tablist'}
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: DESIGN_TOKENS.spacing.xs,
        padding: DESIGN_TOKENS.spacing.xs,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.muted,
        borderRadius: DESIGN_TOKENS.radius.md,
      }}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <Button
            key={option.value}
            testID={option.testID}
            label={option.label}
            icon={option.icon}
            variant={selected ? 'primary' : 'ghost'}
            accessibilityRole={role}
            accessibilityState={role === 'radio' ? { checked: selected } : { selected }}
            style={{ flexGrow: 1, flexBasis: 72, paddingHorizontal: DESIGN_TOKENS.spacing.sm }}
            onPress={() => onValueChange(option.value)}
          />
        );
      })}
    </View>
  );
}
