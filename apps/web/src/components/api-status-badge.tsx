'use client';

import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { createWebApiClient } from '@/lib/api';

type ApiStatus = 'checking' | 'online' | 'offline';

export function ApiStatusBadge() {
  const [status, setStatus] = useState<ApiStatus>('checking');

  useEffect(() => {
    let active = true;
    const client = createWebApiClient();

    client
      .GET('/health')
      .then(({ data }) => {
        if (!active) return;
        setStatus(data?.status === 'ok' ? 'online' : 'offline');
      })
      .catch(() => {
        if (!active) return;
        setStatus('offline');
      });

    return () => {
      active = false;
    };
  }, []);

  if (status === 'online') {
    return <Badge variant="accent">API Go: Online</Badge>;
  }

  if (status === 'offline') {
    return <Badge variant="outline">API Go: Offline (modo local)</Badge>;
  }

  return <Badge variant="secondary">Verificando API Go...</Badge>;
}
