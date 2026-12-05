import { DESIGN_TOKENS } from '@bookself/shared';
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
          borderRadius: DESIGN_TOKENS.radius.xl,
          padding: DESIGN_TOKENS.spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
