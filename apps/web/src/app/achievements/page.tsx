import type { Metadata } from 'next';
import { AchievementsPageClient } from '@/components/achievements/achievements-page-client';

export const metadata: Metadata = {
  title: 'Conquistas',
};

export default function AchievementsPage() {
  return <AchievementsPageClient />;
}
