import type { components } from '@bookself/api-client';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  BIBLE_TRANSLATION_VALUES,
  type BibleTranslationPreference,
  buildAccountExportFilename,
  buildDeleteAccountCopy,
  COMMON_TIMEZONES,
  detectDeviceTimezone,
  extractApiErrorMessage,
  generateIdempotencyKey,
  isValidDeleteConfirmation,
  normalizeThemePreference,
  resolveAuthProviderLabel,
  type ThemeMode,
  USER_LOCALE_LABELS,
  USER_LOCALE_VALUES,
  type UserLocale,
} from '@bookself/shared';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Share, Text, View } from 'react-native';
import { SyncStatusCard } from '../../src/components/sync-status-card';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  FilterChip,
  InputField,
  PageHeader,
} from '../../src/components/ui';
import { createMobileApiClient } from '../../src/lib/api';
import { useMobileAuth } from '../../src/lib/auth-context';
import { MobileAuthError } from '../../src/lib/auth-helpers';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { useMobileTheme } from '../../src/lib/theme-provider';

type UserProfile = components['schemas']['UserProfile'];
type AccountExport = components['schemas']['AccountExport'];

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
    getAuthToken,
    sendVerificationEmail,
    refreshAuthUser,
    reauthenticateWithPassword,
    completeAccountDeletionCleanup,
    signOutAccount,
    exitDemoMode,
    reauthenticateExpiredSession,
  } = useMobileAuth();
  const {
    authState,
    pendingOperations,
    books,
    mediaItems,
    collections,
    readingSessions,
    plans,
    dashboardSummary,
  } = useBookselfMobile();
  const { mode, setMode, colors } = useMobileTheme();

  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [timezoneInput, setTimezoneInput] = useState('America/Sao_Paulo');
  const [localeInput, setLocaleInput] = useState<UserLocale>('pt-BR');
  const [translationInput, setTranslationInput] = useState<BibleTranslationPreference>('ARC');
  const [themePrefInput, setThemePrefInput] = useState<ThemeMode>(mode);

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportSummary, setLastExportSummary] = useState<{
    schemaVersion: string;
    counts: AccountExport['counts'];
  } | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const persistenceLabel =
    persistenceKind === 'react-native-async-storage'
      ? 'Persistência nativa (AsyncStorage)'
      : persistenceKind === 'browser-local'
        ? 'Persistência Web local'
        : 'Sessão em memória';

  const loadProfile = useCallback(async () => {
    if (authMode !== 'firebase' || !user) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    setProfileError(null);
    try {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.GET('/v1/me');
      if (res.error || !res.data) {
        throw new Error(
          extractApiErrorMessage(res.error, 'Não foi possível carregar os dados da conta.'),
        );
      }
      setProfile(res.data);
      setDisplayNameInput(res.data.displayName);
      setTimezoneInput(res.data.timezone);
      setLocaleInput(res.data.preferences.locale);
      setTranslationInput(res.data.preferences.bibleTranslation);
      setThemePrefInput(normalizeThemePreference(res.data.preferences.theme));
    } catch (err) {
      setProfileError(
        err instanceof Error ? err.message : 'Não foi possível carregar os dados da conta.',
      );
    } finally {
      setProfileLoading(false);
    }
  }, [authMode, getAuthToken, user]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const timezoneChoices = useMemo(() => {
    const base = COMMON_TIMEZONES.slice(0, 8);
    if (base.some((tz) => tz.value === timezoneInput) || !timezoneInput.trim()) {
      return base;
    }
    return [{ value: timezoneInput, label: `${timezoneInput} (atual)` }, ...base];
  }, [timezoneInput]);

  const deleteCopy = useMemo(
    () =>
      buildDeleteAccountCopy({
        email: profile?.email || user?.email || 'sua conta',
        booksCount: dashboardSummary?.books.total ?? books.length,
        mediaCount: dashboardSummary?.media.total ?? mediaItems.length,
        collectionsCount: collections.length,
        readingSessionsCount: readingSessions.length,
        biblePlansCount: plans.length,
      }),
    [
      books.length,
      collections.length,
      dashboardSummary?.books.total,
      dashboardSummary?.media.total,
      mediaItems.length,
      plans.length,
      profile?.email,
      readingSessions.length,
      user?.email,
    ],
  );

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

  async function handleResendVerification() {
    setVerificationError(null);
    setVerificationMessage(null);
    setVerificationBusy(true);
    try {
      await sendVerificationEmail();
      setVerificationMessage('E-mail de verificação enviado. Confira sua caixa de entrada.');
    } catch (err) {
      setVerificationError(
        err instanceof MobileAuthError
          ? err.message
          : 'Não foi possível enviar o e-mail de verificação.',
      );
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setVerificationError(null);
    setVerificationMessage(null);
    setVerificationBusy(true);
    try {
      const verified = await refreshAuthUser();
      await loadProfile();
      setVerificationMessage(
        verified
          ? 'E-mail verificado com sucesso.'
          : 'A verificação ainda aparece como pendente. Confirme o link recebido e tente novamente.',
      );
    } catch (err) {
      setVerificationError(
        err instanceof MobileAuthError
          ? err.message
          : 'Não foi possível atualizar o status da verificação.',
      );
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleSaveProfile() {
    setProfileError(null);
    setProfileSuccess(null);
    setProfileSaving(true);
    try {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.PATCH('/v1/me', {
        params: {
          header: { 'Idempotency-Key': generateIdempotencyKey() },
        },
        body: {
          displayName: displayNameInput.trim() || null,
          timezone: timezoneInput,
          preferences: {
            theme: themePrefInput,
            locale: localeInput,
            bibleTranslation: translationInput,
          },
        },
      });
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Não foi possível salvar o perfil.'));
      }
      setProfile(res.data);
      setDisplayNameInput(res.data.displayName);
      setTimezoneInput(res.data.timezone);
      setLocaleInput(res.data.preferences.locale);
      setTranslationInput(res.data.preferences.bibleTranslation);
      const nextTheme = normalizeThemePreference(res.data.preferences.theme);
      setThemePrefInput(nextTheme);
      setMode(nextTheme);
      setProfileSuccess('Perfil e preferências salvos na sua conta.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleExportAccount() {
    setExportError(null);
    setExporting(true);
    try {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Falha ao exportar os dados da conta.'));
      }
      const filename = buildAccountExportFilename();
      await Share.share({
        title: filename,
        message: JSON.stringify(res.data, null, 2),
      });
      setLastExportSummary({
        schemaVersion: res.data.schemaVersion,
        counts: res.data.counts,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Não foi possível exportar os dados.');
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteAccount() {
    if (!user) return;
    setDeleteError(null);

    if (!isValidDeleteConfirmation(deleteConfirmation)) {
      setDeleteError(`Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar a exclusão.`);
      return;
    }

    const provider = profile?.authProvider ?? 'password';
    if (provider === 'password' && !deletePassword.trim()) {
      setDeleteError('Informe sua senha atual para confirmar a exclusão permanente.');
      return;
    }

    setDeletingAccount(true);
    try {
      if (provider === 'password') {
        await reauthenticateWithPassword(deletePassword);
      }

      const client = createMobileApiClient(() => getAuthToken(true));
      const res = await client.DELETE('/v1/me', {
        params: {
          header: { 'Idempotency-Key': generateIdempotencyKey() },
        },
        body: {
          confirmation: ACCOUNT_DELETE_CONFIRMATION,
        },
      });
      if (res.error || !res.data?.deleted) {
        throw new Error(
          extractApiErrorMessage(
            res.error,
            'Não foi possível concluir a exclusão agora. Tente novamente.',
          ),
        );
      }

      await completeAccountDeletionCleanup(user.uid);
    } catch (err) {
      setDeleteError(
        err instanceof MobileAuthError || err instanceof Error
          ? err.message
          : 'Erro ao excluir a conta. Tente novamente.',
      );
      setDeletingAccount(false);
    }
  }

  const isEmailVerified = profile?.emailVerified ?? user?.emailVerified ?? false;
  const isPasswordProvider =
    (profile?.authProvider ?? 'password') === 'password' ||
    Boolean(user?.providerData.some((item) => item.providerId === 'password'));

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <PageHeader
        title="Conta e preferências"
        description="Sua sessão, perfil, exportação de dados e aparência."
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
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {emulatorMode ? <Badge label="Emulator" tone="info" /> : null}
                <Badge
                  label={resolveAuthProviderLabel(profile?.authProvider ?? 'password')}
                  tone="muted"
                />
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
                {profile?.displayName || user.displayName || user.email || 'Usuário autenticado'}
              </Text>
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                {profile?.email || user.email || 'Sem e-mail'}
              </Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>UID: {user.uid}</Text>
              <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                {persistenceLabel}
              </Text>
            </View>

            {isPasswordProvider ? (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Badge
                    label={isEmailVerified ? 'E-mail verificado' : 'Verificação pendente'}
                    tone={isEmailVerified ? 'success' : 'warning'}
                  />
                </View>
                {!isEmailVerified ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    <Button
                      label="Reenviar verificação"
                      size="sm"
                      variant="outline"
                      icon="mail-outline"
                      disabled={verificationBusy}
                      onPress={() => void handleResendVerification()}
                    />
                    <Button
                      label="Já verifiquei"
                      size="sm"
                      variant="ghost"
                      icon="refresh-outline"
                      disabled={verificationBusy}
                      onPress={() => void handleRefreshVerification()}
                    />
                  </View>
                ) : null}
                {verificationMessage ? (
                  <AlertBanner tone="info" message={verificationMessage} />
                ) : null}
                {verificationError ? (
                  <AlertBanner tone="error" message={verificationError} />
                ) : null}
              </View>
            ) : null}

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
                    testID="account-confirm-sign-out"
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
                testID="account-sign-out"
                variant="outline"
                icon="log-out-outline"
                fullWidth
                onPress={() => setConfirmSignOut(true)}
              />
            )}
          </Card>

          <Card style={{ gap: 12 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              Perfil e preferências
            </Text>

            {profileLoading && !profile ? (
              <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                Carregando perfil da conta...
              </Text>
            ) : (
              <>
                <InputField
                  label="Nome de exibição"
                  icon="person-outline"
                  placeholder="Como você quer aparecer"
                  value={displayNameInput}
                  onChangeText={setDisplayNameInput}
                  maxLength={80}
                />

                <View style={{ gap: 6 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                      Fuso horário ({timezoneInput})
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setTimezoneInput(detectDeviceTimezone())}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
                        Detectar do aparelho
                      </Text>
                    </Pressable>
                  </View>

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {timezoneChoices.map((tz) => (
                      <FilterChip
                        key={tz.value}
                        label={tz.label}
                        active={timezoneInput === tz.value}
                        onPress={() => setTimezoneInput(tz.value)}
                      />
                    ))}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                    Tradução bíblica padrão
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {BIBLE_TRANSLATION_VALUES.map((tr) => (
                      <FilterChip
                        key={tr}
                        label={tr}
                        active={translationInput === tr}
                        onPress={() => setTranslationInput(tr)}
                      />
                    ))}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                    Idioma da conta
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {USER_LOCALE_VALUES.map((loc) => (
                      <FilterChip
                        key={loc}
                        label={USER_LOCALE_LABELS[loc]}
                        active={localeInput === loc}
                        onPress={() => setLocaleInput(loc)}
                      />
                    ))}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                    Tema salvo na conta
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {THEME_OPTIONS.map((opt) => (
                      <FilterChip
                        key={opt.value}
                        label={opt.label}
                        active={themePrefInput === opt.value}
                        onPress={() => setThemePrefInput(opt.value)}
                      />
                    ))}
                  </View>
                </View>

                {profileError ? <AlertBanner tone="error" message={profileError} /> : null}
                {profileSuccess ? <AlertBanner tone="success" message={profileSuccess} /> : null}

                <Button
                  label={profileSaving ? 'Salvando...' : 'Salvar perfil e preferências'}
                  icon="save-outline"
                  fullWidth
                  disabled={profileSaving}
                  onPress={() => void handleSaveProfile()}
                />
              </>
            )}
          </Card>

          <Card style={{ gap: 10 }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
              Exportação de dados
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
              Gere um arquivo JSON estruturado e versionado com seus livros, mídias, estantes,
              sessões e planos bíblicos.
            </Text>
            <Button
              label={exporting ? 'Gerando exportação...' : 'Exportar dados da conta (JSON)'}
              variant="outline"
              icon="download-outline"
              fullWidth
              disabled={exporting}
              onPress={() => void handleExportAccount()}
            />
            {exportError ? <AlertBanner tone="error" message={exportError} /> : null}
            {lastExportSummary ? (
              <AlertBanner
                tone="success"
                title={`Exportação v${lastExportSummary.schemaVersion}`}
                message={`${lastExportSummary.counts.books} livros, ${lastExportSummary.counts.mediaItems} mídias, ${lastExportSummary.counts.collections} estantes, ${lastExportSummary.counts.readingSessions} sessões e ${lastExportSummary.counts.biblePlans} planos.`}
              />
            ) : null}
          </Card>

          <SyncStatusCard />

          <Card style={{ gap: 12, borderColor: colors.destructive }}>
            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.destructiveForeground }}>
              Excluir conta
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
              Remove permanentemente todos os seus dados no servidor e encerra o acesso Firebase.
            </Text>

            {!deleteOpen ? (
              <Button
                label="Solicitar exclusão da conta"
                variant="destructive"
                icon="trash-outline"
                fullWidth
                onPress={() => {
                  setDeleteOpen(true);
                  setDeleteError(null);
                }}
              />
            ) : (
              <View style={{ gap: 10 }}>
                <AlertBanner
                  tone="warning"
                  title={deleteCopy.title}
                  message={`${deleteCopy.description}\n\n${deleteCopy.details.join('\n')}`}
                />

                {isPasswordProvider ? (
                  <InputField
                    label="Senha atual (reautenticação)"
                    icon="lock-closed-outline"
                    placeholder="Confirme sua senha atual"
                    value={deletePassword}
                    onChangeText={setDeletePassword}
                    secureTextEntry
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                ) : null}

                <InputField
                  label={`Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar`}
                  icon="warning-outline"
                  placeholder={ACCOUNT_DELETE_CONFIRMATION}
                  value={deleteConfirmation}
                  onChangeText={setDeleteConfirmation}
                  autoCapitalize="characters"
                  autoCorrect={false}
                />

                {deleteError ? <AlertBanner tone="error" message={deleteError} /> : null}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label="Cancelar"
                    variant="outline"
                    disabled={deletingAccount}
                    onPress={() => {
                      setDeleteOpen(false);
                      setDeletePassword('');
                      setDeleteConfirmation('');
                      setDeleteError(null);
                    }}
                  />
                  <Button
                    label={deletingAccount ? 'Excluindo...' : 'Excluir definitivamente'}
                    variant="destructive"
                    icon="trash-outline"
                    disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                    onPress={() => void handleDeleteAccount()}
                  />
                </View>
              </View>
            )}
          </Card>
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
            Aparência neste aparelho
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
