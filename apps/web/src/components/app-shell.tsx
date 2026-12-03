'use client';

import { BookOpen, Clapperboard, LayoutDashboard, Library, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ApiStatusBadge } from '@/components/api-status-badge';
import { ThemeToggle } from '@/components/theme-toggle';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/', label: 'Início', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
] as const;

function BookselfEmblem() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="h-4 w-4 text-primary-foreground"
    >
      <path
        d="M4.5 5.5C4.5 4.95 4.95 4.5 5.5 4.5H10.2C11.19 4.5 12 5.31 12 6.3V19.2C11.35 18.62 10.5 18.3 9.6 18.3H5.5C4.95 18.3 4.5 17.85 4.5 17.3V5.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 5.5C19.5 4.95 19.05 4.5 18.5 4.5H13.8C12.81 4.5 12 5.31 12 6.3V19.2C12.65 18.62 13.5 18.3 14.4 18.3H18.5C19.05 18.3 19.5 17.85 19.5 17.3V5.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M12 6.2V19.2" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export function AppShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const { user, authMode, devUid } = useAuth();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-30 border-b border-border/80 bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex h-full items-center gap-8">
            <Link href="/" className="flex items-center gap-2.5 focus-visible:outline-none">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                <BookselfEmblem />
              </span>
              <span className="text-lg font-bold tracking-tight text-foreground">Bookself</span>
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
                    <Icon className={cn('h-4 w-4', active && 'text-primary')} />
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
              aria-current={pathname === '/login' ? 'page' : undefined}
              className={cn(
                'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors',
                pathname === '/login'
                  ? 'border-primary/40 bg-secondary text-secondary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted/70 hover:text-foreground',
              )}
            >
              <UserCheck className="h-3.5 w-3.5 text-primary" />
              <span className="hidden max-w-[130px] truncate sm:inline">
                {authMode === 'firebase' ? (user?.email ?? user?.uid) : `dev:${devUid}`}
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pb-24 pt-8 sm:px-6 md:pb-14">{children}</main>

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
                  <Icon className="h-4 w-4" />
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
