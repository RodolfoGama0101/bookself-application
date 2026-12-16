import type { Metadata } from 'next';
import { DESIGN_TOKENS } from '@bookself/shared';
import '@fontsource-variable/open-sans';
import '@fontsource-variable/literata';
import '@fontsource-variable/jetbrains-mono';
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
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
