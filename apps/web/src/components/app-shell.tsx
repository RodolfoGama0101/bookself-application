'use client';

import { getAccountLinkLabel } from '@bookself/shared';
import {
  BookOpen,
  CalendarRange,
  Clapperboard,
  Layers,
  LayoutDashboard,
  Library,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import bookselfIcon from '@/app/icon.png';
import { ApiStatusBadge } from '@/components/api-status-badge';
import { SyncStatusBanner } from '@/components/sync-status-banner';
import { ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard, desktopOnly: false },
  { href: '/bible', label: 'Bíblia', icon: BookOpen, desktopOnly: false },
  { href: '/books', label: 'Livros', icon: Library, desktopOnly: false },
  { href: '/reading', label: 'Leituras', icon: CalendarRange, desktopOnly: true },
  { href: '/media', label: 'Mídias', icon: Clapperboard, desktopOnly: false },
  { href: '/collections', label: 'Estantes', icon: Layers, desktopOnly: false },
  { href: '/account', label: 'Conta', icon: UserRound, desktopOnly: false },
] as const;

const SHELL_GUTTER = 'px-4 sm:px-7 lg:px-9';

function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Bookself, página inicial"
      className={cn('flex items-center gap-2.5 rounded-lg', className)}
    >
      <img src={bookselfIcon.src} alt="" width={34} height={34} className="rounded-lg" />
      <span className="font-serif text-xl font-bold tracking-tight">Bookself</span>
    </Link>
  );
}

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
    <div className="min-h-screen bg-background text-foreground lg:pl-56">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 border-r border-border bg-card lg:block">
        <Brand className="mx-5 mt-5 p-1.5" />
      </aside>
      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-border bg-card px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:inset-x-auto lg:bottom-auto lg:left-0 lg:top-28 lg:flex lg:w-56 lg:flex-col lg:gap-1.5 lg:border-0 lg:bg-transparent lg:px-4 lg:py-0"
      >
        {NAV_ITEMS.map(({ href, label, icon: Icon, desktopOnly }) => {
          const active = pathname === href;
          return (
            <Button
              key={href}
              asChild
              size="bare"
              variant={active ? 'secondary' : 'ghost'}
              className={cn(
                desktopOnly ? 'hidden lg:flex' : 'flex',
                'relative min-h-12 min-w-0 flex-col gap-0.5 px-1 py-1.5 text-[10px] font-semibold sm:text-[11px] lg:flex-row lg:justify-start lg:gap-3 lg:px-3 lg:text-sm',
              )}
            >
              <Link
                href={href}
                aria-label={href === '/account' ? accountLabel : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon aria-hidden="true" className="h-4 w-4 shrink-0 lg:h-[18px] lg:w-[18px]" />
                <span>{label}</span>
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary lg:inset-y-2.5 lg:left-0 lg:right-auto lg:h-auto lg:w-[3px]"
                  />
                ) : null}
              </Link>
            </Button>
          );
        })}
      </nav>
      <header className="sticky top-0 z-30 border-b border-border bg-background">
        <div
          className={cn(
            'mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 lg:justify-end',
            SHELL_GUTTER,
          )}
        >
          <Brand className="lg:hidden" />
          <div className="flex items-center gap-2">
            <ApiStatusBadge />
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main
        id="conteudo-principal"
        tabIndex={-1}
        className={cn(
          'mx-auto max-w-7xl pb-8 pt-6 focus:outline-none sm:pt-8 lg:pb-10',
          SHELL_GUTTER,
        )}
      >
        <SyncStatusBanner />
        {children}
      </main>
      <footer
        className={cn(
          'mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5 text-xs text-muted-foreground pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8',
          SHELL_GUTTER,
        )}
      >
        <span>Bookself — Biblioteca pessoal e leitura bíblica</span>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/privacidade" className="hover:text-foreground hover:underline">
            Privacidade
          </Link>
          <Link href="/termos" className="hover:text-foreground hover:underline">
            Termos de Uso
          </Link>
        </div>
      </footer>
    </div>
  );
}
