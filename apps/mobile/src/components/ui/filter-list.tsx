import { DESIGN_TOKENS } from '@bookself/shared';
import { ScrollView, type ScrollViewProps } from 'react-native';

export function FilterList({ contentContainerStyle, ...props }: ScrollViewProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={[
        { gap: DESIGN_TOKENS.spacing.sm, paddingEnd: DESIGN_TOKENS.spacing.sm },
        contentContainerStyle,
      ]}
      {...props}
    />
  );
}
