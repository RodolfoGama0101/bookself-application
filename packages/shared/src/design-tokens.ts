import type { MediaStatus } from './media.ts';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ResolvedTheme = 'light' | 'dark';

export const COLOR_THEME_IDS = ['papel', 'indigo', 'sage', 'amber', 'plum'] as const;

export type ColorThemeId = (typeof COLOR_THEME_IDS)[number];

export const DEFAULT_COLOR_THEME: ColorThemeId = 'papel';

export interface ColorThemeMeta {
  id: ColorThemeId;
  label: string;
  description: string;
  swatches: Record<ResolvedTheme, readonly [string, string, string]>;
  ambientGlow: Record<ResolvedTheme, string>;
  colors: Record<ResolvedTheme, SemanticColorPalette>;
}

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

export const COLOR_THEMES: Record<ColorThemeId, ColorThemeMeta> = {
  papel: {
    id: 'papel',
    label: 'Papel Neutro',
    description: 'Clássico monocromático com destaque verde-musgo.',
    swatches: {
      light: ['#FAFAFA', '#18181B', '#15803D'],
      dark: ['#09090B', '#FAFAFA', '#4ADE80'],
    },
    ambientGlow: {
      light: 'rgba(21, 128, 61, 0.045)',
      dark: 'rgba(74, 222, 128, 0.04)',
    },
    colors: DESIGN_TOKENS.colors,
  },
  indigo: {
    id: 'indigo',
    label: 'Tinta & Cobalto',
    description: 'Editorial luminoso em harmonia com a marca Bookself.',
    swatches: {
      light: ['#F8FAFC', '#1D4ED8', '#0F766E'],
      dark: ['#080E1A', '#60A5FA', '#34D399'],
    },
    ambientGlow: {
      light: 'rgba(29, 78, 216, 0.075)',
      dark: 'rgba(96, 165, 250, 0.09)',
    },
    colors: {
      light: {
        background: '#F8FAFC',
        foreground: '#0F172A',
        card: '#FFFFFF',
        cardForeground: '#0F172A',
        surfaceSubtle: '#F1F5F9',
        muted: '#E8EEF5',
        mutedForeground: '#475569',
        primary: '#1D4ED8',
        primaryHover: '#1E40AF',
        primaryForeground: '#FFFFFF',
        secondary: '#EBF1FC',
        secondaryForeground: '#1E3A8A',
        accent: '#EFF6FF',
        accentForeground: '#1E40AF',
        border: '#E2E8F0',
        input: '#64748B',
        ring: '#2563EB',
        success: '#0F766E',
        successSubtle: '#CCFBF1',
        successForeground: '#115E59',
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
        overlay: 'rgba(15, 23, 42, 0.45)',
        feature: '#1E3A8A',
        featureForeground: '#F8FAFC',
        featureMuted: '#BFDBFE',
        featureAccent: '#93C5FD',
      },
      dark: {
        background: '#080E1A',
        foreground: '#F1F5F9',
        card: '#0F172A',
        cardForeground: '#F1F5F9',
        surfaceSubtle: '#162033',
        muted: '#1E293B',
        mutedForeground: '#94A3B8',
        primary: '#60A5FA',
        primaryHover: '#93C5FD',
        primaryForeground: '#080E1A',
        secondary: '#172554',
        secondaryForeground: '#DBEAFE',
        accent: '#172554',
        accentForeground: '#BFDBFE',
        border: '#22314A',
        input: '#64748B',
        ring: '#60A5FA',
        success: '#34D399',
        successSubtle: '#064E3B',
        successForeground: '#A7F3D0',
        warning: '#F59E0B',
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
        feature: '#172554',
        featureForeground: '#F8FAFC',
        featureMuted: '#BFDBFE',
        featureAccent: '#60A5FA',
      },
    },
  },
  sage: {
    id: 'sage',
    label: 'Sálvia Botânica',
    description: 'Leitura serena e orgânica em tons de papel e folha.',
    swatches: {
      light: ['#F6F9F7', '#1B5E42', '#15803D'],
      dark: ['#0A120E', '#6EE7B7', '#4ADE80'],
    },
    ambientGlow: {
      light: 'rgba(27, 94, 66, 0.07)',
      dark: 'rgba(110, 231, 183, 0.08)',
    },
    colors: {
      light: {
        background: '#F6F9F7',
        foreground: '#12261E',
        card: '#FFFFFF',
        cardForeground: '#12261E',
        surfaceSubtle: '#ECF3EE',
        muted: '#E3ECE6',
        mutedForeground: '#466156',
        primary: '#1B5E42',
        primaryHover: '#144832',
        primaryForeground: '#FFFFFF',
        secondary: '#E6F2EB',
        secondaryForeground: '#144832',
        accent: '#E6F4EC',
        accentForeground: '#144832',
        border: '#D5E2DA',
        input: '#5C776B',
        ring: '#1B5E42',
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
        overlay: 'rgba(18, 38, 30, 0.45)',
        feature: '#12372A',
        featureForeground: '#F4FAF6',
        featureMuted: '#BBD7C8',
        featureAccent: '#6EE7B7',
      },
      dark: {
        background: '#0A120E',
        foreground: '#ECFDF5',
        card: '#101B16',
        cardForeground: '#ECFDF5',
        surfaceSubtle: '#17261F',
        muted: '#1F3028',
        mutedForeground: '#94B2A3',
        primary: '#6EE7B7',
        primaryHover: '#A7F3D0',
        primaryForeground: '#071A12',
        secondary: '#163125',
        secondaryForeground: '#D1FAE5',
        accent: '#123325',
        accentForeground: '#A7F3D0',
        border: '#243A2F',
        input: '#6B8F7E',
        ring: '#6EE7B7',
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
        tabBar: '#101B16',
        overlay: 'rgba(3, 10, 7, 0.72)',
        feature: '#132B21',
        featureForeground: '#ECFDF5',
        featureMuted: '#A7F3D0',
        featureAccent: '#6EE7B7',
      },
    },
  },
  amber: {
    id: 'amber',
    label: 'Âmbar & Linho',
    description: 'Clima de livraria acolhedora com luz suave de abajur.',
    swatches: {
      light: ['#FAF7F2', '#8C431B', '#15803D'],
      dark: ['#110D0A', '#F5B762', '#86EFAC'],
    },
    ambientGlow: {
      light: 'rgba(180, 83, 9, 0.065)',
      dark: 'rgba(245, 183, 98, 0.085)',
    },
    colors: {
      light: {
        background: '#FAF7F2',
        foreground: '#231A12',
        card: '#FFFFFF',
        cardForeground: '#231A12',
        surfaceSubtle: '#F2ECE2',
        muted: '#E9E1D4',
        mutedForeground: '#615244',
        primary: '#8C431B',
        primaryHover: '#6F3312',
        primaryForeground: '#FFFFFF',
        secondary: '#F3E7D8',
        secondaryForeground: '#5C2C10',
        accent: '#FBF0E4',
        accentForeground: '#7A3813',
        border: '#E4DACB',
        input: '#7A6B5C',
        ring: '#9A4A1C',
        success: '#166534',
        successSubtle: '#DCFCE7',
        successForeground: '#14532D',
        warning: '#9A3412',
        warningSubtle: '#FFEDD5',
        warningForeground: '#7C2D12',
        destructive: '#DC2626',
        destructiveSubtle: '#FEE2E2',
        destructiveForeground: '#991B1B',
        info: '#0369A1',
        infoSubtle: '#E0F2FE',
        infoForeground: '#075985',
        tabBar: '#FFFFFF',
        overlay: 'rgba(35, 26, 18, 0.45)',
        feature: '#2B1F16',
        featureForeground: '#FAF5EE',
        featureMuted: '#D6C4B2',
        featureAccent: '#FBBF24',
      },
      dark: {
        background: '#110D0A',
        foreground: '#FAF5EE',
        card: '#1A1410',
        cardForeground: '#FAF5EE',
        surfaceSubtle: '#241C16',
        muted: '#2D231B',
        mutedForeground: '#B6A492',
        primary: '#F5B762',
        primaryHover: '#F8CA88',
        primaryForeground: '#1A120B',
        secondary: '#2E2218',
        secondaryForeground: '#FDE6C4',
        accent: '#2F1F12',
        accentForeground: '#FDE68A',
        border: '#382B21',
        input: '#8C7A68',
        ring: '#F5B762',
        success: '#86EFAC',
        successSubtle: '#052E16',
        successForeground: '#BBF7D0',
        warning: '#FBBF24',
        warningSubtle: '#451A03',
        warningForeground: '#FDE68A',
        destructive: '#F87171',
        destructiveSubtle: '#450A0A',
        destructiveForeground: '#FCA5A5',
        info: '#38BDF8',
        infoSubtle: '#0C4A6E',
        infoForeground: '#7DD3FC',
        tabBar: '#1A1410',
        overlay: 'rgba(8, 5, 3, 0.74)',
        feature: '#231912',
        featureForeground: '#FAF5EE',
        featureMuted: '#D6C4B2',
        featureAccent: '#F5B762',
      },
    },
  },
  plum: {
    id: 'plum',
    label: 'Ameixa Nocturna',
    description: 'Elegância crepuscular para literatura, séries e cinema.',
    swatches: {
      light: ['#F9F8FC', '#6336B0', '#15803D'],
      dark: ['#0E0A14', '#C4B5FD', '#4ADE80'],
    },
    ambientGlow: {
      light: 'rgba(99, 54, 176, 0.068)',
      dark: 'rgba(196, 181, 253, 0.088)',
    },
    colors: {
      light: {
        background: '#F9F8FC',
        foreground: '#1E162B',
        card: '#FFFFFF',
        cardForeground: '#1E162B',
        surfaceSubtle: '#F1EEF8',
        muted: '#E9E4F2',
        mutedForeground: '#574D69',
        primary: '#6336B0',
        primaryHover: '#4E2891',
        primaryForeground: '#FFFFFF',
        secondary: '#EFEAF8',
        secondaryForeground: '#462285',
        accent: '#F2ECFD',
        accentForeground: '#4E2891',
        border: '#E0D9EC',
        input: '#6E6482',
        ring: '#6336B0',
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
        overlay: 'rgba(30, 22, 43, 0.45)',
        feature: '#231639',
        featureForeground: '#F7F5FC',
        featureMuted: '#CFC5E3',
        featureAccent: '#C4B5FD',
      },
      dark: {
        background: '#0E0A14',
        foreground: '#F5F2FB',
        card: '#16101F',
        cardForeground: '#F5F2FB',
        surfaceSubtle: '#1F172C',
        muted: '#271E38',
        mutedForeground: '#A99EC0',
        primary: '#C4B5FD',
        primaryHover: '#DDD6FE',
        primaryForeground: '#140B24',
        secondary: '#261B3B',
        secondaryForeground: '#EDE9FE',
        accent: '#2A1D42',
        accentForeground: '#DDD6FE',
        border: '#34274C',
        input: '#7A6D94',
        ring: '#C4B5FD',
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
        tabBar: '#16101F',
        overlay: 'rgba(6, 4, 10, 0.74)',
        feature: '#1F1533',
        featureForeground: '#F5F2FB',
        featureMuted: '#CFC5E3',
        featureAccent: '#C4B5FD',
      },
    },
  },
};

export function isColorThemeId(value: unknown): value is ColorThemeId {
  return typeof value === 'string' && (COLOR_THEME_IDS as readonly string[]).includes(value);
}

export function normalizeColorThemeId(value: unknown): ColorThemeId {
  return isColorThemeId(value) ? value : DEFAULT_COLOR_THEME;
}

export function resolveThemeColors(
  theme: ResolvedTheme,
  colorTheme: ColorThemeId = DEFAULT_COLOR_THEME,
): SemanticColorPalette {
  return COLOR_THEMES[colorTheme].colors[theme];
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
