import { getItemSyncBadgeCopy, type ItemSyncState } from '@bookself/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { AlertBanner, Badge, Button, Card } from './ui';
import { useMobileAuth } from '../lib/auth-context';
import { useBookselfMobile } from '../lib/bookself-context';
import { useMobileTheme } from '../lib/theme-provider';

export function MobileItemSyncBadge({ state }: Readonly<{ state: ItemSyncState }>) {
  const copy = getItemSyncBadgeCopy(state);
  if (!copy) return null;
  return <Badge label={copy.label} tone={copy.tone} />;
}

export function SyncStatusCard({ compact = false }: Readonly<{ compact?: boolean }>) {
  const { reauthenticateExpiredSession, exitDemoMode } = useMobileAuth();
  const {
    syncMode,
    connectivity,
    authState,
    syncSummary,
    pendingOperations,
    syncingQueue,
    syncNow,
    retryOperation,
    discardOperation,
  } = useBookselfMobile();
  const { colors } = useMobileTheme();
  const [busyOpId, setBusyOpId] = useState<string | null>(null);

  if (syncMode === 'demo') {
    if (compact) {
      return null;
    }
    return (
      <Card style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
            Sincronização · Demonstração local
          </Text>
          <Badge label="Local" tone="muted" />
        </View>
        <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
          No modo demonstração, todas as alterações ficam salvas apenas neste aparelho e não
          sincronizam com a API.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button
            label="Entrar com conta Firebase"
            variant="outline"
            icon="log-in-outline"
            onPress={exitDemoMode}
          />
        </View>
      </Card>
    );
  }

  const needsAttention =
    authState === 'expired' ||
    syncSummary.conflictCount > 0 ||
    syncSummary.failedCount > 0 ||
    syncSummary.pendingCount > 0 ||
    syncSummary.code === 'partial_error';

  if (compact && !needsAttention) {
    return null;
  }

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
        : 'Verificando sessão…';

  return (
    <Card style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.foreground }}>
            Sincronização · {syncSummary.label}
          </Text>
          <Text style={{ fontSize: 11, color: colors.mutedForeground, marginTop: 2 }}>
            {connectivityLabel} · {authLabel}
          </Text>
        </View>
        <Badge label={syncSummary.label} tone={syncSummary.tone} />
      </View>

      <Text style={{ fontSize: 12, color: colors.mutedForeground }}>{syncSummary.detail}</Text>

      {authState === 'expired' ? (
        <AlertBanner
          tone="error"
          title="Autenticação necessária"
          message="Sua sessão expirou. Entre novamente para enviar alterações pendentes e retomar a sincronização."
          actionLabel="Entrar novamente"
          onAction={() => void reauthenticateExpiredSession()}
        />
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Button
          label={syncingQueue ? 'Sincronizando...' : 'Sincronizar agora'}
          variant="outline"
          icon="refresh-outline"
          disabled={syncingQueue}
          onPress={() => void syncNow()}
        />
      </View>

      {pendingOperations.length > 0 ? (
        <View
          style={{
            gap: 8,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            paddingTop: 10,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: '700', color: colors.mutedForeground }}>
            FILA DE ALTERAÇÕES ({pendingOperations.length})
          </Text>
          {pendingOperations.map((op) => {
            const isBusy = busyOpId === op.id;
            return (
              <View
                key={op.id}
                style={{
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surfaceSubtle,
                  padding: 10,
                  gap: 6,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, fontSize: 12, fontWeight: '600', color: colors.foreground }}
                  >
                    {op.label}
                  </Text>
                  <Badge
                    label={
                      op.status === 'conflict'
                        ? 'Conflito'
                        : op.status === 'failed'
                          ? 'Falha'
                          : op.status === 'syncing'
                            ? 'Enviando'
                            : 'Pendente'
                    }
                    tone={
                      op.status === 'conflict' || op.status === 'failed'
                        ? 'destructive'
                        : op.status === 'syncing'
                          ? 'info'
                          : 'warning'
                    }
                  />
                </View>
                {op.lastError ? (
                  <Text style={{ fontSize: 11, color: colors.destructive }}>{op.lastError}</Text>
                ) : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {op.status === 'conflict' ? (
                    <Button
                      label="Reenviar"
                      variant="outline"
                      disabled={isBusy}
                      onPress={() => {
                        setBusyOpId(op.id);
                        void retryOperation(op.id, { regenerateIdempotencyKey: true }).finally(() =>
                          setBusyOpId(null),
                        );
                      }}
                    />
                  ) : op.status === 'failed' && op.recoverable ? (
                    <Button
                      label="Tentar novamente"
                      variant="outline"
                      disabled={isBusy}
                      onPress={() => {
                        setBusyOpId(op.id);
                        void retryOperation(op.id).finally(() => setBusyOpId(null));
                      }}
                    />
                  ) : null}
                  <Button
                    label="Descartar"
                    variant="destructive"
                    disabled={isBusy}
                    onPress={() => {
                      setBusyOpId(op.id);
                      void discardOperation(op.id).finally(() => setBusyOpId(null));
                    }}
                  />
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </Card>
  );
}
