import type { Metadata } from 'next';
import { DESIGN_TOKENS } from '@bookself/shared';
import '@fontsource-variable/open-sans';
import '@fontsource-variable/lora';
import { AppShell } from '@/components/app-shell';
import { AuthProvider } from '@/lib/auth-provider';
import { BookselfProvider } from '@/lib/bookself-provider';
import { ThemeProvider } from '@/lib/theme-provider';
import { WEB_THEME_STORAGE_KEY } from '@/lib/theme-storage';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bookself — Biblioteca Pessoal, Bíblia ARC e Mídias',
  description:
    'Acompanhe seus livros com capas do Google Books, progresso na Bíblia Almeida Revista e Corrigida (ARC) e coleções pessoais.',
};

const THEME_INIT_SCRIPT = `(function(){try{var k='${WEB_THEME_STORAGE_KEY}';var t=localStorage.getItem(k);var d=t==='dark'||((!t||t==='system')&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d){document.documentElement.classList.add('dark');}else{document.documentElement.classList.remove('dark');}}catch(e){}})();`;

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
            <BookselfProvider>
              <AppShell>{children}</AppShell>
            </BookselfProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
