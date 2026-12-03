import type { Metadata } from 'next';
import { AppShell } from '@/components/app-shell';
import { AuthProvider } from '@/lib/auth-provider';
import { BookselfProvider } from '@/lib/bookself-provider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Bookself — Livros, Leitura Bíblica e Mídia Pessoal',
  description:
    'Plataforma pessoal para gestão de livros, leitura da Bíblia e futuras coleções de filmes e músicas.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen font-sans">
        <AuthProvider>
          <BookselfProvider>
            <AppShell>{children}</AppShell>
          </BookselfProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
