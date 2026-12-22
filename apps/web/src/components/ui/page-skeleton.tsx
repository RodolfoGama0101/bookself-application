import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

export type PageSkeletonVariant = 'shell' | 'books' | 'media' | 'bible' | 'reading';

export interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
  label?: string;
}

export function PageSkeleton({
  variant = 'shell',
  label = 'Carregando conteúdo…',
}: Readonly<PageSkeletonProps>) {
  return (
    <div className="space-y-6" aria-busy="true">
      <p role="status" aria-live="polite" className="sr-only">
        {label}
      </p>

      <div className="space-y-2">
        <Skeleton className="h-7 w-40" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>

      {variant === 'shell' ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {Array.from({ length: 3 }, (_, idx) => (
              <Card key={idx}>
                <CardContent className="space-y-3 p-5">
                  <Skeleton className="h-3.5 w-20" />
                  <Skeleton className="h-8 w-16" />
                  <Skeleton className="h-2 w-full rounded-full" />
                </CardContent>
              </Card>
            ))}
          </div>
          <Card>
            <CardContent className="space-y-4 p-5">
              <Skeleton className="h-5 w-36" />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {Array.from({ length: 2 }, (_, idx) => (
                  <div key={idx} className="flex gap-3">
                    <Skeleton className="h-[78px] w-[52px] shrink-0 rounded-lg" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-4 w-3/4" />
                      <Skeleton className="h-3.5 w-1/2" />
                      <Skeleton className="h-2 w-full rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </>
      ) : null}

      {variant === 'books' ? (
        <>
          <Skeleton className="h-10 w-full rounded-lg" />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, idx) => (
              <Card key={idx}>
                <CardContent className="flex gap-4 p-4">
                  <Skeleton className="h-[114px] w-[76px] shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-2 w-full rounded-full" />
                    <div className="flex gap-2 pt-1">
                      <Skeleton className="h-6 w-16 rounded-md" />
                      <Skeleton className="h-6 w-20 rounded-md" />
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      {variant === 'media' ? (
        <>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-24 rounded-lg" />
            <Skeleton className="h-9 w-24 rounded-lg" />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }, (_, idx) => (
              <Card key={idx}>
                <CardContent className="flex gap-4 p-4">
                  <Skeleton className="h-[120px] w-[80px] shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <Skeleton className="h-3.5 w-20" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-8 w-28 rounded-lg pt-1" />
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      {variant === 'bible' ? (
        <>
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-4">
                <Skeleton className="h-5 w-40" />
                <Skeleton className="h-6 w-16 rounded-md" />
              </div>
              <Skeleton className="h-2.5 w-full rounded-full" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {Array.from({ length: 4 }, (_, idx) => (
                  <Skeleton key={idx} className="h-14 w-full rounded-lg" />
                ))}
              </div>
            </CardContent>
          </Card>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, idx) => (
              <Skeleton key={idx} className="h-16 w-full rounded-xl" />
            ))}
          </div>
        </>
      ) : null}

      {variant === 'reading' ? (
        <>
          <div className="flex gap-2">
            <Skeleton className="h-9 w-28 rounded-lg" />
            <Skeleton className="h-9 w-28 rounded-lg" />
          </div>
          <Card>
            <CardContent className="space-y-3 p-6">
              <Skeleton className="h-6 w-48" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-3/4" />
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  );
}
