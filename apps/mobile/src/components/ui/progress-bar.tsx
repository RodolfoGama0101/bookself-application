import { View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type ProgressTone = 'primary' | 'success' | 'info' | 'warning';

export interface ProgressBarProps {
  value: number;
  tone?: ProgressTone;
  height?: number;
}

export function ProgressBar({ value, tone = 'primary', height = 7 }: ProgressBarProps) {
  const { colors } = useMobileTheme();
  const clamped = Math.max(0, Math.min(100, value));

  const fillColor = {
    primary: colors.primary,
    success: colors.success,
    info: colors.info,
    warning: colors.warning,
  }[tone];

  return (
    <View
      style={{
        height,
        width: '100%',
        overflow: 'hidden',
        borderRadius: 9999,
        backgroundColor: colors.muted,
      }}
    >
      <View
        style={{
          height: '100%',
          width: `${clamped}%`,
          borderRadius: 9999,
          backgroundColor: fillColor,
        }}
      />
    </View>
  );
}
