import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans Variable"',
          '"Plus Jakarta Sans"',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        serif: [
          '"Plus Jakarta Sans Variable"',
          '"Plus Jakarta Sans"',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        border: 'rgb(var(--border))',
        input: 'rgb(var(--input))',
        ring: 'rgb(var(--ring))',
        background: 'rgb(var(--background))',
        foreground: 'rgb(var(--foreground))',
        'surface-subtle': 'rgb(var(--surface-subtle))',
        primary: {
          DEFAULT: 'rgb(var(--primary))',
          foreground: 'rgb(var(--primary-foreground))',
          hover: 'rgb(var(--primary-hover))',
        },
        secondary: {
          DEFAULT: 'rgb(var(--secondary))',
          foreground: 'rgb(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'rgb(var(--muted))',
          foreground: 'rgb(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'rgb(var(--accent))',
          foreground: 'rgb(var(--accent-foreground))',
        },
        card: {
          DEFAULT: 'rgb(var(--card))',
          foreground: 'rgb(var(--card-foreground))',
        },
        feature: {
          DEFAULT: 'rgb(var(--feature))',
          foreground: 'rgb(var(--feature-foreground))',
          muted: 'rgb(var(--feature-muted))',
          accent: 'rgb(var(--feature-accent))',
        },
        success: {
          DEFAULT: 'rgb(var(--success))',
          subtle: 'rgb(var(--success-subtle))',
          foreground: 'rgb(var(--success-foreground))',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning))',
          subtle: 'rgb(var(--warning-subtle))',
          foreground: 'rgb(var(--warning-foreground))',
        },
        destructive: {
          DEFAULT: 'rgb(var(--destructive))',
          subtle: 'rgb(var(--destructive-subtle))',
          foreground: 'rgb(var(--destructive-foreground))',
        },
        info: {
          DEFAULT: 'rgb(var(--info))',
          subtle: 'rgb(var(--info-subtle))',
          foreground: 'rgb(var(--info-foreground))',
        },
      },
      borderRadius: {
        xl: 'var(--radius-lg)',
        lg: 'var(--radius-md)',
        md: 'var(--radius-sm)',
        '2xl': 'var(--radius-xl)',
      },
      boxShadow: {
        card: 'none',
        'card-hover': '0 1px 2px 0 rgb(9 9 11 / 0.05)',
      },
    },
  },
  plugins: [],
};

export default config;
