import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VitrineShowcaseClient } from '@/components/collections/vitrine-showcase-client';
import { PageSkeleton } from '@/components/ui/page-skeleton';

export const metadata: Metadata = {
  title: 'Vitrine de Coleção',
  description: 'Visualização pública somente leitura de uma coleção compartilhada no Bookself.',
};

export default function VitrinePage() {
  return (
    <Suspense fallback={<PageSkeleton variant="vitrine" label="Carregando vitrine…" />}>
      <VitrineShowcaseClient />
    </Suspense>
  );
}
