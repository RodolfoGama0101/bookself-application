import { useMemo } from 'react';
import type { SemanticColorPalette } from '@bookself/shared';
import { useMobileTheme } from './theme-provider';

export function useThemedStyles<T>(factory: (colors: SemanticColorPalette) => T): T {
  const { colors } = useMobileTheme();
  return useMemo(() => factory(colors), [colors, factory]);
}
