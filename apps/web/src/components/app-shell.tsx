'use client';

import { formatUserInitials, getAccountLinkLabel } from '@bookself/shared';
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
import { ThemeSidebarControl, ThemeToggle } from '@/components/theme-toggle';
import { Button } from '@/components/ui/button';
import { useAccountProfile } from '@/lib/account-profile-provider';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const DESKTOP_NAV_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
  { href: '/collections', label: 'Coleções', icon: Layers },
  { href: '/reading', label: 'Leitura', icon: CalendarRange },
] as const;

const MOBILE_TAB_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
  { href: '/account', label: 'Conta', icon: UserRound },
] as const;

const SHELL_GUTTER = 'px-4 sm:px-7 lg:px-8';

function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Bookself, página inicial"
      className={cn('flex items-center gap-2.5 rounded-xl', className)}
    >
      <img
        src={bookselfIcon.src}
        alt="Bookself"
        width={36}
        height={36}
        className="rounded-xl shadow-sm"
      />
      <span className="font-serif text-2xl font-semibold tracking-tight text-foreground">
        Bookself
      </span>
    </Link>
  );
}

export function AppShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const { user, authMode, devUid } = useAuth();
  const { profile } = useAccountProfile();
  const resolvedDisplayName = profile?.displayName?.trim() || user?.displayName?.trim() || '';
  const resolvedEmail = profile?.email?.trim() || user?.email?.trim() || '';
  const accountLabel = getAccountLinkLabel({
    authMode,
    email: resolvedEmail || undefined,
    uid: user?.uid,
    devUid,
  });
  const accountTitle =
    resolvedDisplayName || resolvedEmail || (authMode === 'dev' && devUid ? devUid : 'Conta');
  const accountInitials = formatUserInitials(resolvedDisplayName, resolvedEmail || devUid);
  const accountSubtitle = authMode === 'dev' ? 'Modo desenvolvimento' : 'Conta e preferências';
  const accountActive = pathname === '/account';

  return (
    <div className="min-h-screen bg-background text-foreground lg:pl-[260px]">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>

      <aside className="hidden border-r border-border bg-card px-4 py-5 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[260px] lg:flex-col lg:justify-between">
        <div>
          <Brand className="px-2 py-1" />
          <nav aria-label="Navegação principal" className="mt-6 flex flex-col gap-1">
            {DESKTOP_NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'relative flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors duration-150',
                    active
                      ? 'bg-secondary font-semibold text-secondary-foreground'
                      : 'font-medium text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2.5 left-0 w-[3px] rounded-full bg-primary"
                    />
                  ) : null}
                  <Icon
                    aria-hidden="true"
                    className={cn('h-[18px] w-[18px] shrink-0', active && 'text-primary')}
                  />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 border-t border-border/80 pt-4">
          <ApiStatusBadge variant="sidebar" />
          <ThemeSidebarControl />
          <Link
            href="/account"
            aria-label={accountLabel}
            aria-current={accountActive ? 'page' : undefined}
            className={cn(
              'flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-150',
              accountActive
                ? 'bg-secondary text-secondary-foreground'
                : 'text-foreground hover:bg-surface-subtle',
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-feature font-serif text-xs font-semibold text-feature-foreground"
            >
              {accountInitials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold leading-tight">
                {accountTitle}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {accountSubtitle}
              </span>
            </span>
          </Link>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-border bg-background lg:hidden">
        <div
          className={cn(
            'mx-auto flex h-16 max-w-7xl items-center justify-between gap-2',
            SHELL_GUTTER,
          )}
        >
          <Brand />
          <div className="flex items-center gap-1.5">
            <Button
              asChild
              size="icon"
              variant={pathname === '/collections' ? 'secondary' : 'ghost'}
              aria-label="Coleções"
              title="Coleções"
              className="rounded-lg border border-border bg-card"
            >
              <Link
                href="/collections"
                aria-current={pathname === '/collections' ? 'page' : undefined}
              >
                <Layers aria-hidden="true" className="h-4 w-4" />
              </Link>
            </Button>
            <Button
              asChild
              size="icon"
              variant={pathname === '/reading' ? 'secondary' : 'ghost'}
              aria-label="Leitura"
              title="Leitura"
              className="rounded-lg border border-border bg-card"
            >
              <Link href="/reading" aria-current={pathname === '/reading' ? 'page' : undefined}>
                <CalendarRange aria-hidden="true" className="h-4 w-4" />
              </Link>
            </Button>
            <ApiStatusBadge variant="compact" />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] lg:hidden"
      >
        {MOBILE_TAB_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Button
              key={href}
              asChild
              size="bare"
              variant={active ? 'secondary' : 'ghost'}
              className="relative flex min-h-12 min-w-0 flex-col gap-0.5 px-1 py-1.5 text-[11px] font-semibold"
            >
              <Link
                href={href}
                aria-label={href === '/account' ? accountLabel : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon
                  aria-hidden="true"
                  className={cn('h-4 w-4 shrink-0', active && 'text-primary')}
                />
                <span>{label}</span>
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary"
                  />
                ) : null}
              </Link>
            </Button>
          );
        })}
      </nav>

      <main
        id="conteudo-principal"
        tabIndex={-1}
        className={cn(
          'mx-auto max-w-7xl pb-8 pt-6 focus:outline-none sm:pt-8 lg:pb-10 lg:pt-8',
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
