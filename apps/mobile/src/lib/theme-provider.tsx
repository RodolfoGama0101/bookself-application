import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  type ColorThemeId,
  DEFAULT_COLOR_THEME,
  isColorThemeId,
  type ResolvedTheme,
  resolveThemeColors,
  type SemanticColorPalette,
  type ThemeMode,
} from '@bookself/shared';
import { useColorScheme as useNativeWindColorScheme } from 'nativewind';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useColorScheme as useRNColorScheme } from 'react-native';

export const MOBILE_THEME_STORAGE_KEY = 'bookself.mobile.theme.v1';
export const MOBILE_PALETTE_STORAGE_KEY = 'bookself.mobile.palette.v1';
export const MOBILE_COMFORTABLE_READING_STORAGE_KEY = 'bookself.mobile.comfortable-reading.v1';
export const MOBILE_SHOW_HOME_STREAK_STORAGE_KEY = 'bookself.mobile.show-home-streak.v1';

interface MobileThemeContextValue {
  mode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  colorTheme: ColorThemeId;
  setColorTheme: (palette: ColorThemeId) => void;
  colors: SemanticColorPalette;
  setMode: (next: ThemeMode) => void;
  toggleTheme: () => void;
  comfortableReading: boolean;
  setComfortableReading: (enabled: boolean) => void;
  showHomeStreak: boolean;
  setShowHomeStreak: (visible: boolean) => void;
  textScale: number;
  scaleFont: (size: number) => number;
  scaleLineHeight: (lineHeight: number) => number;
}

const MobileThemeContext = createContext<MobileThemeContextValue | null>(null);

async function readStorageValue(key: string): Promise<string | null> {
  try {
    const value = await AsyncStorage.getItem(key);
    if (value !== null) return value;
  } catch {
    // Fallback to web localStorage when AsyncStorage is unavailable.
  }
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export async function hasStoredThemePreference(): Promise<boolean> {
  const raw = await readStorageValue(MOBILE_THEME_STORAGE_KEY);
  return raw === 'light' || raw === 'dark' || raw === 'system';
}

async function writeStorageValue(key: string, value: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key, value);
  } catch {
    // Fallback below
  }
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    storage?.setItem(key, value);
  } catch {
    // Ignore storage write errors on restricted runtimes.
  }
}

function readSyncLocalStorage(key: string): string | null {
  try {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function readInitialMode(): ThemeMode {
  const raw = readSyncLocalStorage(MOBILE_THEME_STORAGE_KEY);
  if (raw === 'light' || raw === 'dark' || raw === 'system') {
    return raw;
  }
  return 'system';
}

function readInitialPalette(): ColorThemeId {
  const raw = readSyncLocalStorage(MOBILE_PALETTE_STORAGE_KEY);
  if (isColorThemeId(raw)) {
    return raw;
  }
  return DEFAULT_COLOR_THEME;
}

function readInitialBool(key: string, fallback: boolean): boolean {
  const raw = readSyncLocalStorage(key);
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return fallback;
}

export function MobileThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const systemScheme = useRNColorScheme();
  const { setColorScheme } = useNativeWindColorScheme();
  const [mode, setModeState] = useState<ThemeMode>(() => readInitialMode());
  const [colorTheme, setColorThemeState] = useState<ColorThemeId>(() => readInitialPalette());
  const [comfortableReading, setComfortableReadingState] = useState<boolean>(() =>
    readInitialBool(MOBILE_COMFORTABLE_READING_STORAGE_KEY, false),
  );
  const [showHomeStreak, setShowHomeStreakState] = useState<boolean>(() =>
    readInitialBool(MOBILE_SHOW_HOME_STREAK_STORAGE_KEY, true),
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const [storedMode, storedPalette, storedComfort, storedStreak] = await Promise.all([
        readStorageValue(MOBILE_THEME_STORAGE_KEY),
        readStorageValue(MOBILE_PALETTE_STORAGE_KEY),
        readStorageValue(MOBILE_COMFORTABLE_READING_STORAGE_KEY),
        readStorageValue(MOBILE_SHOW_HOME_STREAK_STORAGE_KEY),
      ]);
      if (!active) return;
      if (storedMode === 'light' || storedMode === 'dark' || storedMode === 'system') {
        setModeState(storedMode);
      }
      if (isColorThemeId(storedPalette)) {
        setColorThemeState(storedPalette);
      }
      if (storedComfort === 'true' || storedComfort === 'false') {
        setComfortableReadingState(storedComfort === 'true');
      }
      if (storedStreak === 'true' || storedStreak === 'false') {
        setShowHomeStreakState(storedStreak === 'true');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const resolvedTheme: ResolvedTheme =
    mode === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : mode;

  useEffect(() => {
    setColorScheme(mode);
  }, [mode, setColorScheme]);

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void writeStorageValue(MOBILE_THEME_STORAGE_KEY, next);
  }, []);

  const setColorTheme = useCallback((next: ColorThemeId) => {
    setColorThemeState(next);
    void writeStorageValue(MOBILE_PALETTE_STORAGE_KEY, next);
  }, []);

  const setComfortableReading = useCallback((enabled: boolean) => {
    setComfortableReadingState(enabled);
    void writeStorageValue(MOBILE_COMFORTABLE_READING_STORAGE_KEY, String(enabled));
  }, []);

  const setShowHomeStreak = useCallback((visible: boolean) => {
    setShowHomeStreakState(visible);
    void writeStorageValue(MOBILE_SHOW_HOME_STREAK_STORAGE_KEY, String(visible));
  }, []);

  const toggleTheme = useCallback(() => {
    setMode(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setMode]);

  const textScale = comfortableReading ? 1.15 : 1;

  const scaleFont = useCallback(
    (size: number) => Math.round(size * (comfortableReading ? 1.15 : 1)),
    [comfortableReading],
  );

  const scaleLineHeight = useCallback(
    (lineHeight: number) => Math.round(lineHeight * (comfortableReading ? 1.24 : 1)),
    [comfortableReading],
  );

  const colors = useMemo(
    () => resolveThemeColors(resolvedTheme, colorTheme),
    [colorTheme, resolvedTheme],
  );

  const value = useMemo<MobileThemeContextValue>(
    () => ({
      mode,
      resolvedTheme,
      colorTheme,
      setColorTheme,
      colors,
      setMode,
      toggleTheme,
      comfortableReading,
      setComfortableReading,
      showHomeStreak,
      setShowHomeStreak,
      textScale,
      scaleFont,
      scaleLineHeight,
    }),
    [
      colorTheme,
      colors,
      comfortableReading,
      mode,
      resolvedTheme,
      scaleFont,
      scaleLineHeight,
      setColorTheme,
      setComfortableReading,
      setMode,
      setShowHomeStreak,
      showHomeStreak,
      textScale,
      toggleTheme,
    ],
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
