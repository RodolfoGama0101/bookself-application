import type { Metadata } from 'next';
import {
  COLOR_THEME_IDS,
  COLOR_THEMES,
  DEFAULT_COLOR_THEME,
  DESIGN_TOKENS,
  type SemanticColorPalette,
} from '@bookself/shared';
import '@fontsource-variable/plus-jakarta-sans';
import { AuthProvider } from '@/lib/auth-provider';
import { ThemeProvider } from '@/lib/theme-provider';
import {
  WEB_COMFORTABLE_READING_STORAGE_KEY,
  WEB_PALETTE_STORAGE_KEY,
  WEB_THEME_STORAGE_KEY,
} from '@/lib/theme-storage';
import { PwaRegister } from '@/components/pwa-register';
import { WebAuthGate } from '@/components/web-auth-gate';
import './globals.css';

const SITE_ORIGIN = (
  process.env.PRODUCTION_WEB_ORIGIN?.trim() || 'https://bookself-app-3e26b.web.app'
).replace(/\/+$/, '');
const SITE_TITLE = 'Bookself — Biblioteca Pessoal, Bíblia ARC e Mídias';
const SITE_DESCRIPTION =
  'Acompanhe seus livros com capas do Google Books, progresso na Bíblia Almeida Revista e Corrigida (ARC) e coleções pessoais.';

export const metadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: '%s | Bookself',
  },
  description: SITE_DESCRIPTION,
  metadataBase: new URL(SITE_ORIGIN),
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'Bookself',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

const validPalettesJson = JSON.stringify(COLOR_THEME_IDS);
const THEME_INIT_SCRIPT = `(function(){try{var k='${WEB_THEME_STORAGE_KEY}';var t=localStorage.getItem(k);var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}var p=localStorage.getItem('${WEB_PALETTE_STORAGE_KEY}');var valid=${validPalettesJson};document.documentElement.dataset.theme=valid.indexOf(p)!==-1?p:'${DEFAULT_COLOR_THEME}';var c=localStorage.getItem('${WEB_COMFORTABLE_READING_STORAGE_KEY}');if(c==='true'){document.documentElement.classList.add('comfortable-reading');}else{document.documentElement.classList.remove('comfortable-reading');}}catch(e){}})();`;

function serializePalette(palette: SemanticColorPalette, ambientGlow: string): string {
  const declarations = Object.entries(palette).map(([name, color]) => {
    const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    const value = color.startsWith('#')
      ? [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16)).join(' ')
      : color;
    return `--${property}:${value};`;
  });
  declarations.push(`--ambient-glow:${ambientGlow};`);
  return declarations.join('');
}

const themeStyles = COLOR_THEME_IDS.flatMap((id) => {
  const meta = COLOR_THEMES[id];
  const lightSelector =
    id === DEFAULT_COLOR_THEME ? ':root,[data-theme="papel"]' : `[data-theme="${id}"]`;
  const darkSelector =
    id === DEFAULT_COLOR_THEME ? '.dark,.dark[data-theme="papel"]' : `.dark[data-theme="${id}"]`;
  return [
    `${lightSelector}{${serializePalette(meta.colors.light, meta.ambientGlow.light)}}`,
    `${darkSelector}{${serializePalette(meta.colors.dark, meta.ambientGlow.dark)}}`,
  ];
});
const radiusStyles = Object.entries(DESIGN_TOKENS.radius)
  .map(([name, value]) => `--radius-${name}:${value}px;`)
  .join('');

const IMAGE_DNS_PREFETCH_ORIGINS = [
  'https://image.tmdb.org',
  'https://books.google.com',
  'https://covers.openlibrary.org',
  'https://images.metahub.space',
  'https://m.media-amazon.com',
] as const;

function resolveApiOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const apiOrigin = resolveApiOrigin();

  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {apiOrigin ? <link rel="preconnect" href={apiOrigin} crossOrigin="anonymous" /> : null}
        {IMAGE_DNS_PREFETCH_ORIGINS.map((origin) => (
          <link key={origin} rel="dns-prefetch" href={origin} />
        ))}
        <style>{`${themeStyles.join('')}:root{${radiusStyles}}`}</style>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans">
        <ThemeProvider>
          <AuthProvider>
            <PwaRegister />
            <WebAuthGate>{children}</WebAuthGate>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
