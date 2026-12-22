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
import { SyncStatusBanner } from '@/components/sync-status-banner';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { useAccountProfile } from '@/lib/account-profile-provider';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const PRIMARY_NAV_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
] as const;

const SECONDARY_NAV_ITEMS = [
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

const SHELL_GUTTER = 'px-4 sm:px-6 lg:px-8';

function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Bookself, página inicial"
      className={cn('flex items-center gap-2 rounded-lg', className)}
    >
      <img
        src={bookselfIcon.src}
        alt="Bookself"
        width={28}
        height={28}
        className="rounded-lg border border-border/60"
      />
      <span className="text-base font-semibold tracking-tight text-foreground">Bookself</span>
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
  const accountSubtitle = authMode === 'dev' ? 'Modo local' : 'Conta';
  const accountActive = pathname === '/account';

  return (
    <div className="min-h-screen bg-background text-foreground lg:pl-[224px]">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>

      <aside className="hidden border-r border-border bg-background px-3 py-4 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[224px] lg:flex-col lg:justify-between">
        <div>
          <Brand className="px-2.5 py-1.5" />

          <nav aria-label="Navegação principal" className="mt-6 flex flex-col gap-0.5">
            {PRIMARY_NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150',
                    active
                      ? 'bg-secondary font-medium text-foreground'
                      : 'font-normal text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>

          <Separator className="my-4 bg-border/80" />

          <nav aria-label="Atalhos secundários" className="flex flex-col gap-0.5">
            {SECONDARY_NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors duration-150',
                    active
                      ? 'bg-secondary font-medium text-foreground'
                      : 'font-normal text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0',
                      active ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div>
          <Separator className="mb-3 bg-border/80" />
          <Link
            href="/account"
            aria-label={accountLabel}
            aria-current={accountActive ? 'page' : undefined}
            className={cn(
              'flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors duration-150',
              accountActive
                ? 'bg-secondary text-foreground'
                : 'text-foreground hover:bg-surface-subtle',
            )}
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-semibold text-foreground"
            >
              {accountInitials}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium leading-tight">
                {accountTitle}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {accountSubtitle}
              </span>
            </span>
          </Link>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm lg:hidden">
        <div
          className={cn(
            'mx-auto flex h-14 max-w-4xl items-center justify-between gap-2',
            SHELL_GUTTER,
          )}
        >
          <Brand />
          <div className="flex items-center gap-1">
            <Button
              asChild
              size="icon"
              variant={pathname === '/collections' ? 'secondary' : 'ghost'}
              aria-label="Coleções"
              title="Coleções"
              className="h-10 w-10 rounded-lg"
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
              className="h-10 w-10 rounded-lg"
            >
              <Link href="/reading" aria-current={pathname === '/reading' ? 'page' : undefined}>
                <CalendarRange aria-hidden="true" className="h-4 w-4" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card/95 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] backdrop-blur-sm lg:hidden"
      >
        {MOBILE_TAB_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = pathname === href;
          return (
            <Button
              key={href}
              asChild
              size="bare"
              variant="ghost"
              className={cn(
                'flex min-h-[52px] min-w-0 flex-col gap-0.5 rounded-lg px-1 py-1.5 text-[11px] hover:bg-transparent',
                active
                  ? 'font-semibold text-foreground hover:text-foreground'
                  : 'font-medium text-muted-foreground hover:text-foreground',
              )}
            >
              <Link
                href={href}
                aria-label={href === '/account' ? accountLabel : undefined}
                aria-current={active ? 'page' : undefined}
              >
                <Icon
                  aria-hidden="true"
                  className={cn(
                    'h-[18px] w-[18px] shrink-0',
                    active ? 'text-foreground' : 'text-muted-foreground',
                  )}
                />
                <span className="max-w-full truncate">{label}</span>
              </Link>
            </Button>
          );
        })}
      </nav>

      <main
        id="conteudo-principal"
        tabIndex={-1}
        className={cn(
          'mx-auto max-w-4xl pb-10 pt-6 focus:outline-none sm:pt-8 lg:pb-12',
          SHELL_GUTTER,
        )}
      >
        <SyncStatusBanner />
        {children}
      </main>
      <footer
        className={cn(
          'mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-5 text-xs text-muted-foreground pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-8',
          SHELL_GUTTER,
        )}
      >
        <span>Bookself</span>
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
