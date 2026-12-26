import type { Metadata } from 'next';
import { CollectionsPageClient } from '@/components/collections/collections-page-client';

export const metadata: Metadata = {
  title: 'Coleções',
  robots: { index: false, follow: false },
};

export default function CollectionsPage() {
  return <CollectionsPageClient />;
}
