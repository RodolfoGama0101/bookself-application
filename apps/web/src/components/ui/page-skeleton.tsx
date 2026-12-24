import bookselfIcon from '@/app/icon.png';
import { Card, CardContent } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { normalizeWebPathname } from '@/lib/auth-routing';
import { cn } from '@/lib/utils';

export type PageSkeletonVariant =
  | 'shell'
  | 'books'
  | 'media'
  | 'bible'
  | 'reading'
  | 'collections'
  | 'family'
  | 'account'
  | 'vitrine'
  | 'login'
  | 'document';

export interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  label?: string;
  className?: string;
}

const ROUTE_VARIANT_MAP: Record<string, PageSkeletonVariant> = {
  '/': 'shell',
  '/books': 'books',
  '/media': 'media',
  '/bible': 'bible',
  '/reading': 'reading',
  '/collections': 'collections',
  '/family': 'family',
  '/account': 'account',
  '/vitrine': 'vitrine',
  '/login': 'login',
  '/privacidade': 'document',
  '/termos': 'document',
};

export function resolvePageSkeletonVariant(
  pathname: string | null | undefined,
): PageSkeletonVariant {
  const normalized = normalizeWebPathname(pathname);
  return ROUTE_VARIANT_MAP[normalized] ?? 'shell';
}

export function PageHeaderSkeleton({
  hasAction = false,
  className,
}: Readonly<{ hasAction?: boolean; className?: string }>) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-b border-border/80 pb-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="min-w-0 space-y-2">
        <Skeleton className="h-7 w-40 rounded-lg sm:h-8 sm:w-48" />
        <Skeleton className="h-4 w-72 max-w-full rounded-md" />
      </div>
      {hasAction ? (
        <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
          <Skeleton className="h-9 w-32 rounded-lg" />
        </div>
      ) : null}
    </div>
  );
}

