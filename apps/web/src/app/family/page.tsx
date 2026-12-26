import type { Metadata } from 'next';
import { FamilyPageClient } from '@/components/family/family-page-client';

export const metadata: Metadata = {
  title: 'Família',
  robots: { index: false, follow: false },
};

export default function FamilyPage() {
  return <FamilyPageClient />;
}
