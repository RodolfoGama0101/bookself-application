import type { Metadata } from 'next';
import { AccountPageClient } from '@/components/account/account-page-client';

export const metadata: Metadata = {
  title: 'Conta e Preferências',
  robots: { index: false, follow: false },
};

export default function AccountPage() {
  return <AccountPageClient />;
}
