import {
  type ResolvedTheme,
  resolveThemeColors,
  type SemanticColorPalette,
  type ThemeMode,
} from '@bookself/shared';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

const MOBILE_THEME_STORAGE_KEY = 'bookself.mobile.theme.v1';

interface MobileThemeContextValue {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  colors: SemanticColorPalette;
  setMode: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const MobileThemeContext = createContext<MobileThemeContextValue | null>(null);

function readStoredMode(): ThemeMode {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    const raw = storage?.getItem(MOBILE_THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage access issues on native or restricted runtimes.
  }
  return 'system';
}

function writeStoredMode(mode: ThemeMode) {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    storage?.setItem(MOBILE_THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors on native or restricted runtimes.
  }
}

export function MobileThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const systemScheme = useRNColorScheme();
  const { setColorScheme } = useNativeWindColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(() => readStoredMode());

  const resolvedTheme: ResolvedTheme =
    mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  useEffect(() => {
    setColorScheme(mode);
  }, [mode, setColorScheme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    writeStoredMode(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setMode(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setMode]);

  const colors = useMemo(() => resolveThemeColors(resolvedTheme), [resolvedTheme]);

  const value = useMemo<MobileThemeContextValue>(
    () => ({
      mode,
      resolvedTheme,
      colors,
      setMode,
      toggleTheme,
    }),
    [colors, mode, resolvedTheme, setMode, toggleTheme],
  );

  return <MobileThemeContext.Provider value={value}>{children}</MobileThemeContext.Provider>;
}

export function useMobileTheme(): MobileThemeContextValue {
  const ctx = useContext(MobileThemeContext);
  if (!ctx) {
    throw new Error('useMobileTheme must be used inside MobileThemeProvider');
  }
  return ctx;
}
