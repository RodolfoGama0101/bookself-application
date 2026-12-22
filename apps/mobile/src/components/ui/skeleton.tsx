import { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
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
  const opacity = useRef(new Animated.Value(0.65)).current;

  useEffect(() => {
    let active = true;
    let loop: Animated.CompositeAnimation | null = null;

    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduceMotion) => {
        if (!active || reduceMotion) {
          opacity.setValue(0.65);
          return;
        }
        opacity.setValue(0.42);
        loop = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, {
              toValue: 0.88,
              duration: 850,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 0.42,
              duration: 850,
              useNativeDriver: true,
            }),
          ]),
        );
        loop.start();
      })
      .catch(() => {
        // Keep static opacity when reduce-motion query is unavailable.
      });

    return () => {
      active = false;
      loop?.stop();
    };
  }, [opacity]);

  return (
    <Animated.View
      accessible={false}
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: colors.muted,
          opacity,
        },
        style,
      ]}
    />
  );
}
