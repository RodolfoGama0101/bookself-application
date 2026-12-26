import type { Metadata } from 'next';
import { ReadingPageClient } from '@/components/reading/reading-page-client';

export const metadata: Metadata = {
  title: 'Leitura e Metas',
  robots: { index: false, follow: false },
};

export default function ReadingPage() {
  return <ReadingPageClient />;
}
