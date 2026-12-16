import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VitrineShowcaseClient } from '@/components/collections/vitrine-showcase-client';
import { Skeleton } from '@/components/ui/skeleton';

export const metadata: Metadata = {
  title: 'Vitrine de Coleção',
  description: 'Visualização pública somente leitura de uma coleção compartilhada no Bookself.',
};

function VitrineFallback() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-52 w-full rounded-2xl" />
      <div className="grid gap-3 md:grid-cols-2">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-28 w-full rounded-2xl" />
      </div>
    </div>
  );
}

export default function VitrinePage() {
  return (
    <Suspense fallback={<VitrineFallback />}>
      <VitrineShowcaseClient />
    </Suspense>
  );
}
