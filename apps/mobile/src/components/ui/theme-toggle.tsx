import { Ionicons } from '@expo/vector-icons';
import { useMobileTheme } from '../../lib/theme-provider';
import { Button } from './button';

export function ThemeToggle() {
  const { resolvedTheme, colors, toggleTheme } = useMobileTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <Button
      onPress={toggleTheme}
      accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      variant="outline"
      size="icon"
      style={{
        backgroundColor: colors.surfaceSubtle,
        marginRight: 16,
      }}
    >
      <Ionicons
        name={isDark ? 'sunny-outline' : 'moon-outline'}
        size={18}
        color={isDark ? colors.warning : colors.primary}
      />
    </Button>
  );
}
