import type { Metadata } from 'next';
import { DESIGN_TOKENS } from '@bookself/shared';
import '@fontsource-variable/plus-jakarta-sans';
import { AuthProvider } from '@/lib/auth-provider';
import { ThemeProvider } from '@/lib/theme-provider';
import { WEB_COMFORTABLE_READING_STORAGE_KEY, WEB_THEME_STORAGE_KEY } from '@/lib/theme-storage';
import { WebAuthGate } from '@/components/web-auth-gate';
import './globals.css';

const SITE_TITLE = 'Bookself — Biblioteca Pessoal, Bíblia ARC e Mídias';
const SITE_DESCRIPTION =
  'Acompanhe seus livros com capas do Google Books, progresso na Bíblia Almeida Revista e Corrigida (ARC) e coleções pessoais.';

export const metadata: Metadata = {
  title: {
    default: SITE_TITLE,
    template: '%s | Bookself',
  },
  description: SITE_DESCRIPTION,
  ...(process.env.PRODUCTION_WEB_ORIGIN
    ? { metadataBase: new URL(process.env.PRODUCTION_WEB_ORIGIN) }
    : {}),
  openGraph: {
    type: 'website',
    locale: 'pt_BR',
    siteName: 'Bookself',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: 'summary',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

const THEME_INIT_SCRIPT = `(function(){try{var k='${WEB_THEME_STORAGE_KEY}';var t=localStorage.getItem(k);var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}var c=localStorage.getItem('${WEB_COMFORTABLE_READING_STORAGE_KEY}');if(c==='true'){document.documentElement.classList.add('comfortable-reading');}else{document.documentElement.classList.remove('comfortable-reading');}}catch(e){}})();`;

const themeStyles = Object.entries(DESIGN_TOKENS.colors).map(([theme, palette]) => {
  const declarations = Object.entries(palette).map(([name, color]) => {
    const property = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    const value = color.startsWith('#')
      ? [1, 3, 5].map((offset) => Number.parseInt(color.slice(offset, offset + 2), 16)).join(' ')
      : color;
    return `--${property}:${value};`;
  });
  return `${theme === 'light' ? ':root' : '.dark'}{${declarations.join('')}}`;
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
            <WebAuthGate>{children}</WebAuthGate>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
