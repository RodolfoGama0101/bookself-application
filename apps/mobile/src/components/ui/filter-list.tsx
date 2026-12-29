import { DESIGN_TOKENS } from '@bookself/shared';
import { ScrollView, type ScrollViewProps } from 'react-native';

export function FilterList({
  bleed = false,
  style,
  contentContainerStyle,
  ...props
}: ScrollViewProps & { bleed?: boolean }) {
  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={bleed ? [{ marginHorizontal: -DESIGN_TOKENS.spacing.lg }, style] : style}
      contentContainerStyle={[
        bleed
          ? {
              alignItems: 'center',
              paddingHorizontal: DESIGN_TOKENS.spacing.lg,
              gap: DESIGN_TOKENS.spacing.sm,
              paddingVertical: 2,
            }
          : {
              alignItems: 'center',
              gap: DESIGN_TOKENS.spacing.sm,
              paddingEnd: DESIGN_TOKENS.spacing.md,
              paddingVertical: 2,
            },
        contentContainerStyle,
      ]}
      {...props}
    />
  );
}
