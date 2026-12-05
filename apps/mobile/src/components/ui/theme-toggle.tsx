import { Ionicons } from '@expo/vector-icons';
import { Pressable } from 'react-native';
import { useMobileTheme } from '../../lib/theme-provider';

export function ThemeToggle() {
  const { resolvedTheme, colors, toggleTheme } = useMobileTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <Pressable
      onPress={toggleTheme}
      accessibilityRole="button"
      accessibilityLabel={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
      hitSlop={4}
      style={({ pressed }) => ({
        height: 36,
        width: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: colors.border,
        marginRight: 16,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Ionicons
        name={isDark ? 'sunny-outline' : 'moon-outline'}
        size={18}
        color={isDark ? colors.warning : colors.primary}
      />
    </Pressable>
  );
}
