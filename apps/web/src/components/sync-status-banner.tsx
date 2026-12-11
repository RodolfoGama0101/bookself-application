'use client';

import { RefreshCw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useAuth } from '@/lib/auth-provider';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

export function SyncStatusBanner() {
  const { reauthenticateExpiredSession } = useAuth();
  const {
    authState,
    syncSummary,
    pendingOperations,
    syncingQueue,
    syncNow,
    retryOperation,
    discardOperation,
  } = useBookself();

  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const needsAttention =
    authState === 'expired' ||
    syncSummary.conflictCount > 0 ||
    syncSummary.failedCount > 0 ||
    syncSummary.pendingCount > 0 ||
    syncSummary.code === 'partial_error';

  if (!needsAttention) return null;

  const isCritical =
    authState === 'expired' || syncSummary.conflictCount > 0 || syncSummary.failedCount > 0;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <Alert
        tone={isCritical ? 'error' : 'warning'}
        showIcon={false}
        aria-live={isCritical ? 'assertive' : 'polite'}
        className="mb-6 rounded-2xl shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{syncSummary.label}</p>
            <p className="mt-0.5 opacity-90">{syncSummary.detail}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {authState === 'expired' ? (
              <Button
                type="button"
                size="sm"
                variant="default"
                onClick={() => void reauthenticateExpiredSession()}
              >
                Entrar novamente
              </Button>
            ) : null}

            {authState !== 'expired' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={syncingQueue}
                onClick={() => void syncNow()}
                className="border-current/25 bg-card/90 text-foreground hover:bg-card"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', syncingQueue && 'animate-spin')} />
                <span>{syncingQueue ? 'Sincronizando…' : 'Sincronizar agora'}</span>
              </Button>
            ) : null}

            {pendingOperations.length > 0 ? (
              <CollapsibleTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-current hover:bg-black/5 dark:hover:bg-white/10"
                >
                  {expanded ? 'Ocultar fila' : `Ver fila (${pendingOperations.length})`}
                </Button>
              </CollapsibleTrigger>
            ) : null}
          </div>
        </div>

        {pendingOperations.length > 0 ? (
          <CollapsibleContent asChild>
            <ul className="mt-3 space-y-2 border-t border-current/20 pt-3">
              {pendingOperations.map((op) => {
                const isBusy = busyId === op.id;
                return (
                  <li
                    key={op.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-card/95 px-3 py-2 text-card-foreground"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{op.label}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {op.lastError ?? 'Aguardando conexão com a API para envio.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {op.status === 'conflict' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setBusyId(op.id);
                            void retryOperation(op.id, { regenerateIdempotencyKey: true }).finally(
                              () => setBusyId(null),
                            );
                          }}
                        >
                          Reenviar
                        </Button>
                      ) : op.status === 'failed' && op.recoverable ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setBusyId(op.id);
                            void retryOperation(op.id).finally(() => setBusyId(null));
                          }}
                        >
                          Tentar novamente
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isBusy}
                        onClick={() => {
                          setBusyId(op.id);
                          void discardOperation(op.id).finally(() => setBusyId(null));
                        }}
                        className="text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Descartar</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </CollapsibleContent>
        ) : null}
      </Alert>
    </Collapsible>
  );
}
