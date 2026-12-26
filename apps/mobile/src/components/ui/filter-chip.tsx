import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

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
    <Button
      label={label}
      icon={icon}
      variant={active ? 'secondary' : 'outline'}
      disabled={disabled}
      onPress={onPress}
      accessibilityState={{ selected: active, disabled }}
      style={{
        borderRadius: 9999,
        paddingHorizontal: 14,
        borderWidth: 1,
        borderColor: active ? colors.primary : colors.border,
        flexShrink: 0,
        maxWidth: '100%',
        opacity: disabled ? 0.55 : 1,
      }}
    />
  );
}
