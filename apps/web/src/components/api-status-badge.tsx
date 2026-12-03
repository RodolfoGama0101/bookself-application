'use client';

import { Badge } from '@/components/ui/badge';
import { useBookself } from '@/lib/bookself-provider';

export function ApiStatusBadge() {
  const { apiOnline } = useBookself();

  if (apiOnline === true) {
    return (
      <Badge variant="success" className="h-9 px-3" title="Conectado à API Go">
        <span className="h-1.5 w-1.5 rounded-full bg-success" />
        <span>Online</span>
      </Badge>
    );
  }

  if (apiOnline === false) {
    return (
      <Badge variant="muted" className="h-9 px-3" title="Usando armazenamento local offline">
        <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground" />
        <span>Offline</span>
      </Badge>
    );
  }

  return (
    <Badge variant="info" className="h-9 px-3" title="Verificando conexão com a API Go">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-info" />
      <span className="hidden sm:inline">Sincronizando</span>
    </Badge>
  );
}
