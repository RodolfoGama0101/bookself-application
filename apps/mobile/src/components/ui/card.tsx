import { DESIGN_TOKENS } from '@bookself/shared';
import type { ReactNode } from 'react';
import { type StyleProp, View, type ViewStyle } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export interface CardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  subtle?: boolean;
}

export function Card({ children, style, subtle = false }: CardProps) {
  const { colors } = useMobileTheme();
  return (
    <View
      style={[
        {
          backgroundColor: subtle ? colors.surfaceSubtle : colors.card,
          borderColor: colors.border,
          borderWidth: 1,
          borderRadius: DESIGN_TOKENS.radius.lg,
          padding: DESIGN_TOKENS.spacing.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