export function BookCardSkeleton({ compact = false }: Readonly<{ compact?: boolean }>) {
  return (
    <Card aria-hidden="true">
      <CardContent className="space-y-4 p-4 sm:p-5">
        <div className="flex gap-4">
          <Skeleton
            className={cn(
              'shrink-0 rounded-lg',
              compact ? 'h-[84px] w-[56px]' : 'h-[114px] w-[76px]',
            )}
          />
          <div className="min-w-0 flex-1 space-y-2.5 pt-0.5">
            <Skeleton className="h-4 w-3/4 rounded-md" />
            <Skeleton className="h-3.5 w-1/2 rounded-md" />
            <div className="space-y-1.5 pt-1">
              <Skeleton className="h-2 w-full rounded-full" />
              <Skeleton className="h-3 w-24 rounded-md" />
            </div>
            <div className="flex gap-2 pt-0.5">
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-5 w-14 rounded-full" />
            </div>
          </div>
        </div>
        {!compact ? (
          <div className="flex items-center gap-2 pt-1">
            <Skeleton className="h-9 flex-1 rounded-lg" />
            <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function MediaCardSkeleton() {
  return (
    <Card aria-hidden="true">
      <CardContent className="flex h-full gap-4 p-4">
        <Skeleton className="h-[120px] w-[80px] shrink-0 rounded-lg" />
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-3.5 w-10 rounded-md" />
            </div>
            <Skeleton className="h-4 w-4/5 rounded-md" />
            <Skeleton className="h-3.5 w-1/2 rounded-md" />
          </div>
          <div className="flex gap-2">
            <Skeleton className="h-9 flex-1 rounded-lg" />
            <Skeleton className="h-9 w-20 shrink-0 rounded-lg" />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function BibleSplitSkeleton() {
  return (
    <div className="space-y-5" aria-hidden="true">
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <Skeleton className="h-5 w-44 rounded-md" />
              <Skeleton className="h-3.5 w-56 max-w-full rounded-md" />
            </div>
            <Skeleton className="h-7 w-16 rounded-full" />
          </div>
          <Skeleton className="h-2.5 w-full rounded-full" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="space-y-1.5 rounded-lg border border-border/70 p-3">
                <Skeleton className="h-3 w-16 rounded-md" />
                <Skeleton className="h-5 w-12 rounded-md" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-4">
          <CardContent className="space-y-2.5 p-4">
            <Skeleton className="h-9 w-full rounded-lg" />
            <div className="space-y-1.5 pt-1">
              {Array.from({ length: 7 }, (_, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 rounded-lg px-2 py-2"
                >
                  <Skeleton className="h-4 w-28 rounded-md" />
                  <Skeleton className="h-3.5 w-10 rounded-md" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card className="lg:col-span-8">
          <CardContent className="space-y-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-5 w-36 rounded-md" />
              <Skeleton className="h-8 w-28 rounded-lg" />
            </div>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-8">
              {Array.from({ length: 24 }, (_, idx) => (
                <Skeleton key={idx} className="h-10 w-full rounded-lg" />
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function CollectionsSplitSkeleton() {
  return (
    <div className="grid gap-5 lg:grid-cols-[276px_minmax(0,1fr)]" aria-hidden="true">
      <div className="space-y-3">
        <div className="space-y-2.5">
          <Skeleton className="h-9 w-full rounded-lg" />
          <Skeleton className="h-10 w-full rounded-lg" />
          <div className="flex flex-wrap gap-1.5">
            <Skeleton className="h-8 w-16 rounded-lg" />
            <Skeleton className="h-8 w-16 rounded-lg" />
            <Skeleton className="h-8 w-16 rounded-lg" />
            <Skeleton className="h-8 w-16 rounded-lg" />
          </div>
        </div>
        {Array.from({ length: 2 }, (_, idx) => (
          <Card key={idx}>
            <CardContent className="flex gap-3 p-3.5">
              <Skeleton className="h-14 w-14 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2 py-0.5">
                <Skeleton className="h-4 w-3/4 rounded-md" />
                <Skeleton className="h-3 w-1/2 rounded-md" />
                <Skeleton className="h-3 w-20 rounded-md" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className="min-w-0 space-y-4">
        <Card>
          <CardContent className="space-y-5 p-5 sm:p-6">
            <div className="flex items-start gap-4">
              <Skeleton className="h-20 w-20 shrink-0 rounded-xl" />
              <div className="min-w-0 flex-1 space-y-2 pt-1">
                <Skeleton className="h-6 w-48 max-w-full rounded-md" />
                <Skeleton className="h-4 w-64 max-w-full rounded-md" />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-4">
              <div className="flex gap-2">
                <Skeleton className="h-9 w-28 rounded-lg" />
                <Skeleton className="h-9 w-20 rounded-lg" />
              </div>
              <Skeleton className="h-9 w-9 rounded-lg" />
            </div>
            <div className="grid grid-cols-1 divide-y divide-border rounded-xl border border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              {Array.from({ length: 3 }, (_, idx) => (
                <div key={idx} className="space-y-2 p-4">
                  <Skeleton className="h-3 w-14 rounded-md" />
                  <Skeleton className="h-7 w-12 rounded-md" />
                  <Skeleton className="h-3 w-24 rounded-md" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3 p-5">
            {Array.from({ length: 2 }, (_, idx) => (
              <div
                key={idx}
                className="flex items-center gap-3.5 rounded-xl border border-border/70 p-3.5"
              >
                <Skeleton className="h-16 w-11 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3 rounded-md" />
                  <Skeleton className="h-3 w-1/3 rounded-md" />
                </div>
                <Skeleton className="h-8 w-16 shrink-0 rounded-lg" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export function FamilyMemberListSkeleton({ count = 2 }: Readonly<{ count?: number }>) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <Card key={idx}>
          <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <Skeleton className="h-10 w-10 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-32 rounded-md" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                </div>
                <Skeleton className="h-3 w-52 max-w-full rounded-md" />
                <Skeleton className="h-3 w-44 max-w-full rounded-md" />
              </div>
            </div>
            <div className="flex items-center gap-2 sm:shrink-0">
              <Skeleton className="h-9 w-32 rounded-lg" />
              <Skeleton className="h-9 w-9 rounded-lg" />
              <Skeleton className="h-9 w-9 rounded-lg" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function FamilyInvitesSkeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: 2 }, (_, idx) => (
        <Card key={idx}>
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <Skeleton className="h-4 w-36 rounded-md" />
                <Skeleton className="h-5 w-20 rounded-full" />
              </div>
              <Skeleton className="h-3 w-48 max-w-full rounded-md" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-24 rounded-lg" />
              <Skeleton className="h-9 w-20 rounded-lg" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function AccountProfileFormSkeleton() {
  return (
    <div className="divide-y divide-border/80" aria-hidden="true">
      {Array.from({ length: 4 }, (_, idx) => (
        <div
          key={idx}
          className="grid gap-2.5 py-5 first:pt-1 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start sm:gap-6"
        >
          <div className="space-y-1.5">
            <Skeleton className="h-4 w-28 rounded-md" />
            <Skeleton className="h-3 w-44 max-w-full rounded-md" />
          </div>
          <Skeleton className="h-10 w-full max-w-md rounded-lg" />
        </div>
      ))}
    </div>
  );
}

export function ReadingSessionsSkeleton({ count = 3 }: Readonly<{ count?: number }>) {
  return (
    <div className="divide-y divide-border/70" aria-hidden="true">
      {Array.from({ length: count }, (_, idx) => (
        <div
          key={idx}
          className="flex items-center justify-between gap-4 py-3.5 first:pt-0 last:pb-0"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Skeleton className="h-9 w-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-48 max-w-full rounded-md" />
              <Skeleton className="h-3 w-36 max-w-full rounded-md" />
            </div>
          </div>
          <Skeleton className="h-6 w-16 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton({
  variant = 'shell',
  label = 'Carregando conteúdo…',
  className,
}: Readonly<PageSkeletonProps>) {
  if (variant === 'login') {
    return (
      <div
        className={cn(
          'flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10 text-foreground',
          className,
        )}
        aria-busy="true"
      >
        <p role="status" aria-live="polite" className="sr-only">
          {label}
        </p>
        <div className="w-full max-w-[400px] space-y-6">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex items-center gap-2.5">
              <img
                src={bookselfIcon.src}
                alt=""
                width={32}
                height={32}
                className="rounded-lg border border-border/60"
              />
              <span className="text-base font-semibold tracking-tight text-foreground">
                Bookself
              </span>
            </div>
          </div>

          <Card className="p-6" aria-hidden="true">
            <div className="space-y-5">
              <div className="space-y-2">
                <Skeleton className="h-6 w-36 rounded-md" />
                <Skeleton className="h-4 w-56 max-w-full rounded-md" />
              </div>
              <Skeleton className="h-11 w-full rounded-lg" />
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-16 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-16 rounded-md" />
                  <Skeleton className="h-10 w-full rounded-lg" />
                </div>
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
              <div className="flex items-center gap-3 py-1">
                <Skeleton className="h-px flex-1 rounded-none" />
                <Skeleton className="h-3 w-8 rounded-md" />
                <Skeleton className="h-px flex-1 rounded-none" />
              </div>
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className={cn('space-y-6', className)} aria-busy="true">
      <p role="status" aria-live="polite" className="sr-only">
        {label}
      </p>

      {variant !== 'vitrine' ? (
        <PageHeaderSkeleton
          hasAction={
            variant === 'books' ||
            variant === 'media' ||
            variant === 'bible' ||
            variant === 'collections' ||
            variant === 'family' ||
            variant === 'reading'
          }
        />
      ) : null}

      {variant === 'shell' ? (
        <div className="space-y-6" aria-hidden="true">
          <Card className="overflow-hidden">
            <div className="grid grid-cols-2 sm:grid-cols-4">
              {Array.from({ length: 4 }, (_, idx) => (
                <div
                  key={idx}
                  className={cn(
                    'space-y-2 p-4',
                    idx % 2 === 1 && 'border-l border-border',
                    idx >= 2 && 'border-t border-border sm:border-t-0',
                    idx >= 1 && 'sm:border-l sm:border-border',
                  )}
                >
                  <Skeleton className="h-3.5 w-14 rounded-md" />
                  <Skeleton className="h-7 w-16 rounded-md" />
                  <Skeleton className="h-3 w-20 rounded-md" />
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <Skeleton className="h-5 w-40 rounded-md" />
                  <Skeleton className="h-3.5 w-52 max-w-full rounded-md" />
                </div>
                <Skeleton className="h-6 w-14 rounded-full" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
              <div className="flex flex-wrap gap-2 pt-1">
                <Skeleton className="h-9 w-36 rounded-lg" />
                <Skeleton className="h-9 w-28 rounded-lg" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-36 rounded-md" />
                <Skeleton className="h-4 w-16 rounded-md" />
              </div>
              <div className="divide-y divide-border/80">
                {Array.from({ length: 2 }, (_, idx) => (
                  <div key={idx} className="flex items-center gap-3.5 py-3 first:pt-0 last:pb-0">
                    <Skeleton className="h-[78px] w-[52px] shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-4 w-48 max-w-full rounded-md" />
                      <Skeleton className="h-3 w-28 rounded-md" />
                      <Skeleton className="h-1.5 w-full max-w-xs rounded-full" />
                    </div>
                    <Skeleton className="hidden h-8 w-20 shrink-0 rounded-lg sm:block" />
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {variant === 'books' ? (
        <div className="space-y-4" aria-hidden="true">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Skeleton className="h-10 w-full rounded-lg sm:flex-1" />
            <div className="flex gap-2">
              <Skeleton className="h-10 w-28 rounded-lg" />
              <Skeleton className="h-10 w-20 rounded-lg" />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, idx) => (
              <BookCardSkeleton key={idx} />
            ))}
          </div>
        </div>
      ) : null}

      {variant === 'media' ? (
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-10 w-64 max-w-full rounded-lg" />
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, idx) => (
              <MediaCardSkeleton key={idx} />
            ))}
          </div>
        </div>
      ) : null}

      {variant === 'bible' ? <BibleSplitSkeleton /> : null}

      {variant === 'reading' ? (
        <div className="space-y-5" aria-hidden="true">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, idx) => (
              <Card key={idx}>
                <CardContent className="space-y-2 p-4">
                  <Skeleton className="h-3.5 w-24 rounded-md" />
                  <Skeleton className="h-7 w-16 rounded-md" />
                  <Skeleton className="h-3 w-28 rounded-md" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-44 rounded-md" />
                <Skeleton className="h-8 w-24 rounded-lg" />
              </div>
              <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
                {Array.from({ length: 28 }, (_, idx) => (
                  <Skeleton key={idx} className="aspect-square w-full rounded-sm" />
                ))}
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="space-y-4 p-5">
              <Skeleton className="h-5 w-36 rounded-md" />
              <ReadingSessionsSkeleton count={3} />
            </CardContent>
          </Card>
        </div>
      ) : null}

      {variant === 'collections' ? <CollectionsSplitSkeleton /> : null}

      {variant === 'family' ? (
        <div className="space-y-4" aria-hidden="true">
          <Skeleton className="h-10 w-56 max-w-full rounded-lg" />
          <FamilyMemberListSkeleton count={2} />
        </div>
      ) : null}

      {variant === 'account' ? (
        <div className="space-y-5" aria-hidden="true">
          <Card>
            <CardContent className="flex items-center gap-3.5 p-4">
              <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-40 rounded-md" />
                <Skeleton className="h-3 w-56 max-w-full rounded-md" />
              </div>
            </CardContent>
          </Card>
          <Skeleton className="h-10 w-full rounded-lg" />
          <AccountProfileFormSkeleton />
        </div>
      ) : null}

      {variant === 'vitrine' ? (
        <div className="space-y-6" aria-hidden="true">
          <Card>
            <CardContent className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center">
              <Skeleton className="h-28 w-28 shrink-0 rounded-xl sm:h-36 sm:w-36" />
              <div className="min-w-0 flex-1 space-y-3">
                <Skeleton className="h-5 w-24 rounded-full" />
                <Skeleton className="h-7 w-64 max-w-full rounded-md" />
                <Skeleton className="h-4 w-full max-w-lg rounded-md" />
                <Skeleton className="h-3.5 w-44 rounded-md" />
              </div>
            </CardContent>
          </Card>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-20 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {Array.from({ length: 4 }, (_, idx) => (
              <Card key={idx}>
                <CardContent className="flex gap-3.5 p-4">
                  <Skeleton className="h-24 w-16 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2 py-0.5">
                    <Skeleton className="h-4 w-3/4 rounded-md" />
                    <Skeleton className="h-3.5 w-1/2 rounded-md" />
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}

      {variant === 'document' ? (
        <div className="space-y-6" aria-hidden="true">
          <Card>
            <CardContent className="space-y-4 p-6">
              <Skeleton className="h-5 w-48 rounded-md" />
              <div className="space-y-2.5">
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-11/12 rounded-md" />
                <Skeleton className="h-4 w-4/5 rounded-md" />
              </div>
              <Skeleton className="h-5 w-40 rounded-md pt-2" />
              <div className="space-y-2.5">
                <Skeleton className="h-4 w-full rounded-md" />
                <Skeleton className="h-4 w-10/12 rounded-md" />
                <Skeleton className="h-4 w-9/12 rounded-md" />
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

export interface AppShellSkeletonProps {
  variant?: PageSkeletonVariant;
  label?: string;
}

export function AppShellSkeleton({
  variant = 'shell',
  label = 'Carregando a biblioteca…',
}: Readonly<AppShellSkeletonProps>) {
  return (
    <div className="min-h-screen bg-background text-foreground lg:pl-[224px]">
      <aside
        aria-hidden="true"
        className="hidden border-r border-border bg-background px-3 py-4 lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-[224px] lg:flex-col lg:justify-between"
      >
        <div>
          <div className="flex items-center justify-between gap-1 px-2 py-1.5">
            <div className="flex items-center gap-2">
              <img
                src={bookselfIcon.src}
                alt=""
                width={28}
                height={28}
                className="shrink-0 rounded-lg border border-border/60"
              />
              <span className="truncate text-base font-semibold tracking-tight text-foreground">
                Bookself
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Skeleton className="h-8 w-8 rounded-lg" />
              <Skeleton className="h-8 w-8 rounded-lg" />
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-1.5 px-1">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="flex h-10 items-center gap-2.5 rounded-lg px-2">
                <Skeleton className="h-4 w-4 shrink-0 rounded-md" />
                <Skeleton className="h-3.5 w-20 rounded-md" />
              </div>
            ))}
          </div>

          <Separator className="my-4 bg-border/80" />

          <div className="flex flex-col gap-1.5 px-1">
            {Array.from({ length: 3 }, (_, idx) => (
              <div key={idx} className="flex h-10 items-center gap-2.5 rounded-lg px-2">
                <Skeleton className="h-4 w-4 shrink-0 rounded-md" />
                <Skeleton className="h-3.5 w-24 rounded-md" />
              </div>
            ))}
          </div>
        </div>

        <div>
          <Separator className="mb-3 bg-border/80" />
          <div className="flex min-h-11 items-center gap-2.5 rounded-lg px-2.5 py-2">
            <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-24 rounded-md" />
              <Skeleton className="h-2.5 w-14 rounded-md" />
            </div>
          </div>
        </div>
      </aside>

      <header
        aria-hidden="true"
        className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-sm lg:hidden"
      >
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2">
            <img
              src={bookselfIcon.src}
              alt=""
              width={28}
              height={28}
              className="shrink-0 rounded-lg border border-border/60"
            />
            <span className="text-base font-semibold tracking-tight text-foreground">Bookself</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="h-9 w-9 rounded-lg" />
            <Skeleton className="h-9 w-9 rounded-lg" />
          </div>
        </div>
      </header>

      <nav
        aria-hidden="true"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-card/95 px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-sm lg:hidden"
      >
        {Array.from({ length: 5 }, (_, idx) => (
          <div key={idx} className="flex min-h-[44px] flex-col items-center justify-center gap-1.5">
            <Skeleton className="h-4 w-4 rounded-md" />
            <Skeleton className="h-2.5 w-10 rounded-sm" />
          </div>
        ))}
      </nav>

      <main className="mx-auto max-w-4xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8 lg:px-8 lg:pb-12">
        <PageSkeleton variant={variant} label={label} />
      </main>
    </div>
  );
}
