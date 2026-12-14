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
    50: '#E7EFFF',
    100: '#D4E3FF',
    200: '#BDDAFF',
    300: '#A6C6FF',
    400: '#78AAFF',
    500: '#4878EF',
    600: '#234CD4',
    700: '#1B3CAC',
    800: '#193B9B',
    900: '#102657',
    950: '#081327',
  },
  colors: {
    light: {
      background: '#F3F7FF',
      foreground: '#122344',
      card: '#FFFFFF',
      cardForeground: '#122344',
      surfaceSubtle: '#EAF1FD',
      muted: '#E6EDF9',
      mutedForeground: '#50617D',
      primary: '#234CD4',
      primaryHover: '#1B3CAC',
      primaryForeground: '#FFFFFF',
      secondary: '#E7EFFF',
      secondaryForeground: '#102657',
      accent: '#E0F2FE',
      accentForeground: '#0369A1',
      border: '#D9E4FA',
      input: '#7587A6',
      ring: '#234CD4',
      success: '#0D7A6E',
      successSubtle: '#E3F6F3',
      successForeground: '#0A5E55',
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
      overlay: 'rgba(16, 24, 40, 0.52)',
      feature: '#102657',
      featureForeground: '#F5F8FF',
      featureMuted: '#C1D3F9',
      featureAccent: '#A6C6FF',
    },
    dark: {
      background: '#081327',
      foreground: '#EFF5FF',
      card: '#0F1E37',
      cardForeground: '#EFF5FF',
      surfaceSubtle: '#142643',
      muted: '#192D4B',
      mutedForeground: '#A9BAD8',
      primary: '#78AAFF',
      primaryHover: '#A6C6FF',
      primaryForeground: '#081327',
      secondary: '#182E59',
      secondaryForeground: '#BDDAFF',
      accent: '#0C4A6E',
      accentForeground: '#7DD3FC',
      border: '#273C60',
      input: '#637A9E',
      ring: '#9BC2FF',
      success: '#2DD4BF',
      successSubtle: '#134E4A',
      successForeground: '#5EEAD4',
      warning: '#F59E0B',
      warningSubtle: '#451A03',
      warningForeground: '#FCD34D',
      destructive: '#F87171',
      destructiveSubtle: '#450A0A',
      destructiveForeground: '#FCA5A5',
      info: '#38BDF8',
      infoSubtle: '#0C4A6E',
      infoForeground: '#7DD3FC',
      tabBar: '#0F1E37',
      overlay: 'rgba(2, 6, 23, 0.74)',
      feature: '#152C5D',
      featureForeground: '#F5F8FF',
      featureMuted: '#C1D3F9',
      featureAccent: '#A6C6FF',
    },
  } satisfies Record<ResolvedTheme, SemanticColorPalette>,
  layout: {
    sidebarWidth: 260,
    minTouchTarget: 48,
    maxContentWidth: 1280,
  },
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
    fontFamilySerif:
      '"Literata Variable", "Literata", "Lora Variable", "Lora", Georgia, "Iowan Old Style", "Palatino Linotype", serif',
    fontFamilySans:
      '"Open Sans Variable", "Open Sans", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    fontFamilyMono:
      '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
    scale: {
      displayLg: {
        family: 'serif',
        fontSize: 40,
        lineHeight: 48,
        fontWeight: '600',
        letterSpacing: -0.02,
      },
      displayLgMobile: {
        family: 'serif',
        fontSize: 28,
        lineHeight: 36,
        fontWeight: '600',
        letterSpacing: -0.01,
      },
      headlineLg: {
        family: 'serif',
        fontSize: 32,
        lineHeight: 40,
        fontWeight: '600',
        letterSpacing: -0.015,
      },
      headlineMd: {
        family: 'serif',
        fontSize: 24,
        lineHeight: 32,
        fontWeight: '600',
        letterSpacing: -0.01,
      },
      headlineSm: {
        family: 'serif',
        fontSize: 20,
        lineHeight: 28,
        fontWeight: '600',
      },
      titleLg: {
        family: 'sans',
        fontSize: 18,
        lineHeight: 26,
        fontWeight: '600',
      },
      titleMd: {
        family: 'sans',
        fontSize: 16,
        lineHeight: 24,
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
        family: 'mono',
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '500',
        tabularNums: true,
      },
      labelMd: {
        family: 'mono',
        fontSize: 12,
        lineHeight: 16,
        fontWeight: '500',
        tabularNums: true,
      },
      labelSm: {
        family: 'mono',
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
