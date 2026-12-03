import type { ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface CardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  subtle?: boolean;
  className?: string;
}

export function Card({ children, style, subtle = false, className }: CardProps) {
  const { colors } = useMobileTheme();
  return (
    <View
      className={className}
      style={[
        {
          backgroundColor: subtle ? colors.surfaceSubtle : colors.card,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: 16,
          padding: 16,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
