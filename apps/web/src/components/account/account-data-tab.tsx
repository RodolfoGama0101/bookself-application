'use client';

import type { components } from '@bookself/api-client';
import {
  buildAccountExportFilename,
  buildLibraryExportCsv,
  buildLibraryExportCsvFilename,
  type ConnectivityState,
  extractApiErrorMessage,
  type OfflineQueueOperation,
  type OverallSyncSummary,
  type SessionAuthState,
} from '@bookself/shared';
import { CheckCircle2, Download, FileSpreadsheet, RefreshCw, Trash2 } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { createWebApiClient } from '@/lib/api';
import { cn } from '@/lib/utils';

const LibraryJsonImport = dynamic(
  () => import('@/components/import/library-json-import').then((mod) => mod.LibraryJsonImport),
  {
    ssr: false,
    loading: () => <Skeleton className="h-32 w-full rounded-xl" />,
  },
);

const BookCsvImport = dynamic(
  () => import('@/components/book-csv-import').then((mod) => mod.BookCsvImport),
  {
    ssr: false,
    loading: () => <Skeleton className="h-10 w-48 rounded-lg" />,
  },
);

type AccountExport = components['schemas']['AccountExport'];

function triggerTextDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export interface AccountDataTabProps {
  getToken: (forceRefresh?: boolean) => Promise<string | null>;
  connectivity: ConnectivityState;
  authState: SessionAuthState;
  syncSummary: OverallSyncSummary;
  pendingOperations: OfflineQueueOperation[];
  syncingQueue: boolean;
  onSyncNow: () => Promise<void>;
  onRetryOperation: (id: string, opts?: { regenerateIdempotencyKey?: boolean }) => Promise<void>;
  onDiscardOperation: (id: string) => Promise<void>;
  onReauthenticateExpiredSession: () => Promise<void>;
}

