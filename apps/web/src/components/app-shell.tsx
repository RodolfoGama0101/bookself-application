'use client';

import { BookOpen, Clapperboard, LayoutDashboard, Library, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ApiStatusBadge } from '@/components/api-status-badge';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/lib/auth-provider';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  { href: '/', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/bible', label: 'Bíblia', icon: BookOpen },
  { href: '/books', label: 'Livros', icon: Library },
  { href: '/media', label: 'Mídias', icon: Clapperboard },
] as const;

export function AppShell({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const { user, authMode, devUid } = useAuth();

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-primary" />
              <span className="text-lg font-bold tracking-tight">Bookself</span>
              <Badge variant="secondary" className="hidden sm:inline-flex">
                v0.4
              </Badge>
            </Link>

            <nav className="flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
                      active
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <ApiStatusBadge />
            <Link
              href="/login"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                pathname === '/login'
                  ? 'border-primary bg-secondary text-foreground'
                  : 'border-border bg-background text-muted-foreground hover:bg-secondary hover:text-foreground',
              )}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span className="max-w-[140px] truncate">
                {authMode === 'firebase' ? (user?.email ?? user?.uid) : `dev:${devUid}`}
              </span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
