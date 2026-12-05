import type { ThemeMode } from '@bookself/shared';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SyncStatusCard } from '../../src/components/sync-status-card';
import { AlertBanner, Badge, Button, Card, PageHeader } from '../../src/components/ui';
import { useMobileAuth } from '../../src/lib/auth-context';
import { MobileAuthError } from '../../src/lib/auth-helpers';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Escuro' },
  { value: 'system', label: 'Sistema' },
];

export default function AccountTabScreen() {
  const {
    user,
    authMode,
    emulatorMode,
    persistenceKind,
    signOutAccount,
    exitDemoMode,
    reauthenticateExpiredSession,
  } = useMobileAuth();
  const { authState, pendingOperations } = useBookselfMobile();
  const { mode, setMode, colors } = useMobileTheme();

  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const persistenceLabel =
    persistenceKind === 'react-native-async-storage'
      ? 'Persistência nativa (AsyncStorage)'
      : persistenceKind === 'browser-local'
        ? 'Persistência Web local'
        : 'Sessão em memória';

  async function handleConfirmSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await signOutAccount();
    } catch (err) {
      if (err instanceof MobileAuthError) {
        setSignOutError(err.message);
      } else {
        setSignOutError('Não foi possível encerrar sua sessão agora. Tente novamente.');
      }
      setSigningOut(false);
    }
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <PageHeader
        title="Conta e preferências"
        description="Sua sessão, sincronização e aparência."
      />
      {authMode === 'firebase' && user ? (
        <>
          <Card subtle style={{ gap: 12 }}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <Text
                accessibilityRole="header"
                style={{ fontSize: 17, fontWeight: '700', color: colors.foreground }}
              >
                Sua conta
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {emulatorMode ? <Badge label="Emulator" tone="info" /> : null}
                <Badge
                  label={authState === 'expired' ? 'Sessão expirada' : 'Firebase Auth'}
                  tone={authState === 'expired' ? 'destructive' : 'success'}
                />
              </View>
            </View>

            <View
              style={{
                borderRadius: 10,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surfaceSubtle,
                padding: 12,
                gap: 4,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '700', color: colors.foreground }}>
                {user.email ?? 'Usuário autenticado'}
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>UID: {user.uid}</Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                {persistenceLabel}
              </Text>
            </View>

            {authState === 'expired' ? (
              <AlertBanner
                tone="error"
                title="Sessão expirada"
                message="A API recusou ou invalidou o token atual. Entre novamente para voltar a sincronizar seus dados."
                actionLabel="Entrar novamente"
                onAction={() => void reauthenticateExpiredSession()}
              />
            ) : null}

            {signOutError ? (
              <AlertBanner tone="error" title="Falha ao sair" message={signOutError} />
            ) : null}

            {pendingOperations.length > 0 && !confirmSignOut ? (
              <AlertBanner
                tone="warning"
                title="Alterações pendentes neste aparelho"
                message={`Há ${pendingOperations.length} operação(ões) aguardando sincronização. Ao sair, os dados locais desta conta serão limpos do dispositivo.`}
              />
            ) : null}

            {confirmSignOut ? (
              <View
                style={{
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: colors.destructive,
                  backgroundColor: colors.destructiveSubtle,
                  padding: 12,
                  gap: 10,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    lineHeight: 17,
                    color: colors.destructiveForeground,
                  }}
                >
                  Confirmar saída? Os dados em cache e a fila local desta conta serão removidos
                  deste aparelho.
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label={signingOut ? 'Saindo...' : 'Confirmar saída'}
                    variant="destructive"
                    icon="log-out-outline"
                    disabled={signingOut}
                    onPress={() => void handleConfirmSignOut()}
                  />
                  <Button
                    label="Cancelar"
                    variant="outline"
                    disabled={signingOut}
                    onPress={() => setConfirmSignOut(false)}
                  />
                </View>
              </View>
            ) : (
              <Button
                label="Sair da conta"
                variant="outline"
                icon="log-out-outline"
                fullWidth
                onPress={() => setConfirmSignOut(true)}
              />
            )}
          </Card>

          <SyncStatusCard />
        </>
      ) : (
        <Card style={{ gap: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{ fontSize: 17, fontWeight: '700', color: colors.foreground }}
            >
              Modo demonstração local
            </Text>
            <Badge label="Sem sincronização" tone="warning" />
          </View>

          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.mutedForeground }}>
            Você está navegando com dados locais de demonstração. Eles ficam isolados neste aparelho
            e não aparecem na sua conta Web ou em outros dispositivos.
          </Text>

          <Button
            label="Entrar ou criar conta Firebase"
            icon="log-in-outline"
            size="md"
            fullWidth
            onPress={exitDemoMode}
          />
        </Card>
      )}

      <Card style={{ gap: 12 }}>
        <View>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
            Aparência
          </Text>
          <Text style={{ marginTop: 2, fontSize: 12, color: colors.mutedForeground }}>
            Escolha entre tema claro, escuro ou acompanhar o sistema.
          </Text>
        </View>

        <View
          accessibilityRole="radiogroup"
          style={{
            flexDirection: 'row',
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceSubtle,
            padding: 4,
            gap: 4,
          }}
        >
          {THEME_OPTIONS.map((option) => {
            const selected = mode === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                onPress={() => setMode(option.value)}
                style={{
                  flex: 1,
                  minHeight: 38,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: selected ? colors.primary : 'transparent',
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: selected ? colors.primaryForeground : colors.mutedForeground,
                  }}
                >
                  {option.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>
    </ScrollView>
  );
}