export function AccountDataTab({
  getToken,
  connectivity,
  authState,
  syncSummary,
  pendingOperations,
  syncingQueue,
  onSyncNow,
  onRetryOperation,
  onDiscardOperation,
  onReauthenticateExpiredSession,
}: AccountDataTabProps) {
  const [busyOpId, setBusyOpId] = useState<string | null>(null);
  const [importTab, setImportTab] = useState<'json' | 'csv'>('json');
  const [exportingJson, setExportingJson] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportSummary, setLastExportSummary] = useState<{
    schemaVersion: string;
    counts: AccountExport['counts'];
  } | null>(null);
  const [lastCsvSummary, setLastCsvSummary] = useState<{
    filename: string;
    booksCount: number;
    mediaCount: number;
  } | null>(null);

  const connectivityLabel =
    connectivity === 'online'
      ? 'API acessível'
      : connectivity === 'offline'
        ? 'Sem conexão'
        : 'Verificando…';
  const authLabel =
    authState === 'authenticated'
      ? 'Sessão autenticada'
      : authState === 'expired'
        ? 'Sessão expirada'
        : 'Verificando…';

  async function handleExportJson() {
    setExportError(null);
    setExportingJson(true);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Falha ao exportar os dados da conta.'));
      }
      triggerTextDownload(
        buildAccountExportFilename(),
        JSON.stringify(res.data, null, 2),
        'application/json;charset=utf-8',
      );
      setLastExportSummary({
        schemaVersion: res.data.schemaVersion,
        counts: res.data.counts,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Não foi possível exportar os dados.');
    } finally {
      setExportingJson(false);
    }
  }

  async function handleExportCsv() {
    setExportError(null);
    setExportingCsv(true);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(
          extractApiErrorMessage(res.error, 'Falha ao exportar a biblioteca em CSV.'),
        );
      }
      const filename = buildLibraryExportCsvFilename();
      const csvText = buildLibraryExportCsv({
        books: res.data.books,
        mediaItems: res.data.mediaItems,
      });
      triggerTextDownload(filename, csvText, 'text/csv;charset=utf-8');
      setLastCsvSummary({
        filename,
        booksCount: res.data.books.length,
        mediaCount: res.data.mediaItems.length,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Não foi possível gerar o CSV.');
    } finally {
      setExportingCsv(false);
    }
  }

  return (
    <div className="divide-y divide-border/80">
      <section className="space-y-4 pb-6 pt-1">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">Sincronização na nuvem</h2>
              <Badge
                variant={
                  syncSummary.tone === 'destructive'
                    ? 'destructive'
                    : syncSummary.tone === 'warning'
                      ? 'warning'
                      : syncSummary.tone === 'success'
                        ? 'success'
                        : 'secondary'
                }
              >
                {syncSummary.label}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">{syncSummary.detail}</p>
            <p className="text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{connectivityLabel}</span>
              {' · '}
              <span
                className={cn(
                  'font-medium',
                  authState === 'expired' ? 'text-destructive' : 'text-foreground',
                )}
              >
                {authLabel}
              </span>
            </p>
          </div>

          {authState === 'expired' ? (
            <Button
              type="button"
              size="sm"
              className="w-full shrink-0 sm:w-auto"
              onClick={() => void onReauthenticateExpiredSession()}
            >
              Entrar novamente
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full shrink-0 sm:w-auto"
              disabled={syncingQueue}
              onClick={() => void onSyncNow()}
            >
              <RefreshCw className={cn('h-4 w-4', syncingQueue && 'animate-spin')} />
              <span>{syncingQueue ? 'Sincronizando…' : 'Sincronizar agora'}</span>
            </Button>
          )}
        </div>

        {pendingOperations.length > 0 ? (
          <div className="space-y-2 border-l-2 border-border pl-4">
            <p className="text-xs font-medium text-muted-foreground">
              Fila pendente ({pendingOperations.length})
            </p>
            <ul className="divide-y divide-border/70">
              {pendingOperations.map((op) => {
                const isBusy = busyOpId === op.id;
                return (
                  <li key={op.id} className="space-y-2 py-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-foreground">{op.label}</p>
                      <Badge
                        variant={
                          op.status === 'conflict' || op.status === 'failed'
                            ? 'destructive'
                            : op.status === 'syncing'
                              ? 'secondary'
                              : 'warning'
                        }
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
                      <p className="text-[11px] text-destructive">{op.lastError}</p>
                    ) : null}
                    <div className="flex flex-wrap gap-1.5">
                      {op.status === 'conflict' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => {
                            setBusyOpId(op.id);
                            void onRetryOperation(op.id, {
                              regenerateIdempotencyKey: true,
                            }).finally(() => setBusyOpId(null));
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
                            setBusyOpId(op.id);
                            void onRetryOperation(op.id).finally(() => setBusyOpId(null));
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
                          setBusyOpId(op.id);
                          void onDiscardOperation(op.id).finally(() => setBusyOpId(null));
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
          </div>
        ) : null}
      </section>

      <section className="space-y-4 py-6">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Exportar dados</h2>
          <p className="text-xs text-muted-foreground">
            Baixe uma cópia completa da sua conta ou apenas sua biblioteca em planilha.
          </p>
        </div>

        <div className="divide-y divide-border/70 border-y border-border/70">
          <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">Conta completa (JSON)</p>
              <p className="text-xs text-muted-foreground">
                Inclui livros, mídias, estantes, sessões de leitura e planos bíblicos.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full shrink-0 sm:w-auto"
              disabled={exportingJson}
              onClick={() => void handleExportJson()}
            >
              <Download className="h-4 w-4" />
              <span>{exportingJson ? 'Gerando…' : 'Baixar JSON'}</span>
            </Button>
          </div>

          <div className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-sm font-medium text-foreground">Biblioteca (CSV)</p>
              <p className="text-xs text-muted-foreground">
                Planilha compatível com Excel, Google Sheets e reimportação.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full shrink-0 sm:w-auto"
              disabled={exportingCsv}
              onClick={() => void handleExportCsv()}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>{exportingCsv ? 'Gerando…' : 'Baixar CSV'}</span>
            </Button>
          </div>
        </div>

        {exportError ? <Alert tone="error">{exportError}</Alert> : null}

        {lastExportSummary ? (
          <div className="space-y-1 rounded-lg border border-border/80 bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-muted-foreground">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-success" />
              <span>JSON v{lastExportSummary.schemaVersion} baixado</span>
            </p>
            <p className="font-metric">
              {lastExportSummary.counts.books} livros · {lastExportSummary.counts.mediaItems} mídias
              · {lastExportSummary.counts.collections} estantes ·{' '}
              {lastExportSummary.counts.readingSessions} sessões ·{' '}
              {lastExportSummary.counts.biblePlans} planos.
            </p>
          </div>
        ) : null}

        {lastCsvSummary ? (
          <div className="space-y-1 rounded-lg border border-border/80 bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-muted-foreground">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-success" />
              <span>{lastCsvSummary.filename} baixado</span>
            </p>
            <p className="font-metric">
              {lastCsvSummary.booksCount} livros e {lastCsvSummary.mediaCount} mídias exportados.
            </p>
          </div>
        ) : null}
      </section>

      <section className="space-y-4 pt-6">
        <div className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Importar biblioteca</h2>
          <p className="text-xs text-muted-foreground">
            Cole uma lista em JSON para buscar livros, filmes e séries automaticamente no catálogo,
            ou importe livros por planilha CSV.
          </p>
        </div>
        <Tabs
          value={importTab}
          onValueChange={(next) => setImportTab(next as 'json' | 'csv')}
          className="space-y-4"
        >
          <TabsList>
            <TabsTrigger value="json">Colar JSON</TabsTrigger>
            <TabsTrigger value="csv">Arquivo CSV (livros)</TabsTrigger>
          </TabsList>
          <TabsContent value="json">
            <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <LibraryJsonImport defaultMode="auto" allowModeSwitch />
            </div>
          </TabsContent>
          <TabsContent value="csv">
            <div className="rounded-xl border border-border bg-card p-4 sm:p-5">
              <BookCsvImport embedded />
            </div>
          </TabsContent>
        </Tabs>
      </section>
    </div>
  );
}
