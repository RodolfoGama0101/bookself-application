import type { MediaStatus } from './media.ts';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ResolvedTheme = 'light' | 'dark';

export interface SemanticColorPalette {
  background: string;
  foreground: string;
  card: string;
  cardForeground: string;
  surfaceSubtle: string;
  muted: string;
  mutedForeground: string;
  primary: string;
  primaryHover: string;
  primaryForeground: string;
  secondary: string;
  secondaryForeground: string;
  accent: string;
  accentForeground: string;
  border: string;
  input: string;
  ring: string;
  success: string;
  successSubtle: string;
  successForeground: string;
  warning: string;
  warningSubtle: string;
  warningForeground: string;
  destructive: string;
  destructiveSubtle: string;
  destructiveForeground: string;
  info: string;
  infoSubtle: string;
  infoForeground: string;
  tabBar: string;
  overlay: string;
}

export const DESIGN_TOKENS = {
  brand: {
    50: '#EFF6FF',
    100: '#DBEAFE',
    200: '#BFDBFE',
    300: '#93C5FD',
    400: '#60A5FA',
    500: '#3B82F6',
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
    900: '#1E3A8A',
    950: '#172554',
  },
  colors: {
    light: {
      background: '#F8FAFC',
      foreground: '#0F172A',
      card: '#FFFFFF',
      cardForeground: '#0F172A',
      surfaceSubtle: '#F1F5F9',
      muted: '#F1F5F9',
      mutedForeground: '#64748B',
      primary: '#2563EB',
      primaryHover: '#1D4ED8',
      primaryForeground: '#FFFFFF',
      secondary: '#EFF6FF',
      secondaryForeground: '#1E40AF',
      accent: '#E0F2FE',
      accentForeground: '#0369A1',
      border: '#E2E8F0',
      input: '#CBD5E1',
      ring: '#2563EB',
      success: '#0D9488',
      successSubtle: '#CCFBF1',
      successForeground: '#115E59',
      warning: '#D97706',
      warningSubtle: '#FEF3C7',
      warningForeground: '#92400E',
      destructive: '#DC2626',
      destructiveSubtle: '#FEE2E2',
      destructiveForeground: '#991B1B',
      info: '#0284C7',
      infoSubtle: '#E0F2FE',
      infoForeground: '#075985',
      tabBar: '#FFFFFF',
      overlay: 'rgba(15, 23, 42, 0.5)',
    },
    dark: {
      background: '#0B1120',
      foreground: '#F1F5F9',
      card: '#111827',
      cardForeground: '#F1F5F9',
      surfaceSubtle: '#162032',
      muted: '#1E293B',
      mutedForeground: '#94A3B8',
      primary: '#3B82F6',
      primaryHover: '#60A5FA',
      primaryForeground: '#FFFFFF',
      secondary: '#172554',
      secondaryForeground: '#93C5FD',
      accent: '#0C4A6E',
      accentForeground: '#7DD3FC',
      border: '#1E293B',
      input: '#334155',
      ring: '#60A5FA',
      success: '#2DD4BF',
      successSubtle: '#134E4A',
      successForeground: '#5EEAD4',
      warning: '#FBBF24',
      warningSubtle: '#451A03',
      warningForeground: '#FCD34D',
      destructive: '#F87171',
      destructiveSubtle: '#450A0A',
      destructiveForeground: '#FCA5A5',
      info: '#38BDF8',
      infoSubtle: '#0C4A6E',
      infoForeground: '#7DD3FC',
      tabBar: '#0F172A',
      overlay: 'rgba(2, 6, 23, 0.72)',
    },
  } satisfies Record<ResolvedTheme, SemanticColorPalette>,
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    full: 9999,
  },
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 20,
    '2xl': 24,
    '3xl': 32,
  },
  typography: {
    fontFamilySans:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
} as const;

export function resolveThemeColors(theme: ResolvedTheme): SemanticColorPalette {
  return DESIGN_TOKENS.colors[theme];
}

export type StatusTone = 'primary' | 'muted' | 'success' | 'warning' | 'destructive';

const STATUS_TONE_MAP: Record<MediaStatus, StatusTone> = {
  in_progress: 'primary',
  planned: 'muted',
  completed: 'success',
  paused: 'warning',
  dropped: 'destructive',
};

export function getStatusTone(status: MediaStatus): StatusTone {
  return STATUS_TONE_MAP[status];
}
