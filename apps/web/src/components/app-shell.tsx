'use client';

import { formatUserInitials, getAccountLinkLabel } from '@bookself/shared';
import {
  BookOpen,
  CalendarRange,
  Clapperboard,
  Layers,
  LayoutDashboard,
  Library,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import bookselfIcon from '@/app/icon.png';
import { SyncStatusBanner } from '@/components/sync-status-banner';
import { ThemeQuickSwitcher } from '@/components/theme-quick-switcher';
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
  { href: '/family', label: 'Família', icon: Users },
] as const;

const MOBILE_TAB_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
  { href: '/account', label: 'Conta', icon: UserRound },
] as const;

const SHELL_GUTTER = 'px-4 sm:px-6 lg:px-8';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'bookself:sidebar-collapsed';

function Brand({ className, collapsed = false }: { className?: string; collapsed?: boolean }) {
  return (
    <Link
      href="/"
      aria-label="Bookself, página inicial"
      title={collapsed ? 'Bookself' : undefined}
      className={cn('flex items-center gap-2 rounded-lg', className)}
    >
      <img
        src={bookselfIcon.src}
        alt="Bookself"
        width={28}
        height={28}
        className="shrink-0 rounded-lg border border-border/60"
      />
      {!collapsed && (
        <span className="truncate text-base font-semibold tracking-tight text-foreground">
          Bookself
        </span>
      )}
    </Link>
  );
}

export function AppShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const { user, authMode, devUid } = useAuth();
  const { profile } = useAccountProfile();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const previousPathnameRef = useRef(pathname);

  useEffect(() => {
    if (previousPathnameRef.current === pathname) return;
    previousPathnameRef.current = pathname;
    if (window.location.hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [pathname]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (saved === 'true') {
        setSidebarCollapsed(true);
      }
    } catch {
      // Ignora erro de localStorage
    }
  }, []);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // Ignora erro de localStorage
      }
      return next;
    });
  };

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
    <div
      className={cn(
        'min-h-screen bg-background text-foreground transition-[padding] duration-200 ease-in-out motion-reduce:transition-none',
        sidebarCollapsed ? 'lg:pl-[68px]' : 'lg:pl-[224px]',
      )}
    >
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-lg"
      >
        Pular para o conteúdo
      </a>

      <aside
        id="desktop-sidebar"
        className={cn(
          'hidden border-r border-border bg-background py-4 transition-[width] duration-200 ease-in-out motion-reduce:transition-none lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:flex-col lg:justify-between',
          sidebarCollapsed ? 'px-2 lg:w-[68px]' : 'px-3 lg:w-[224px]',
        )}
      >
        <div>
          <div
            className={cn(
              'flex items-center',
              sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-1',
            )}
          >
            <Brand
              collapsed={sidebarCollapsed}
              className={sidebarCollapsed ? 'justify-center p-1' : 'min-w-0 px-2 py-1.5'}
            />
            <div
              className={cn('flex items-center', sidebarCollapsed ? 'flex-col gap-1' : 'gap-0.5')}
            >
              <ThemeQuickSwitcher
                side={sidebarCollapsed ? 'right' : 'bottom'}
                align={sidebarCollapsed ? 'start' : 'end'}
                className={sidebarCollapsed ? 'h-9 w-9' : 'h-8 w-8'}
              />
              <Button
                size="icon"
                variant="ghost"
                onClick={toggleSidebar}
                aria-label={sidebarCollapsed ? 'Expandir menu lateral' : 'Recolher menu lateral'}
                aria-expanded={!sidebarCollapsed}
                aria-controls="desktop-sidebar"
                title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
                className={cn(
                  'shrink-0 rounded-lg text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  sidebarCollapsed ? 'h-9 w-9' : 'h-8 w-8',
                )}
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen aria-hidden="true" className="h-4 w-4" />
                ) : (
                  <PanelLeftClose aria-hidden="true" className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>

          <nav aria-label="Navegação principal" className="mt-6 flex flex-col gap-0.5">
            {PRIMARY_NAV_ITEMS.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  aria-label={sidebarCollapsed ? label : undefined}
                  aria-current={active ? 'page' : undefined}
                  title={sidebarCollapsed ? label : undefined}
                  className={cn(
                    'relative flex min-h-10 items-center rounded-lg py-2 text-sm transition-colors duration-150',
                    sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                    active
                      ? 'bg-secondary font-medium text-secondary-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
                      : 'font-normal text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 transition-transform duration-150',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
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
                  aria-label={sidebarCollapsed ? label : undefined}
                  aria-current={active ? 'page' : undefined}
                  title={sidebarCollapsed ? label : undefined}
                  className={cn(
                    'relative flex min-h-10 items-center rounded-lg py-2 text-sm transition-colors duration-150',
                    sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                    active
                      ? 'bg-secondary font-medium text-secondary-foreground before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-primary'
                      : 'font-normal text-muted-foreground hover:bg-surface-subtle hover:text-foreground',
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      'h-4 w-4 shrink-0 transition-transform duration-150',
                      active ? 'text-primary' : 'text-muted-foreground',
                    )}
                  />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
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
            title={sidebarCollapsed ? accountTitle : undefined}
            className={cn(
              'flex min-h-11 items-center rounded-lg py-2 transition-colors duration-150',
              sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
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
            {!sidebarCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium leading-tight">
                  {accountTitle}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {accountSubtitle}
                </span>
              </span>
            )}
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
            <ThemeQuickSwitcher className="h-10 w-10" />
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
            <Button
              asChild
              size="icon"
              variant={pathname === '/family' ? 'secondary' : 'ghost'}
              aria-label="Família"
              title="Família"
              className="h-10 w-10 rounded-lg"
            >
              <Link href="/family" aria-current={pathname === '/family' ? 'page' : undefined}>
                <Users aria-hidden="true" className="h-4 w-4" />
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
                'relative flex min-h-[52px] min-w-0 flex-col gap-0.5 rounded-lg px-1 py-1.5 text-[11px] hover:bg-transparent',
                active
                  ? 'font-semibold text-primary hover:text-primary after:absolute after:bottom-1 after:h-1 after:w-4 after:rounded-full after:bg-primary'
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
                    'h-[18px] w-[18px] shrink-0 transition-transform duration-150',
                    active ? 'scale-105 text-primary' : 'text-muted-foreground',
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
        <div key={pathname} className="animate-page-enter">
          {children}
        </div>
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
