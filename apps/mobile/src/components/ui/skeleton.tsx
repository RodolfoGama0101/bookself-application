import { type DimensionValue, type StyleProp, View, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface SkeletonBoxProps {
  width?: DimensionValue;
  height?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
}

export function SkeletonBox({
  width = '100%',
  height = 16,
  borderRadius = 10,
  style,
}: SkeletonBoxProps) {
  const { colors } = useMobileTheme();
  return (
    <View
      accessible={false}
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.muted,
          opacity: 0.7,
        },
        style,
      ]}
    />
  );
}
