import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

export interface FilterChipProps {
  label: string;
  active: boolean;
  onPress: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
}

export function FilterChip({ label, active, onPress, icon }: FilterChipProps) {
  const { colors } = useMobileTheme();

  return (
    <Button
      label={label}
      icon={icon}
      variant={active ? 'secondary' : 'outline'}
      onPress={onPress}
      accessibilityState={{ selected: active }}
      style={{
        borderRadius: 9999,
        paddingHorizontal: 14,
        borderWidth: 1,
        borderColor: active ? colors.primary : colors.border,
        flexShrink: 0,
        maxWidth: '100%',
      }}
    />
  );
}
