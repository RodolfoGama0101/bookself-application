import type { Metadata } from 'next';
import { BiblePageClient } from '@/components/bible/bible-page-client';

export const metadata: Metadata = {
  title: 'Bíblia',
  robots: { index: false, follow: false },
};

export default function BiblePage() {
  return <BiblePageClient />;
}
