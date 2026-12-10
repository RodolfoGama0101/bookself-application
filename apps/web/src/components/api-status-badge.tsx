'use client';

import type { OverallSyncTone, QueryDomain } from '@bookself/shared';
import { RefreshCw, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, type BadgeProps } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useBookself } from '@/lib/bookself-provider';
import { cn } from '@/lib/utils';

const BADGE_VARIANT_BY_TONE: Record<OverallSyncTone, BadgeProps['variant']> = {
  muted: 'muted',
  info: 'info',
  success: 'success',
  warning: 'warning',
  destructive: 'destructive',
};

const DOT_BY_TONE: Record<OverallSyncTone, string> = {
  muted: 'bg-muted-foreground',
  info: 'bg-info animate-pulse',
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
};

const QUERY_LABELS: Record<QueryDomain, string> = {
  summary: 'Resumo',
  recentBooks: 'Lendo agora',
  plans: 'Planos',
  activity: 'Atividade',
  books: 'Livros',
  media: 'Mídias',
  collections: 'Estantes',
  reading: 'Leituras',
};

export function ApiStatusBadge() {
  const {
    syncMode,
    connectivity,
    authState,
    queries,
    syncSummary,
    pendingOperations,
    syncingQueue,
    syncNow,
    retryOperation,
    discardOperation,
  } = useBookself();

  const [open, setOpen] = useState(false);
  const [busyOpId, setBusyOpId] = useState<string | null>(null);
  const connectivityLabel =
    syncMode === 'demo'
      ? 'Modo local'
      : connectivity === 'online'
        ? 'API acessível'
        : connectivity === 'offline'
          ? 'Sem conexão'
          : 'Verificando…';

  const authLabel =
    authState === 'local'
      ? 'Demonstração'
      : authState === 'authenticated'
        ? 'Autenticada'
        : authState === 'expired'
          ? 'Expirada / recusada'
          : 'Verificando…';

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="bare"
          className="shrink-0 rounded-full"
          aria-label={`Status de sincronização: ${syncSummary.label}`}
          title={syncSummary.detail}
        >
          <Badge variant={BADGE_VARIANT_BY_TONE[syncSummary.tone]} className="h-9 px-3">
            <span className={cn('h-1.5 w-1.5 rounded-full', DOT_BY_TONE[syncSummary.tone])} />
            <span className="hidden sm:inline">{syncSummary.label}</span>
          </Badge>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Detalhes de sincronização">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-foreground">{syncSummary.label}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{syncSummary.detail}</p>
          </div>
          <PopoverClose asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Fechar painel de sincronização"
              className="h-8 w-8 shrink-0"
            >
              <X aria-hidden="true" className="h-4 w-4" />
            </Button>
          </PopoverClose>
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-border/80 bg-muted/40 p-2.5 text-xs">
          <div>
            <dt className="text-[11px] text-muted-foreground">Conectividade</dt>
            <dd className="font-medium text-foreground">{connectivityLabel}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-muted-foreground">Sessão</dt>
            <dd
              className={cn(
                'font-medium',
                authState === 'expired' ? 'text-destructive' : 'text-foreground',
              )}
            >
              {authLabel}
            </dd>
          </div>
        </dl>

        {syncMode === 'remote' ? (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Consultas
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={syncingQueue || connectivity === 'checking'}
                onClick={() => void syncNow()}
                className="h-7 px-2 text-xs"
              >
                <RefreshCw className={cn('h-3 w-3', syncingQueue && 'animate-spin')} />
                <span>Sincronizar</span>
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(Object.keys(QUERY_LABELS) as QueryDomain[]).map((domain) => {
                const q = queries[domain];
                const variant: BadgeProps['variant'] =
                  q.status === 'error'
                    ? 'destructive'
                    : q.status === 'ready'
                      ? 'success'
                      : q.status === 'loading'
                        ? 'info'
                        : 'muted';
                return (
                  <Badge key={domain} variant={variant} className="text-[11px]">
                    {QUERY_LABELS[domain]}
                    {q.status === 'error' ? ' (falha)' : q.fromCache ? ' (cache)' : ''}
                  </Badge>
                );
              })}
            </div>
          </div>
        ) : null}

        {authState === 'expired' ? (
          <div className="mt-3">
            <Button asChild size="sm" className={'w-full'}>
              <Link href="/login" onClick={() => setOpen(false)}>
                Entrar novamente
              </Link>
            </Button>
          </div>
        ) : null}

        {pendingOperations.length > 0 ? (
          <div className="mt-3 space-y-2 border-t border-border/80 pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Fila de alterações ({pendingOperations.length})
            </p>
            <div className="max-h-52 space-y-2 overflow-y-auto pr-0.5">
              {pendingOperations.map((op) => {
                const isBusy = busyOpId === op.id;
                return (
                  <div
                    key={op.id}
                    className="rounded-xl border border-border/80 bg-muted/30 p-2.5 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-foreground">{op.label}</p>
                      <Badge
                        variant={
                          op.status === 'conflict' || op.status === 'failed'
                            ? 'destructive'
                            : op.status === 'syncing'
                              ? 'info'
                              : 'warning'
                        }
                        className="shrink-0 text-[10px]"
                      >
                        {op.status === 'conflict'
                          ? 'Conflito'
                          : op.status === 'failed'
                            ? 'Falha'
                            : op.status === 'syncing'
                              ? 'Enviando'
                              : 'Pendente'}
                      </Badge>
                    </div>
                    {op.lastError ? (
                      <p className="mt-1 text-[11px] text-destructive">{op.lastError}</p>
                    ) : null}
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {op.status === 'conflict' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setBusyOpId(op.id);
                            void retryOperation(op.id, {
                              regenerateIdempotencyKey: true,
                            }).finally(() => setBusyOpId(null));
                          }}
                          className="h-7 px-2 text-[11px]"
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
                            setBusyOpId(op.id);
                            void retryOperation(op.id).finally(() => setBusyOpId(null));
                          }}
                          className="h-7 px-2 text-[11px]"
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
                          setBusyOpId(op.id);
                          void discardOperation(op.id).finally(() => setBusyOpId(null));
                        }}
                        className="h-7 px-2 text-[11px] text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Descartar</span>
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
