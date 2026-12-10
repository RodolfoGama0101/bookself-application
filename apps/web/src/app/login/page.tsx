'use client';

import type { components } from '@bookself/api-client';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  BIBLE_TRANSLATION_LABELS,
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
import {
  CheckCircle2,
  Download,
  KeyRound,
  LogIn,
  LogOut,
  MailCheck,
  Palette,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCog,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ThemeSegmentedControl } from '@/components/theme-toggle';
import { Field } from '@/components/ui/field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { useBookself } from '@/lib/bookself-provider';
import { useTheme } from '@/lib/theme-provider';

type UserProfile = components['schemas']['UserProfile'];
type AccountExport = components['schemas']['AccountExport'];

export default function LoginPage() {
  const {
    user,
    authMode,
    firebaseConfigured,
    emulatorMode,
    devUid,
    setDevUid,
    getToken,
    signInEmail,
    signUpEmail,
    signInGoogle,
    sendPasswordReset,
    sendVerificationEmail,
    refreshAuthUser,
    reauthenticateWithPassword,
    reauthenticateWithGoogle,
    completeAccountDeletionCleanup,
    logout,
  } = useAuth();
  const { books, mediaItems, collections, readingSessions, plans, dashboardSummary } =
    useBookself();
  const { setTheme } = useTheme();

  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [devInput, setDevInput] = useState(devUid);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [timezoneInput, setTimezoneInput] = useState('America/Sao_Paulo');
  const [localeInput, setLocaleInput] = useState<UserLocale>('pt-BR');
  const [translationInput, setTranslationInput] = useState<BibleTranslationPreference>('ARC');
  const [themePrefInput, setThemePrefInput] = useState<ThemeMode>('system');

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportSummary, setLastExportSummary] = useState<{
    schemaVersion: string;
    exportedAt: string;
    counts: AccountExport['counts'];
  } | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteReauthNeeded, setDeleteReauthNeeded] = useState(false);
  const [googleReauthed, setGoogleReauthed] = useState(false);

  const isAuthenticated = authMode === 'firebase' || authMode === 'dev';

  const loadProfile = useCallback(async () => {
    if (!isAuthenticated) {
      setProfile(null);
      return;
    }
    setProfileLoading(true);
    setProfileError(null);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me');
      if (res.error || !res.data) {
        throw new Error(
          extractApiErrorMessage(res.error, 'Não foi possível carregar os dados do perfil.'),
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
  }, [getToken, isAuthenticated]);

  useEffect(() => {
    setDevInput(devUid);
  }, [devUid]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile, user?.uid, authMode]);

  const timezoneOptions = useMemo(() => {
    const exists = COMMON_TIMEZONES.some((tz) => tz.value === timezoneInput);
    if (exists || !timezoneInput.trim()) {
      return COMMON_TIMEZONES;
    }
    return [{ value: timezoneInput, label: `${timezoneInput} (atual)` }, ...COMMON_TIMEZONES];
  }, [timezoneInput]);

  const deleteCopy = useMemo(
    () =>
      buildDeleteAccountCopy({
        email: profile?.email || user?.email || devUid || 'sua conta',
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
      devUid,
      mediaItems.length,
      plans.length,
      profile?.email,
      readingSessions.length,
      user?.email,
    ],
  );

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await signInEmail(email, password);
        setFeedback('Login realizado com sucesso.');
      } else if (mode === 'register') {
        await signUpEmail(email, password);
        setFeedback(
          'Conta criada e autenticada. Se necessário, confira sua caixa de entrada para verificar o e-mail.',
        );
      } else {
        await sendPasswordReset(email);
        setFeedback(
          'Se houver uma conta associada a este e-mail, enviaremos um link de recuperação em instantes.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na autenticação.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    setFeedback(null);
    setSubmitting(true);
    try {
      await signInGoogle();
      setFeedback('Autenticado com Google.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleSaveDevUid(event: React.FormEvent) {
    event.preventDefault();
    setDevUid(devInput);
    setFeedback(
      devInput.trim()
        ? `Identidade de desenvolvimento atualizada para dev:${devInput.trim()}`
        : 'Modo demonstração ativado.',
    );
  }

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);
    setProfileSaving(true);

    try {
      const client = createWebApiClient(() => getToken());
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
      setTheme(nextTheme);
      setProfileSuccess('Perfil e preferências salvos na sua conta.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleResendVerification() {
    setError(null);
    setVerificationNotice(null);
    setVerificationBusy(true);
    try {
      await sendVerificationEmail();
      setVerificationNotice('E-mail de verificação enviado. Confira sua caixa de entrada e spam.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a verificação.');
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setError(null);
    setVerificationNotice(null);
    setVerificationBusy(true);
    try {
      const verified = await refreshAuthUser();
      await loadProfile();
      setVerificationNotice(
        verified
          ? 'E-mail verificado com sucesso.'
          : 'A verificação ainda aparece como pendente. Confirme o link no e-mail e tente novamente.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar o status.');
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleExportAccount() {
    setExportError(null);
    setExporting(true);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Falha ao exportar os dados da conta.'));
      }
      const jsonText = JSON.stringify(res.data, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = buildAccountExportFilename();
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      setLastExportSummary({
        schemaVersion: res.data.schemaVersion,
        exportedAt: res.data.exportedAt,
        counts: res.data.counts,
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Não foi possível exportar os dados.');
    } finally {
      setExporting(false);
    }
  }

  async function handleGoogleReauthForDelete() {
    setDeleteError(null);
    setDeletingAccount(true);
    try {
      await reauthenticateWithGoogle();
      setGoogleReauthed(true);
      setDeleteReauthNeeded(false);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Falha ao reautenticar com Google.');
    } finally {
      setDeletingAccount(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    setDeleteError(null);

    if (!isValidDeleteConfirmation(deleteConfirmation)) {
      setDeleteError(`Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar a exclusão permanente.`);
      return;
    }

    const provider = profile?.authProvider ?? (authMode === 'dev' ? 'dev' : 'password');
    if (authMode === 'firebase' && provider === 'password' && !deletePassword.trim()) {
      setDeleteError('Informe sua senha atual para confirmar a exclusão da conta.');
      return;
    }
    if (authMode === 'firebase' && provider === 'google.com' && !googleReauthed) {
      setDeleteError('Confirme sua identidade com o Google antes de excluir a conta.');
      return;
    }

    setDeletingAccount(true);
    const uidToClean = profile?.uid || user?.uid || devUid;
    try {
      if (authMode === 'firebase' && provider === 'password') {
        await reauthenticateWithPassword(deletePassword);
      }

      const client = createWebApiClient(() => getToken(authMode === 'firebase'));
      const res = await client.DELETE('/v1/me', {
        params: {
          header: { 'Idempotency-Key': generateIdempotencyKey() },
        },
        body: {
          confirmation: ACCOUNT_DELETE_CONFIRMATION,
        },
      });

      if (res.error || !res.data?.deleted) {
        if (res.response.status === 403) {
          setDeleteReauthNeeded(true);
        }
        throw new Error(
          extractApiErrorMessage(
            res.error,
            'Não foi possível concluir a exclusão agora. Você pode tentar novamente com segurança.',
          ),
        );
      }

      if (authMode === 'firebase' && uidToClean) {
        await completeAccountDeletionCleanup(uidToClean);
      } else if (authMode === 'dev') {
        setDevUid('');
      }

      setDeleteOpen(false);
      setDeletePassword('');
      setDeleteConfirmation('');
      setProfile(null);
      setFeedback('Sua conta e todos os dados associados foram excluídos permanentemente.');
    } catch (err) {
      setDeleteError(
        err instanceof Error
          ? err.message
          : 'Erro ao excluir a conta. Tente novamente para concluir a remoção.',
      );
    } finally {
      setDeletingAccount(false);
    }
  }

  const emailProviderUser =
    authMode === 'firebase' &&
    user &&
    (profile?.authProvider === 'password' ||
      user.providerData.some((item) => item.providerId === 'password'));
  const isEmailVerified = profile?.emailVerified ?? user?.emailVerified ?? false;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conta e preferências"
        description="Gerencie acesso, perfil, exportação de dados e preferências de leitura."
        badge={
          <Badge variant={authMode === 'firebase' ? 'success' : 'secondary'}>
            {authMode === 'firebase'
              ? 'Conectado'
              : authMode === 'dev'
                ? 'Dev local'
                : 'Demonstração'}
          </Badge>
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card className="overflow-hidden">
            <CardHeader className="reading-feature mb-5 bg-feature text-feature-foreground">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="font-serif text-xl text-feature-foreground">
                  {user
                    ? 'Sua conta'
                    : authMode === 'dev'
                      ? 'Sessão local'
                      : mode === 'reset'
                        ? 'Recuperar acesso'
                        : 'Entre na sua estante'}
                </CardTitle>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                  <ShieldCheck className="h-4 w-4" />
                </span>
              </div>
              <CardDescription className="text-feature-muted">
                {emulatorMode
                  ? 'Conectado ao Firebase Auth Emulator (127.0.0.1:9099).'
                  : firebaseConfigured
                    ? 'Acesse seus livros, mídias e planos de leitura em qualquer dispositivo.'
                    : 'O acesso com Firebase está indisponível neste ambiente.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-4">
              {user || authMode === 'dev' ? (
                <div className="space-y-3 rounded-xl border border-border/80 bg-surface-subtle/60 p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-foreground">
                        {profile?.displayName ||
                          user?.displayName ||
                          profile?.email ||
                          user?.email ||
                          devUid}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {profile?.email || user?.email || `Dev UID: ${devUid}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline">
                        {resolveAuthProviderLabel(
                          profile?.authProvider ?? (authMode === 'dev' ? 'dev' : 'password'),
                        )}
                      </Badge>
                      {emailProviderUser ? (
                        <Badge variant={isEmailVerified ? 'success' : 'warning'}>
                          {isEmailVerified ? 'E-mail verificado' : 'Verificação pendente'}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  <p className="text-xs text-muted-foreground">UID: {user?.uid ?? devUid}</p>

                  {emailProviderUser && !isEmailVerified ? (
                    <div className="space-y-2 rounded-lg border border-warning/35 bg-warning-subtle/60 p-3 text-xs text-warning-foreground">
                      <p className="font-medium">
                        Confirme seu endereço de e-mail para proteger a recuperação de acesso.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={verificationBusy}
                          onClick={() => void handleResendVerification()}
                        >
                          <MailCheck className="h-3.5 w-3.5" />
                          Reenviar verificação
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={verificationBusy}
                          onClick={() => void handleRefreshVerification()}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Já verifiquei
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  {verificationNotice ? <Alert tone="info">{verificationNotice}</Alert> : null}

                  {user ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
                      <LogOut className="h-4 w-4" />
                      Sair da conta Firebase
                    </Button>
                  ) : null}
                </div>
              ) : (
                <>
                  <div className="inline-flex flex-wrap rounded-xl border border-border bg-muted/50 p-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={mode === 'login' ? 'secondary' : 'ghost'}
                      aria-pressed={mode === 'login'}
                      onClick={() => {
                        setMode('login');
                        setError(null);
                      }}
                    >
                      Entrar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={mode === 'register' ? 'secondary' : 'ghost'}
                      aria-pressed={mode === 'register'}
                      onClick={() => {
                        setMode('register');
                        setError(null);
                      }}
                    >
                      Criar conta
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={mode === 'reset' ? 'secondary' : 'ghost'}
                      aria-pressed={mode === 'reset'}
                      onClick={() => {
                        setMode('reset');
                        setError(null);
                      }}
                    >
                      Recuperar senha
                    </Button>
                  </div>

                  <form onSubmit={handleSubmit} className="space-y-3">
                    <Field>
                      <Label htmlFor="auth-email">E-mail</Label>
                      <Input
                        id="auth-email"
                        type="email"
                        autoComplete="email"
                        required
                        placeholder="voce@exemplo.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                      />
                    </Field>

                    {mode !== 'reset' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <Label htmlFor="auth-password">Senha</Label>
                          {mode === 'login' ? (
                            <Button
                              variant="link"
                              size="bare"
                              type="button"
                              className="min-h-8 px-1.5 text-xs"
                              onClick={() => {
                                setMode('reset');
                                setError(null);
                                setFeedback(null);
                              }}
                            >
                              Esqueci minha senha
                            </Button>
                          ) : null}
                        </div>
                        <Input
                          id="auth-password"
                          type="password"
                          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                          required
                          minLength={6}
                          placeholder="Mínimo 6 caracteres"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Informe o e-mail da sua conta para receber as instruções de redefinição de
                        senha.
                      </p>
                    )}

                    <Button type="submit" className="w-full" disabled={submitting}>
                      {mode === 'reset' ? (
                        <KeyRound className="h-4 w-4" />
                      ) : (
                        <LogIn className="h-4 w-4" />
                      )}
                      {mode === 'login'
                        ? 'Entrar com e-mail'
                        : mode === 'register'
                          ? 'Criar conta'
                          : 'Enviar link de recuperação'}
                    </Button>
                  </form>

                  {mode !== 'reset' ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={submitting}
                      onClick={() => void handleGoogleLogin()}
                    >
                      Continuar com Google
                    </Button>
                  ) : null}

                  <p className="text-center text-xs leading-relaxed text-muted-foreground">
                    Ao entrar ou criar uma conta, você concorda com os{' '}
                    <Link
                      href="/termos"
                      className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                    >
                      Termos de Uso
                    </Link>{' '}
                    e a{' '}
                    <Link
                      href="/privacidade"
                      className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
                    >
                      Política de Privacidade
                    </Link>
                    .
                  </p>
                </>
              )}
              {error ? <Alert tone="error">{error}</Alert> : null}
              {feedback ? <Alert tone="success">{feedback}</Alert> : null}
            </CardContent>
          </Card>

          {isAuthenticated ? (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle>Perfil e preferências</CardTitle>
                    <CardDescription>
                      Nome exibido, fuso horário das leituras e preferências padrão da conta.
                    </CardDescription>
                  </div>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                    <UserCog className="h-4 w-4" />
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {profileLoading && !profile ? (
                  <p className="text-sm text-muted-foreground">Carregando dados do perfil...</p>
                ) : (
                  <form onSubmit={handleSaveProfile} className="space-y-4">
                    <Field>
                      <Label htmlFor="profile-display-name">Nome de exibição</Label>
                      <Input
                        id="profile-display-name"
                        value={displayNameInput}
                        maxLength={80}
                        placeholder="Como você quer ser chamado"
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                      />
                    </Field>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label htmlFor="profile-timezone">Fuso horário (calendário e metas)</Label>
                        <Button
                          variant="link"
                          size="bare"
                          type="button"
                          className="min-h-8 px-1.5 text-xs"
                          onClick={() => setTimezoneInput(detectDeviceTimezone())}
                        >
                          Usar fuso do dispositivo
                        </Button>
                      </div>
                      <NativeSelect
                        id="profile-timezone"
                        value={timezoneInput}
                        onChange={(e) => setTimezoneInput(e.target.value)}
                      >
                        {timezoneOptions.map((tz) => (
                          <NativeSelectOption key={tz.value} value={tz.value}>
                            {tz.label}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      <Field>
                        <Label htmlFor="profile-locale">Idioma</Label>
                        <NativeSelect
                          id="profile-locale"
                          value={localeInput}
                          onChange={(e) => setLocaleInput(e.target.value as UserLocale)}
                        >
                          {USER_LOCALE_VALUES.map((loc) => (
                            <NativeSelectOption key={loc} value={loc}>
                              {USER_LOCALE_LABELS[loc]}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </Field>

                      <Field>
                        <Label htmlFor="profile-bible-translation">Tradução bíblica</Label>
                        <NativeSelect
                          id="profile-bible-translation"
                          value={translationInput}
                          onChange={(e) =>
                            setTranslationInput(e.target.value as BibleTranslationPreference)
                          }
                        >
                          {BIBLE_TRANSLATION_VALUES.map((tr) => (
                            <NativeSelectOption key={tr} value={tr}>
                              {BIBLE_TRANSLATION_LABELS[tr]}
                            </NativeSelectOption>
                          ))}
                        </NativeSelect>
                      </Field>

                      <Field>
                        <Label htmlFor="profile-theme">Tema da conta</Label>
                        <NativeSelect
                          id="profile-theme"
                          value={themePrefInput}
                          onChange={(e) => setThemePrefInput(e.target.value as ThemeMode)}
                        >
                          <NativeSelectOption value="system">Sistema</NativeSelectOption>
                          <NativeSelectOption value="light">Claro</NativeSelectOption>
                          <NativeSelectOption value="dark">Escuro</NativeSelectOption>
                        </NativeSelect>
                      </Field>
                    </div>

                    {profileError ? <Alert tone="error">{profileError}</Alert> : null}
                    {profileSuccess ? <Alert tone="success">{profileSuccess}</Alert> : null}

                    <Button type="submit" disabled={profileSaving}>
                      <Save className="h-4 w-4" />
                      {profileSaving ? 'Salvando...' : 'Salvar perfil e preferências'}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle>Aparência neste dispositivo</CardTitle>
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Palette className="h-4 w-4" />
                </span>
              </div>
              <CardDescription>
                Escolha entre tema claro, escuro ou acompanhar automaticamente o sistema.
              </CardDescription>
            </CardHeader>

            <CardContent>
              <ThemeSegmentedControl />
            </CardContent>
          </Card>

          {isAuthenticated ? (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle>Exportação de dados</CardTitle>
                    <CardDescription>
                      Baixe um arquivo JSON estruturado e versionado com todos os dados da sua
                      conta.
                    </CardDescription>
                  </div>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-secondary text-primary">
                    <Download className="h-4 w-4" />
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={exporting}
                  onClick={() => void handleExportAccount()}
                >
                  <Download className="h-4 w-4" />
                  {exporting ? 'Gerando exportação...' : 'Exportar dados da conta (JSON)'}
                </Button>
                {exportError ? <Alert tone="error">{exportError}</Alert> : null}
                {lastExportSummary ? (
                  <div className="space-y-1 rounded-xl border border-border/80 bg-surface-subtle/60 p-3 text-xs text-muted-foreground">
                    <p className="flex items-center gap-1.5 font-semibold text-foreground">
                      <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                      Exportação concluída (esquema v{lastExportSummary.schemaVersion})
                    </p>
                    <p>
                      {lastExportSummary.counts.books} livros ·{' '}
                      {lastExportSummary.counts.mediaItems} mídias ·{' '}
                      {lastExportSummary.counts.collections} estantes ·{' '}
                      {lastExportSummary.counts.readingSessions} sessões ·{' '}
                      {lastExportSummary.counts.biblePlans} planos bíblicos.
                    </p>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {isAuthenticated ? (
            <Card className="border-destructive/35">
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-destructive-foreground">Excluir conta</CardTitle>
                    <CardDescription>
                      Apaga permanentemente seus livros, mídias, estantes, histórico e acesso.
                    </CardDescription>
                  </div>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-destructive-subtle text-destructive-foreground">
                    <ShieldAlert className="h-4 w-4" />
                  </span>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {!deleteOpen ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full border-destructive/40 text-destructive-foreground hover:bg-destructive-subtle"
                    onClick={() => {
                      setDeleteOpen(true);
                      setDeleteError(null);
                      setDeleteReauthNeeded(false);
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Solicitar exclusão da conta
                  </Button>
                ) : (
                  <form onSubmit={handleDeleteAccount} className="space-y-3">
                    <div className="space-y-1.5 rounded-xl border border-destructive/35 bg-destructive-subtle/50 p-3 text-xs text-destructive-foreground">
                      <p className="font-semibold">{deleteCopy.title}</p>
                      <p>{deleteCopy.description}</p>
                      <ul className="list-disc space-y-1 pl-4">
                        {deleteCopy.details.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                    </div>

                    {authMode === 'firebase' &&
                    (profile?.authProvider ?? 'password') === 'password' ? (
                      <Field>
                        <Label htmlFor="delete-account-password">
                          Confirme sua senha atual (reautenticação)
                        </Label>
                        <Input
                          id="delete-account-password"
                          type="password"
                          autoComplete="current-password"
                          required
                          placeholder="Sua senha atual"
                          value={deletePassword}
                          onChange={(e) => setDeletePassword(e.target.value)}
                        />
                      </Field>
                    ) : null}

                    {authMode === 'firebase' && profile?.authProvider === 'google.com' ? (
                      <div className="space-y-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full"
                          disabled={deletingAccount}
                          onClick={() => void handleGoogleReauthForDelete()}
                        >
                          {googleReauthed
                            ? 'Identidade Google confirmada'
                            : 'Reautenticar com Google'}
                        </Button>
                      </div>
                    ) : null}

                    <Field>
                      <Label htmlFor="delete-account-confirmation">
                        Digite <strong>{ACCOUNT_DELETE_CONFIRMATION}</strong> para confirmar
                      </Label>
                      <Input
                        id="delete-account-confirmation"
                        value={deleteConfirmation}
                        placeholder={ACCOUNT_DELETE_CONFIRMATION}
                        onChange={(e) => setDeleteConfirmation(e.target.value)}
                      />
                    </Field>

                    {deleteReauthNeeded ? (
                      <Alert tone="info">
                        Confirme sua senha ou entre novamente com Google para renovar a sessão e
                        tentar novamente.
                      </Alert>
                    ) : null}
                    {deleteError ? <Alert tone="error">{deleteError}</Alert> : null}

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={deletingAccount}
                        onClick={() => {
                          setDeleteOpen(false);
                          setDeletePassword('');
                          setDeleteConfirmation('');
                          setDeleteError(null);
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button
                        type="submit"
                        disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                        className="border border-destructive/40 bg-destructive-subtle text-destructive-foreground hover:bg-destructive/20"
                        variant="ghost"
                      >
                        <Trash2 className="h-4 w-4" />
                        {deletingAccount ? 'Excluindo conta...' : 'Excluir permanentemente'}
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>
          ) : null}

          {!firebaseConfigured ? (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>Modo dev local</CardTitle>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-info-subtle text-info-foreground">
                    <Terminal className="h-4 w-4" />
                  </span>
                </div>
                <CardDescription>
                  Com um UID preenchido, a aplicação envia{' '}
                  <code className="whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                    Bearer dev:&lt;uid&gt;
                  </code>{' '}
                  para a API Go local. Deixe o campo em branco para usar a demonstração.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                <form onSubmit={handleSaveDevUid} className="space-y-3">
                  <Field>
                    <Label htmlFor="dev-uid">UID de desenvolvimento</Label>
                    <Input
                      id="dev-uid"
                      value={devInput}
                      onChange={(e) => setDevInput(e.target.value)}
                      placeholder="demo-user"
                    />
                  </Field>
                  <Button type="submit" variant="secondary" className="w-full">
                    Aplicar UID local
                  </Button>
                </form>

                <div className="rounded-xl border border-border/70 bg-surface-subtle/60 p-3.5 text-xs text-muted-foreground">
                  Identidade ativa:{' '}
                  <span className="font-semibold text-foreground">{devUid || 'Demonstração'}</span>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}
