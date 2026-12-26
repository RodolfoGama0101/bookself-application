import type { Metadata } from 'next';
import { MediaPageClient } from '@/components/media/media-page-client';

export const metadata: Metadata = {
  title: 'Mídias',
  robots: { index: false, follow: false },
};

export default function MediaPage() {
  return <MediaPageClient />;
}
