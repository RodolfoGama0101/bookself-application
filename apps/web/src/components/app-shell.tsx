'use client';

import { getAccountLinkLabel } from '@bookself/shared';
import { BookOpen, Clapperboard, LayoutDashboard, Library, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import bookselfIcon from '@/app/icon.png';
import { ApiStatusBadge } from '@/components/api-status-badge';
import { SyncStatusBanner } from '@/components/sync-status-banner';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
] as const;

export function AppShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const { user, authMode, devUid } = useAuth();

  const accountLabel = getAccountLinkLabel({
    authMode,
    email: user?.email,
    uid: user?.uid,
    devUid,
  });

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex h-full items-center gap-8">
            <Link
              href="/"
              aria-label="Bookself, página inicial"
              className="flex items-center gap-2.5 rounded-lg"
            >
              <img
                src={bookselfIcon.src}
                alt=""
                width={32}
                height={32}
                aria-hidden="true"
                className="h-8 w-8 rounded-lg shadow-sm ring-1 ring-inset ring-black/10 dark:ring-white/10"
              />
              <span className="font-serif text-lg font-bold tracking-tight text-foreground">
                Bookself
              </span>
            </Link>

            <nav
              className="hidden h-full items-stretch gap-1 md:flex"
              aria-label="Navegação principal"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative inline-flex items-center gap-1.5 px-3 text-sm transition-colors',
                      active
                        ? 'font-semibold text-foreground'
                        : 'font-medium text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon aria-hidden="true" className={cn('h-4 w-4', active && 'text-primary')} />
                    <span>{item.label}</span>
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-primary"
                      />
                    ) : null}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ApiStatusBadge />
            <ThemeToggle />
            <Link
              href="/login"
              aria-label={accountLabel}
              title={accountLabel}
              aria-current={pathname === '/login' ? 'page' : undefined}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors',
                pathname === '/login'
                  ? 'border-primary/40 bg-secondary text-secondary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <UserCheck aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
              <span className="hidden max-w-[130px] truncate sm:inline md:hidden lg:inline">
                {authMode === 'firebase'
                  ? (user?.email ?? user?.uid)
                  : authMode === 'dev'
                    ? `dev:${devUid}`
                    : 'Demonstração'}
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main
        id="conteudo-principal"
        tabIndex={-1}
        className="mx-auto max-w-6xl px-4 pb-24 pt-8 focus:outline-none sm:px-6 md:pb-14"
      >
        <SyncStatusBanner />
        {children}
      </main>

      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-card/95 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 px-2 py-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium transition-colors',
                  active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex h-7 w-11 items-center justify-center rounded-full transition-colors',
                    active && 'bg-secondary',
                  )}
                >
                  <Icon aria-hidden="true" className="h-4 w-4" />
                </span>
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
