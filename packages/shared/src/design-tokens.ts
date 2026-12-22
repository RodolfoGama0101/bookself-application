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
  feature: string;
  featureForeground: string;
  featureMuted: string;
  featureAccent: string;
  tabBar: string;
  overlay: string;
}

export type TypographyFamily = 'serif' | 'sans' | 'mono';

export type TypographyRole =
  | 'displayLg'
  | 'displayLgMobile'
  | 'headlineLg'
  | 'headlineMd'
  | 'headlineSm'
  | 'titleLg'
  | 'titleMd'
  | 'bodyLg'
  | 'bodyMd'
  | 'bodySm'
  | 'labelLg'
  | 'labelMd'
  | 'labelSm';

export interface TypographyScaleToken {
  family: TypographyFamily;
  fontSize: number;
  lineHeight: number;
  fontWeight: '400' | '500' | '600' | '700';
  letterSpacing?: number;
  tabularNums?: boolean;
}

export const DESIGN_TOKENS = {
  brand: {
    50: '#FAFAFA',
    100: '#F4F4F5',
    200: '#E4E4E7',
    300: '#D4D4D8',
    400: '#A1A1AA',
    500: '#71717A',
    600: '#52525B',
    700: '#3F3F46',
    800: '#27272A',
    900: '#18181B',
    950: '#09090B',
  },
  colors: {
    light: {
      background: '#FAFAFA',
      foreground: '#111827',
      card: '#FFFFFF',
      cardForeground: '#111827',
      surfaceSubtle: '#F4F4F5',
      muted: '#EFEFF1',
      mutedForeground: '#52525B',
      primary: '#18181B',
      primaryHover: '#27272A',
      primaryForeground: '#FFFFFF',
      secondary: '#F1F1F3',
      secondaryForeground: '#18181B',
      accent: '#ECFDF5',
      accentForeground: '#14532D',
      border: '#E4E4E7',
      input: '#71717A',
      ring: '#18181B',
      success: '#15803D',
      successSubtle: '#DCFCE7',
      successForeground: '#14532D',
      warning: '#B45309',
      warningSubtle: '#FEF3C7',
      warningForeground: '#92400E',
      destructive: '#DC2626',
      destructiveSubtle: '#FEE2E2',
      destructiveForeground: '#991B1B',
      info: '#0369A1',
      infoSubtle: '#E0F2FE',
      infoForeground: '#075985',
      tabBar: '#FFFFFF',
      overlay: 'rgba(9, 9, 11, 0.45)',
      feature: '#18181B',
      featureForeground: '#FAFAFA',
      featureMuted: '#D4D4D8',
      featureAccent: '#4ADE80',
    },
    dark: {
      background: '#09090B',
      foreground: '#FAFAFA',
      card: '#111113',
      cardForeground: '#FAFAFA',
      surfaceSubtle: '#18181B',
      muted: '#202024',
      mutedForeground: '#A1A1AA',
      primary: '#FAFAFA',
      primaryHover: '#E4E4E7',
      primaryForeground: '#09090B',
      secondary: '#1F1F23',
      secondaryForeground: '#F4F4F5',
      accent: '#052E16',
      accentForeground: '#86EFAC',
      border: '#27272A',
      input: '#71717A',
      ring: '#D4D4D8',
      success: '#4ADE80',
      successSubtle: '#052E16',
      successForeground: '#86EFAC',
      warning: '#F59E0B',
      warningSubtle: '#451A03',
      warningForeground: '#FCD34D',
      destructive: '#F87171',
      destructiveSubtle: '#450A0A',
      destructiveForeground: '#FCA5A5',
      info: '#38BDF8',
      infoSubtle: '#0C4A6E',
      infoForeground: '#7DD3FC',
      tabBar: '#111113',
      overlay: 'rgba(0, 0, 0, 0.72)',
      feature: '#18181B',
      featureForeground: '#FAFAFA',
      featureMuted: '#D4D4D8',
      featureAccent: '#4ADE80',
    },
  } satisfies Record<ResolvedTheme, SemanticColorPalette>,
  layout: {
    sidebarWidth: 224,
    minTouchTarget: 48,
    maxContentWidth: 960,
  },
  radius: {
    sm: 6,
    md: 8,
    lg: 12,
    xl: 16,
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
    fontFamilySerif:
      '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontFamilySans:
      '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontFamilyMono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    scale: {
      displayLg: {
        family: 'sans',
        fontSize: 32,
        lineHeight: 40,
        fontWeight: '600',
        letterSpacing: -0.02,
      },
      displayLgMobile: {
        family: 'sans',
        fontSize: 24,
        lineHeight: 32,
        fontWeight: '600',
        letterSpacing: -0.015,
      },
      headlineLg: {
        family: 'sans',
        fontSize: 26,
        lineHeight: 34,
        fontWeight: '600',
        letterSpacing: -0.015,
      },
      headlineMd: {
        family: 'sans',
        fontSize: 20,
        lineHeight: 28,
        fontWeight: '600',
        letterSpacing: -0.01,
      },
      headlineSm: {
        family: 'sans',
        fontSize: 18,
        lineHeight: 26,
        fontWeight: '600',
      },
      titleLg: {
        family: 'sans',
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '600',
      },
      titleMd: {
        family: 'sans',
        fontSize: 15,
        lineHeight: 22,
        fontWeight: '600',
      },
      bodyLg: {
        family: 'sans',
        fontSize: 16,
        lineHeight: 24,
        fontWeight: '400',
      },
      bodyMd: {
        family: 'sans',
        fontSize: 14,
        lineHeight: 22,
        fontWeight: '400',
      },
      bodySm: {
        family: 'sans',
        fontSize: 12,
        lineHeight: 18,
        fontWeight: '400',
      },
      labelLg: {
        family: 'sans',
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        tabularNums: true,
      },
      labelMd: {
        family: 'sans',
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        tabularNums: true,
      },
      labelSm: {
        family: 'sans',
        fontSize: 11,
        lineHeight: 14,
        fontWeight: '500',
        tabularNums: true,
      },
    } satisfies Record<TypographyRole, TypographyScaleToken>,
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
