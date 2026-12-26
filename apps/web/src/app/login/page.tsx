import type { Metadata } from 'next';
import { LoginPageClient } from '@/components/auth/login-page-client';

export const metadata: Metadata = {
  title: 'Entrar',
  description:
    'Entre ou crie sua conta no Bookself para acompanhar livros, leitura bíblica, filmes, séries e coleções.',
};

export default function LoginPage() {
  return <LoginPageClient />;
}
