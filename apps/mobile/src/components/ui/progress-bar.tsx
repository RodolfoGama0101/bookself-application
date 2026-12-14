import { View } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export type ProgressTone = 'primary' | 'success' | 'info' | 'warning' | 'feature';

export interface ProgressBarProps {
  value: number;
  label: string;
  valueText?: string;
  tone?: ProgressTone;
  height?: number;
}

export function ProgressBar({
  value,
  label,
  valueText,
  tone = 'primary',
  height = 7,
}: ProgressBarProps) {
  const { colors } = useMobileTheme();
  const clamped = Math.max(0, Math.min(100, value));
  const rounded = Math.round(clamped);

  const fillColor = {
    primary: colors.primary,
    success: colors.success,
    info: colors.info,
    warning: colors.warning,
    feature: colors.featureAccent,
  }[tone];

  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{
        min: 0,
        max: 100,
        now: rounded,
        text: valueText ?? `${rounded}%`,
      }}
      style={{
        height,
        width: '100%',
        overflow: 'hidden',
        borderRadius: 9999,
        backgroundColor: tone === 'feature' ? 'rgba(166, 198, 255, 0.25)' : colors.muted,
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
