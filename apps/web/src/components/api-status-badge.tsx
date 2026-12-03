'use client';

import { Badge } from '@/components/ui/badge';
import { useBookself } from '@/lib/bookself-provider';

export function ApiStatusBadge() {
  const { apiOnline } = useBookself();

  if (apiOnline === true) {
    return <Badge variant="accent">API Go: Online</Badge>;
  }

  if (apiOnline === false) {
    return <Badge variant="outline">Modo Local (Offline)</Badge>;
  }

  return <Badge variant="secondary">Verificando API Go...</Badge>;
}
