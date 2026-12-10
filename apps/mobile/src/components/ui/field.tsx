import { DESIGN_TOKENS } from '@bookself/shared';
import { Text, type TextProps, View, type ViewProps } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function Field({ style, ...props }: ViewProps) {
  return <View style={[{ gap: DESIGN_TOKENS.spacing.sm, minWidth: 0 }, style]} {...props} />;
}

export function FieldLabel({ style, ...props }: TextProps) {
  const { colors } = useMobileTheme();
  return (
    <Text
      style={[{ fontSize: 12, fontWeight: '600', color: colors.foreground }, style]}
      {...props}
    />
  );
}
