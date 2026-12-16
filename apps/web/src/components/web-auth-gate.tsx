'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import bookselfIcon from '@/app/icon.png';
import { AppShell } from '@/components/app-shell';
import { ThemeToggle } from '@/components/theme-toggle';
import { AccountProfileProvider } from '@/lib/account-profile-provider';
import { useAuth } from '@/lib/auth-provider';
import { normalizeWebPathname, resolveWebAuthRouteDecision } from '@/lib/auth-routing';
import { BookselfProvider } from '@/lib/bookself-provider';

export function WebAuthGate({ children }: Readonly<{ children: React.ReactNode }>) {
  const { loading, authMode } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const isAuthenticated = authMode === 'firebase' || authMode === 'dev';
  const decision = resolveWebAuthRouteDecision({
    authLoading: loading,
    isAuthenticated,
    pathname,
  });

  useEffect(() => {
    if (decision === 'redirect_to_login') {
      router.replace('/login');
    } else if (decision === 'redirect_to_home') {
      router.replace('/');
    }
  }, [decision, router]);

  if (decision !== 'allow') {
    const statusLabel =
      decision === 'loading'
        ? 'Verificando sessão…'
        : decision === 'redirect_to_login'
          ? 'Redirecionando para o login…'
          : 'Abrindo sua biblioteca…';

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-foreground">
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col items-center gap-3 text-center"
        >
          <img src={bookselfIcon.src} alt="" width={44} height={44} className="rounded-xl" />
          <p className="font-serif text-lg font-semibold tracking-tight">Bookself</p>
          <p className="text-sm text-muted-foreground">{statusLabel}</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const isLoginRoute = normalizeWebPathname(pathname) === '/login';

    if (isLoginRoute) {
      return (
        <div className="min-h-screen bg-background text-foreground">
          <a
            href="#conteudo-principal"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
          >
            Pular para o conteúdo
          </a>
          <main id="conteudo-principal" tabIndex={-1} className="min-h-screen focus:outline-none">
            {children}
          </main>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-background text-foreground">
        <a
          href="#conteudo-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
        >
          Pular para o conteúdo
        </a>
        <header className="border-b border-border bg-background">
          <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-4 sm:px-7">
            <div className="flex items-center gap-2.5">
              <img src={bookselfIcon.src} alt="" width={34} height={34} className="rounded-lg" />
              <span className="font-serif text-xl font-bold tracking-tight">Bookself</span>
            </div>
            <ThemeToggle />
          </div>
        </header>
        <main
          id="conteudo-principal"
          tabIndex={-1}
          className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-5xl items-start px-4 py-8 focus:outline-none sm:px-7 sm:py-12"
        >
          <div className="w-full">{children}</div>
        </main>
      </div>
    );
  }

  return (
    <AccountProfileProvider>
      <BookselfProvider>
        <AppShell>{children}</AppShell>
      </BookselfProvider>
    </AccountProfileProvider>
  );
}
