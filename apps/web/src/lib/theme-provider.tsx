'use client';

import type { ResolvedTheme, ThemeMode } from '@bookself/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  WEB_COMFORTABLE_READING_STORAGE_KEY,
  WEB_SHOW_HOME_STREAK_STORAGE_KEY,
  WEB_THEME_STORAGE_KEY,
} from '@/lib/theme-storage';

export {
  WEB_COMFORTABLE_READING_STORAGE_KEY,
  WEB_SHOW_HOME_STREAK_STORAGE_KEY,
  WEB_THEME_STORAGE_KEY,
};

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: ResolvedTheme;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  comfortableReading: boolean;
  setComfortableReading: (enabled: boolean) => void;
  showHomeStreak: boolean;
  setShowHomeStreak: (visible: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readSystemTheme(): ResolvedTheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(WEB_THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark' || raw === 'system') {
      return raw;
    }
  } catch {
    // Ignore storage read errors in restricted environments.
  }
  return 'system';
}

function readStoredBoolean(key: string, fallback: boolean): boolean {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage read errors in restricted environments.
  }
  return fallback;
}

function applyRootTheme(resolved: ResolvedTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (resolved === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

function applyRootComfortableReading(enabled: boolean) {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('comfortable-reading', enabled);
}

export function ThemeProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [theme, setThemeState] = useState<ThemeMode>('system');
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>('light');
  const [comfortableReading, setComfortableReadingState] = useState(false);
  const [showHomeStreak, setShowHomeStreakState] = useState(true);

  useEffect(() => {
    setThemeState(readStoredTheme());
    setSystemTheme(readSystemTheme());
    setComfortableReadingState(readStoredBoolean(WEB_COMFORTABLE_READING_STORAGE_KEY, false));
    setShowHomeStreakState(readStoredBoolean(WEB_SHOW_HOME_STREAK_STORAGE_KEY, true));

    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemTheme(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', handleChange);
    return () => media.removeEventListener('change', handleChange);
  }, []);

  const resolvedTheme: ResolvedTheme = theme === 'system' ? systemTheme : theme;

  useEffect(() => {
    applyRootTheme(resolvedTheme);
  }, [resolvedTheme]);

  useEffect(() => {
    applyRootComfortableReading(comfortableReading);
  }, [comfortableReading]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    try {
      window.localStorage.setItem(WEB_THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }, []);

  const setComfortableReading = useCallback((enabled: boolean) => {
    setComfortableReadingState(enabled);
    applyRootComfortableReading(enabled);
    try {
      window.localStorage.setItem(WEB_COMFORTABLE_READING_STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }, []);

  const setShowHomeStreak = useCallback((visible: boolean) => {
    setShowHomeStreakState(visible);
    try {
      window.localStorage.setItem(WEB_SHOW_HOME_STREAK_STORAGE_KEY, String(visible));
    } catch {
      // Ignore storage write errors in restricted environments.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      resolvedTheme,
      setTheme,
      toggleTheme,
      comfortableReading,
      setComfortableReading,
      showHomeStreak,
      setShowHomeStreak,
    }),
    [
      comfortableReading,
      resolvedTheme,
      setComfortableReading,
      setShowHomeStreak,
      setTheme,
      showHomeStreak,
      theme,
      toggleTheme,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
