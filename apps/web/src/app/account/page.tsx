'use client';

import type { components } from '@bookself/api-client';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  BIBLE_TRANSLATION_LABELS,
  BIBLE_TRANSLATION_VALUES,
  type BibleTranslationPreference,
  buildAccountExportFilename,
  buildDeleteAccountCopy,
  buildLibraryExportCsv,
  buildLibraryExportCsvFilename,
  COMMON_TIMEZONES,
  DEFAULT_DAILY_REMINDER_TIME,
  DEFAULT_WEEKLY_SUMMARY_DAY,
  DEFAULT_WEEKLY_SUMMARY_TIME,
  detectDeviceTimezone,
  extractApiErrorMessage,
  formatReminderSummary,
  formatUserInitials,
  generateIdempotencyKey,
  isValidDeleteConfirmation,
  isValidReminderTime,
  normalizeUserPreferences,
  REMINDER_TIME_PRESETS,
  resolveAuthProviderLabel,
  type ThemeMode,
  USER_LOCALE_LABELS,
  USER_LOCALE_VALUES,
  type UserLocale,
  WEEKLY_SUMMARY_DAY_OPTIONS,
  type WeeklySummaryDay,
} from '@bookself/shared';
import {
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Cloud,
  Download,
  FileSpreadsheet,
  FileText,
  LogOut,
  MailCheck,
  Palette,
  Pencil,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCog,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ThemeVisualPicker } from '@/components/account/theme-visual-picker';
import { BookCsvImport } from '@/components/book-csv-import';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PageHeader } from '@/components/ui/page-header';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAccountProfile } from '@/lib/account-profile-provider';
import { createWebApiClient } from '@/lib/api';
import { useAuth } from '@/lib/auth-provider';
import { useBookself } from '@/lib/bookself-provider';
import { useTheme } from '@/lib/theme-provider';
import { cn } from '@/lib/utils';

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

export default function AccountPage() {
  const {
    user,
    authMode,
    firebaseConfigured,
    emulatorMode,
    devUid,
    getToken,
    sendVerificationEmail,
    refreshAuthUser,
    reauthenticateWithPassword,
    reauthenticateWithGoogle,
    completeAccountDeletionCleanup,
    reauthenticateExpiredSession,
    logout,
  } = useAuth();
  const {
    books,
    mediaItems,
    collections,
    readingSessions,
    plans,
    dashboardSummary,
    connectivity,
    authState,
    syncSummary,
    pendingOperations,
    syncingQueue,
    syncNow,
    retryOperation,
    discardOperation,
  } = useBookself();
  const {
    theme,
    setTheme,
    comfortableReading,
    setComfortableReading,
    showHomeStreak,
    setShowHomeStreak,
  } = useTheme();
  const {
    profile,
    loading: profileLoading,
    error: profileLoadError,
    refreshProfile,
    updateProfile,
    clearProfile,
  } = useAccountProfile();

  const displayNameInputRef = useRef<HTMLInputElement | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [avatarLoadError, setAvatarLoadError] = useState(false);

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [timezoneInput, setTimezoneInput] = useState('America/Sao_Paulo');
  const [localeInput, setLocaleInput] = useState<UserLocale>('pt-BR');
  const [translationInput, setTranslationInput] = useState<BibleTranslationPreference>('ARC');

  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [appearanceError, setAppearanceError] = useState<string | null>(null);
  const [appearanceSuccess, setAppearanceSuccess] = useState<string | null>(null);

  const [dailyEnabledInput, setDailyEnabledInput] = useState(false);
  const [dailyTimeInput, setDailyTimeInput] = useState<string>(DEFAULT_DAILY_REMINDER_TIME);
  const [weeklyEnabledInput, setWeeklyEnabledInput] = useState(false);
  const [weeklyDayInput, setWeeklyDayInput] = useState<WeeklySummaryDay>(
    DEFAULT_WEEKLY_SUMMARY_DAY,
  );
  const [weeklyTimeInput, setWeeklyTimeInput] = useState<string>(DEFAULT_WEEKLY_SUMMARY_TIME);
  const [remindersSaving, setRemindersSaving] = useState(false);
  const [remindersError, setRemindersError] = useState<string | null>(null);
  const [remindersSuccess, setRemindersSuccess] = useState<string | null>(null);

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);

  const [exportingJson, setExportingJson] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [lastExportSummary, setLastExportSummary] = useState<{
    schemaVersion: string;
    exportedAt: string;
    counts: AccountExport['counts'];
  } | null>(null);
  const [lastCsvSummary, setLastCsvSummary] = useState<{
    filename: string;
    booksCount: number;
    mediaCount: number;
  } | null>(null);

  const [busyOpId, setBusyOpId] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteReauthNeeded, setDeleteReauthNeeded] = useState(false);
  const [googleReauthed, setGoogleReauthed] = useState(false);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [user?.photoURL]);

  useEffect(() => {
    if (!profile) return;
    const normalized = normalizeUserPreferences(profile.preferences);
    setDisplayNameInput(profile.displayName);
    setTimezoneInput(profile.timezone);
    setLocaleInput(normalized.locale);
    setTranslationInput(normalized.bibleTranslation);
    setDailyEnabledInput(normalized.dailyBibleReminderEnabled);
    setDailyTimeInput(normalized.dailyBibleReminderTime);
    setWeeklyEnabledInput(normalized.weeklyGoalsSummaryEnabled);
    setWeeklyDayInput(normalized.weeklyGoalsSummaryDay as WeeklySummaryDay);
    setWeeklyTimeInput(normalized.weeklyGoalsSummaryTime);
  }, [profile]);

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

  const emailProviderUser =
    authMode === 'firebase' &&
    user &&
    (profile?.authProvider === 'password' ||
      user.providerData.some((item) => item.providerId === 'password'));
  const isEmailVerified = profile?.emailVerified ?? user?.emailVerified ?? false;
  const heroName =
    profile?.displayName?.trim() ||
    user?.displayName?.trim() ||
    profile?.email?.trim() ||
    user?.email?.trim() ||
    devUid ||
    'Leitor Bookself';
  const heroEmail =
    profile?.email?.trim() ||
    user?.email?.trim() ||
    (devUid ? `UID local: ${devUid}` : 'Sessão conectada');
  const heroInitials = formatUserInitials(
    profile?.displayName || user?.displayName,
    profile?.email || user?.email || devUid,
  );
  const providerLabel = resolveAuthProviderLabel(
    profile?.authProvider ?? (authMode === 'dev' ? 'dev' : 'password'),
  );
  const accountVerifiedBadge =
    authMode === 'dev'
      ? { label: 'Sessão local', variant: 'secondary' as const }
      : isEmailVerified || profile?.authProvider === 'google.com'
        ? { label: 'Conta verificada', variant: 'success' as const }
        : { label: 'Verificação pendente', variant: 'warning' as const };

  const reminderSummaryText = formatReminderSummary({
    dailyBibleReminderEnabled: dailyEnabledInput,
    dailyBibleReminderTime: dailyTimeInput,
    weeklyGoalsSummaryEnabled: weeklyEnabledInput,
    weeklyGoalsSummaryDay: weeklyDayInput,
    weeklyGoalsSummaryTime: weeklyTimeInput,
  });

  function openEditProfile() {
    setEditProfileOpen(true);
    requestAnimationFrame(() => {
      displayNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      displayNameInputRef.current?.focus();
    });
  }

  async function handleSaveProfile(event: React.FormEvent) {
    event.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);
    setProfileSaving(true);
    try {
      await updateProfile({
        displayName: displayNameInput.trim() || null,
        timezone: timezoneInput,
        preferences: {
          locale: localeInput,
          bibleTranslation: translationInput,
        },
      });
      setProfileSuccess('Perfil e preferências regionais salvos na sua conta.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSelectTheme(nextTheme: ThemeMode) {
    setAppearanceError(null);
    setAppearanceSuccess(null);
    setTheme(nextTheme);
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { theme: nextTheme } });
      setAppearanceSuccess('Tema atualizado e sincronizado com sua conta.');
    } catch (err) {
      setAppearanceError(
        err instanceof Error ? err.message : 'Tema aplicado localmente, mas falhou ao sincronizar.',
      );
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function handleToggleComfortableReading(next: boolean) {
    setAppearanceError(null);
    setAppearanceSuccess(null);
    setComfortableReading(next);
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { comfortableReading: next } });
      setAppearanceSuccess(
        next ? 'Modo de leitura confortável ativado.' : 'Modo de leitura confortável desativado.',
      );
    } catch (err) {
      setAppearanceError(
        err instanceof Error
          ? err.message
          : 'Preferência aplicada localmente, mas falhou ao sincronizar.',
      );
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function handleToggleShowHomeStreak(next: boolean) {
    setAppearanceError(null);
    setAppearanceSuccess(null);
    setShowHomeStreak(next);
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { showHomeStreak: next } });
      setAppearanceSuccess(
        next
          ? 'Cartão de sequência visível na tela Início.'
          : 'Cartão de sequência oculto na tela Início.',
      );
    } catch (err) {
      setAppearanceError(
        err instanceof Error
          ? err.message
          : 'Preferência aplicada localmente, mas falhou ao sincronizar.',
      );
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function persistReminders(overrides?: {
    dailyEnabled?: boolean;
    dailyTime?: string;
    weeklyEnabled?: boolean;
    weeklyDay?: WeeklySummaryDay;
    weeklyTime?: string;
  }) {
    const nextDailyEnabled = overrides?.dailyEnabled ?? dailyEnabledInput;
    const nextDailyTime = (overrides?.dailyTime ?? dailyTimeInput).trim();
    const nextWeeklyEnabled = overrides?.weeklyEnabled ?? weeklyEnabledInput;
    const nextWeeklyDay = overrides?.weeklyDay ?? weeklyDayInput;
    const nextWeeklyTime = (overrides?.weeklyTime ?? weeklyTimeInput).trim();

    if (!isValidReminderTime(nextDailyTime) || !isValidReminderTime(nextWeeklyTime)) {
      setRemindersError('Informe horários válidos no formato HH:MM (ex.: 08:00).');
      return;
    }

    setRemindersError(null);
    setRemindersSuccess(null);
    setRemindersSaving(true);
    try {
      await updateProfile({
        preferences: {
          dailyBibleReminderEnabled: nextDailyEnabled,
          dailyBibleReminderTime: nextDailyTime,
          weeklyGoalsSummaryEnabled: nextWeeklyEnabled,
          weeklyGoalsSummaryDay: nextWeeklyDay,
          weeklyGoalsSummaryTime: nextWeeklyTime,
        },
      });
      setRemindersSuccess('Preferências de lembretes salvas na sua conta.');
    } catch (err) {
      setRemindersError(
        err instanceof Error ? err.message : 'Não foi possível salvar os lembretes.',
      );
    } finally {
      setRemindersSaving(false);
    }
  }

  async function handleSaveRemindersSubmit(event: React.FormEvent) {
    event.preventDefault();
    await persistReminders();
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
      await refreshProfile();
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

  async function handleExportJson() {
    setExportError(null);
    setExportingJson(true);
    try {
      const client = createWebApiClient(() => getToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Falha ao exportar os dados da conta.'));
      }
      const jsonText = JSON.stringify(res.data, null, 2);
      triggerTextDownload(buildAccountExportFilename(), jsonText, 'application/json;charset=utf-8');
      setLastExportSummary({
        schemaVersion: res.data.schemaVersion,
        exportedAt: res.data.exportedAt,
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

  async function handleSignOut() {
    clearProfile();
    await logout();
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

      clearProfile();
      if (uidToClean) {
        await completeAccountDeletionCleanup(uidToClean);
      }

      setDeleteOpen(false);
      setDeletePassword('');
      setDeleteConfirmation('');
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Conta e preferências"
        description="Gerencie perfil, leitura confortável, lembretes, sincronização e portabilidade dos seus dados."
        badge={
          <Badge variant={authMode === 'firebase' ? 'success' : 'secondary'}>
            {authMode === 'firebase' ? 'Conectado' : 'Dev local'}
          </Badge>
        }
      />

      <section
        aria-label="Resumo do perfil"
        className="reading-feature rounded-2xl border border-feature bg-feature p-5 text-feature-foreground sm:p-6"
      >
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            {user?.photoURL && !avatarLoadError ? (
              <img
                src={user.photoURL}
                alt={heroName}
                width={64}
                height={64}
                onError={() => setAvatarLoadError(true)}
                className="h-16 w-16 shrink-0 rounded-2xl border border-feature-accent/35 object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-feature-accent/35 bg-white/10 font-serif text-xl font-semibold tracking-tight text-feature-foreground"
              >
                {heroInitials}
              </span>
            )}

            <div className="min-w-0 space-y-2">
              <div className="space-y-0.5">
                <h2 className="truncate font-serif text-2xl font-semibold leading-tight text-feature-foreground sm:text-3xl">
                  {heroName}
                </h2>
                <p className="truncate text-sm text-feature-muted">{heroEmail}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={accountVerifiedBadge.variant}>
                  <ShieldCheck aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{accountVerifiedBadge.label}</span>
                </Badge>
                <Badge
                  variant="outline"
                  className="border-feature-accent/35 bg-white/10 text-feature-foreground"
                >
                  {providerLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-feature-accent/35 bg-white/10 text-feature-foreground"
                >
                  <Cloud aria-hidden="true" className="h-3.5 w-3.5 text-feature-accent" />
                  <span>{syncSummary.label}</span>
                </Badge>
              </div>

              <p className="font-metric text-xs text-feature-muted">
                {timezoneInput} · Bíblia {translationInput}
                {emulatorMode
                  ? ' · Auth Emulator'
                  : firebaseConfigured
                    ? ' · Nuvem ativa'
                    : ' · Modo local'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 lg:shrink-0">
            <Button type="button" variant="secondary" onClick={openEditProfile}>
              <Pencil className="h-4 w-4" />
              <span>Editar perfil</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={syncingQueue || authState === 'expired'}
              onClick={() => void syncNow()}
              className="border-feature-accent/40 bg-white/10 text-feature-foreground hover:bg-white/20 hover:text-feature-foreground"
            >
              <RefreshCw className={cn('h-4 w-4', syncingQueue && 'animate-spin')} />
              <span>{syncingQueue ? 'Sincronizando…' : 'Sincronizar'}</span>
            </Button>
          </div>
        </div>

        {emailProviderUser && !isEmailVerified ? (
          <div className="mt-4 flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning-subtle/90 p-3.5 text-xs text-warning-foreground sm:flex-row sm:items-center sm:justify-between">
            <p className="font-medium">
              Confirme seu endereço de e-mail para proteger a recuperação de acesso da sua conta.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={verificationBusy}
                onClick={() => void handleResendVerification()}
                className="bg-card text-foreground"
              >
                <MailCheck className="h-3.5 w-3.5" />
                <span>Reenviar verificação</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={verificationBusy}
                onClick={() => void handleRefreshVerification()}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Já verifiquei</span>
              </Button>
            </div>
          </div>
        ) : null}

        {verificationNotice ? (
          <Alert tone="info" className="mt-4">
            {verificationNotice}
          </Alert>
        ) : null}
        {error ? (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        ) : null}
        {profileLoadError ? (
          <Alert tone="warning" className="mt-4">
            {profileLoadError}
          </Alert>
        ) : null}
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <Card id="account-profile-editor">
            <Collapsible open={editProfileOpen} onOpenChange={setEditProfileOpen}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <CardTitle className="flex items-center gap-2">
                      <UserCog aria-hidden="true" className="h-4 w-4 text-primary" />
                      <span>Editar perfil e região</span>
                    </CardTitle>
                    <CardDescription>
                      Nome exibido, fuso horário do calendário, idioma e tradução bíblica padrão.
                    </CardDescription>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    aria-expanded={editProfileOpen}
                    onClick={() => setEditProfileOpen((prev) => !prev)}
                  >
                    {editProfileOpen ? (
                      <>
                        <ChevronUp className="h-4 w-4" />
                        <span>Recolher</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-4 w-4" />
                        <span>Editar</span>
                      </>
                    )}
                  </Button>
                </div>
              </CardHeader>

              <CollapsibleContent>
                <CardContent>
                  {profileLoading && !profile ? (
                    <p className="text-sm text-muted-foreground">Carregando dados do perfil...</p>
                  ) : (
                    <form onSubmit={handleSaveProfile} className="space-y-4">
                      <Field>
                        <Label htmlFor="profile-display-name">Nome de exibição</Label>
                        <Input
                          ref={displayNameInputRef}
                          id="profile-display-name"
                          value={displayNameInput}
                          maxLength={80}
                          placeholder="Como você quer ser chamado"
                          onChange={(e) => setDisplayNameInput(e.target.value)}
                        />
                      </Field>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Label htmlFor="profile-timezone">
                            Fuso horário (calendário e metas)
                          </Label>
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
                        <Select value={timezoneInput} onValueChange={setTimezoneInput}>
                          <SelectTrigger id="profile-timezone">
                            <SelectValue placeholder="Selecione um fuso horário" />
                          </SelectTrigger>
                          <SelectContent>
                            {timezoneOptions.map((tz) => (
                              <SelectItem key={tz.value} value={tz.value}>
                                {tz.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field>
                          <Label htmlFor="profile-locale">Idioma</Label>
                          <Select
                            value={localeInput}
                            onValueChange={(value) => setLocaleInput(value as UserLocale)}
                          >
                            <SelectTrigger id="profile-locale">
                              <SelectValue placeholder="Selecione o idioma" />
                            </SelectTrigger>
                            <SelectContent>
                              {USER_LOCALE_VALUES.map((loc) => (
                                <SelectItem key={loc} value={loc}>
                                  {USER_LOCALE_LABELS[loc]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>

                        <Field>
                          <Label htmlFor="profile-bible-translation">Tradução bíblica padrão</Label>
                          <Select
                            value={translationInput}
                            onValueChange={(value) =>
                              setTranslationInput(value as BibleTranslationPreference)
                            }
                          >
                            <SelectTrigger id="profile-bible-translation">
                              <SelectValue placeholder="Selecione a tradução" />
                            </SelectTrigger>
                            <SelectContent>
                              {BIBLE_TRANSLATION_VALUES.map((tr) => (
                                <SelectItem key={tr} value={tr}>
                                  {BIBLE_TRANSLATION_LABELS[tr]}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                      </div>

                      {profileError ? <Alert tone="error">{profileError}</Alert> : null}
                      {profileSuccess ? <Alert tone="success">{profileSuccess}</Alert> : null}

                      <Button type="submit" disabled={profileSaving} className="w-full sm:w-auto">
                        <Save className="h-4 w-4" />
                        <span>{profileSaving ? 'Salvando...' : 'Salvar perfil e região'}</span>
                      </Button>
                    </form>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Collapsible>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle>Aparência e leitura confortável</CardTitle>
                  <CardDescription>
                    Personalize tema visual, escala editorial para leitura prolongada e exibição da
                    sequência no Início.
                  </CardDescription>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Palette aria-hidden="true" className="h-4 w-4" />
                </span>
              </div>
            </CardHeader>

            <CardContent className="space-y-5">
              <div className="space-y-2">
                <p className="text-xs font-medium text-foreground">Tema da interface</p>
                <ThemeVisualPicker
                  value={theme}
                  disabled={appearanceSaving}
                  onChange={(nextTheme) => void handleSelectTheme(nextTheme)}
                />
              </div>

              <div className="divide-y divide-border/80 rounded-xl border border-border/80 bg-surface-subtle/50">
                <div className="flex min-h-[56px] items-center justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0 space-y-0.5">
                    <Label
                      htmlFor="pref-comfortable-reading"
                      className="cursor-pointer text-sm font-semibold text-foreground"
                    >
                      Modo de leitura confortável
                    </Label>
                    <p
                      id="pref-comfortable-reading-desc"
                      className="text-xs leading-relaxed text-muted-foreground"
                    >
                      Amplia a tipografia editorial e aumenta o espaçamento entre linhas na Web e no
                      celular.
                    </p>
                  </div>
                  <Switch
                    id="pref-comfortable-reading"
                    ariaDescribedBy="pref-comfortable-reading-desc"
                    checked={comfortableReading}
                    disabled={appearanceSaving}
                    onCheckedChange={(checked) => void handleToggleComfortableReading(checked)}
                  />
                </div>

                <div className="flex min-h-[56px] items-center justify-between gap-4 px-4 py-3.5">
                  <div className="min-w-0 space-y-0.5">
                    <Label
                      htmlFor="pref-show-home-streak"
                      className="cursor-pointer text-sm font-semibold text-foreground"
                    >
                      Exibir sequência no Início
                    </Label>
                    <p
                      id="pref-show-home-streak-desc"
                      className="text-xs leading-relaxed text-muted-foreground"
                    >
                      Mostra o contador de dias consecutivos e o resumo de 7 dias na tela inicial.
                    </p>
                  </div>
                  <Switch
                    id="pref-show-home-streak"
                    ariaDescribedBy="pref-show-home-streak-desc"
                    checked={showHomeStreak}
                    disabled={appearanceSaving}
                    onCheckedChange={(checked) => void handleToggleShowHomeStreak(checked)}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-border/80 bg-card p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Sparkles aria-hidden="true" className="h-3.5 w-3.5 text-primary" />
                    <span>Pré-visualização tipográfica</span>
                  </span>
                  <Badge variant={comfortableReading ? 'success' : 'secondary'}>
                    {comfortableReading ? 'Confortável (+12,5%)' : 'Escala padrão'}
                  </Badge>
                </div>
                <p className="font-serif text-lg font-semibold text-foreground">
                  Salmos 119:105 · Lâmpada para os meus pés
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Superfícies de baixo brilho em papel azul com entrelinha generosa reduzem a fadiga
                  visual durante planos bíblicos e leituras longas.
                </p>
              </div>

              {appearanceError ? <Alert tone="warning">{appearanceError}</Alert> : null}
              {appearanceSuccess ? <Alert tone="success">{appearanceSuccess}</Alert> : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Bell aria-hidden="true" className="h-4 w-4 text-primary" />
                    <span>Lembretes diários e semanais</span>
                  </CardTitle>
                  <CardDescription>
                    Defina horários para leitura bíblica e resumo semanal de metas.
                  </CardDescription>
                </div>
                <Badge variant={dailyEnabledInput || weeklyEnabledInput ? 'secondary' : 'outline'}>
                  {reminderSummaryText}
                </Badge>
              </div>
            </CardHeader>

            <CardContent>
              <form onSubmit={handleSaveRemindersSubmit} className="space-y-4">
                <div className="space-y-3 rounded-xl border border-border/80 bg-surface-subtle/50 p-4">
                  <div className="flex min-h-[48px] items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <Label
                        htmlFor="pref-daily-reminder-enabled"
                        className="cursor-pointer text-sm font-semibold text-foreground"
                      >
                        Lembrete diário de leitura bíblica
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Convite diário no horário escolhido para manter seu plano bíblico em dia.
                      </p>
                    </div>
                    <Switch
                      id="pref-daily-reminder-enabled"
                      checked={dailyEnabledInput}
                      disabled={remindersSaving}
                      onCheckedChange={(checked) => {
                        setDailyEnabledInput(checked);
                        void persistReminders({ dailyEnabled: checked });
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-end">
                    <Field>
                      <Label htmlFor="pref-daily-reminder-time">Horário diário</Label>
                      <Input
                        id="pref-daily-reminder-time"
                        type="time"
                        value={dailyTimeInput}
                        disabled={remindersSaving}
                        onChange={(e) => setDailyTimeInput(e.target.value)}
                      />
                    </Field>
                    <div className="flex flex-wrap gap-1.5">
                      {REMINDER_TIME_PRESETS.slice(0, 6).map((preset) => (
                        <Button
                          key={preset}
                          type="button"
                          size="sm"
                          variant={dailyTimeInput === preset ? 'secondary' : 'outline'}
                          aria-pressed={dailyTimeInput === preset}
                          disabled={remindersSaving}
                          onClick={() => setDailyTimeInput(preset)}
                          className="min-h-9 font-metric"
                        >
                          {preset}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border border-border/80 bg-surface-subtle/50 p-4">
                  <div className="flex min-h-[48px] items-center justify-between gap-4">
                    <div className="min-w-0 space-y-0.5">
                      <Label
                        htmlFor="pref-weekly-summary-enabled"
                        className="cursor-pointer text-sm font-semibold text-foreground"
                      >
                        Resumo semanal de metas
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        Receba um lembrete semanal para revisar páginas lidas, sessões e marcos.
                      </p>
                    </div>
                    <Switch
                      id="pref-weekly-summary-enabled"
                      checked={weeklyEnabledInput}
                      disabled={remindersSaving}
                      onCheckedChange={(checked) => {
                        setWeeklyEnabledInput(checked);
                        void persistReminders({ weeklyEnabled: checked });
                      }}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-foreground">Dia da semana</p>
                    <ToggleGroup
                      type="single"
                      aria-label="Dia da semana do resumo semanal"
                      value={String(weeklyDayInput)}
                      onValueChange={(value) => {
                        if (!value) return;
                        setWeeklyDayInput(Number(value) as WeeklySummaryDay);
                      }}
                      className="gap-1.5"
                    >
                      {WEEKLY_SUMMARY_DAY_OPTIONS.map((day) => (
                        <ToggleGroupItem
                          key={day.value}
                          value={String(day.value)}
                          disabled={remindersSaving}
                          className="min-h-9 border border-border bg-card px-3 text-xs data-[state=on]:border-primary/40 data-[state=on]:bg-secondary data-[state=on]:text-secondary-foreground data-[state=on]:ring-0"
                        >
                          {day.shortLabel}
                        </ToggleGroupItem>
                      ))}
                    </ToggleGroup>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-end">
                    <Field>
                      <Label htmlFor="pref-weekly-summary-time">Horário semanal</Label>
                      <Input
                        id="pref-weekly-summary-time"
                        type="time"
                        value={weeklyTimeInput}
                        disabled={remindersSaving}
                        onChange={(e) => setWeeklyTimeInput(e.target.value)}
                      />
                    </Field>
                    <div className="flex flex-wrap gap-1.5">
                      {(['08:00', '12:00', '19:00', '21:00', '22:00'] as const).map((preset) => (
                        <Button
                          key={preset}
                          type="button"
                          size="sm"
                          variant={weeklyTimeInput === preset ? 'secondary' : 'outline'}
                          aria-pressed={weeklyTimeInput === preset}
                          disabled={remindersSaving}
                          onClick={() => setWeeklyTimeInput(preset)}
                          className="min-h-9 font-metric"
                        >
                          {preset}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-muted-foreground">
                  As preferências ficam salvas na sua conta e disparam notificações locais
                  programadas automaticamente no aplicativo Bookself para celular.
                </p>

                {remindersError ? <Alert tone="error">{remindersError}</Alert> : null}
                {remindersSuccess ? <Alert tone="success">{remindersSuccess}</Alert> : null}

                <Button type="submit" disabled={remindersSaving}>
                  <Save className="h-4 w-4" />
                  <span>{remindersSaving ? 'Salvando lembretes…' : 'Salvar lembretes'}</span>
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle>Sincronização na nuvem</CardTitle>
                  <CardDescription>{syncSummary.detail}</CardDescription>
                </div>
                <Badge
                  variant={
                    syncSummary.tone === 'destructive'
                      ? 'destructive'
                      : syncSummary.tone === 'warning'
                        ? 'warning'
                        : syncSummary.tone === 'success'
                          ? 'success'
                          : 'info'
                  }
                >
                  {syncSummary.label}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-4">
              <dl className="grid grid-cols-2 gap-3 rounded-xl border border-border/80 bg-surface-subtle/60 p-3 text-xs">
                <div>
                  <dt className="text-muted-foreground">Conectividade</dt>
                  <dd className="mt-0.5 font-semibold text-foreground">{connectivityLabel}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Sessão</dt>
                  <dd
                    className={cn(
                      'mt-0.5 font-semibold',
                      authState === 'expired' ? 'text-destructive' : 'text-foreground',
                    )}
                  >
                    {authLabel}
                  </dd>
                </div>
              </dl>

              {authState === 'expired' ? (
                <Alert tone="error">
                  <div className="space-y-2">
                    <p>Sua sessão expirou. Entre novamente para retomar a sincronização.</p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void reauthenticateExpiredSession()}
                    >
                      Entrar novamente
                    </Button>
                  </div>
                </Alert>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={syncingQueue}
                  onClick={() => void syncNow()}
                >
                  <RefreshCw className={cn('h-4 w-4', syncingQueue && 'animate-spin')} />
                  <span>{syncingQueue ? 'Sincronizando…' : 'Sincronizar agora'}</span>
                </Button>
              )}

              {pendingOperations.length > 0 ? (
                <div className="space-y-2 border-t border-border/80 pt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Fila pendente ({pendingOperations.length})
                  </p>
                  <ul className="space-y-2">
                    {pendingOperations.map((op) => {
                      const isBusy = busyOpId === op.id;
                      return (
                        <li
                          key={op.id}
                          className="rounded-xl border border-border/80 bg-surface-subtle/40 p-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-foreground">{op.label}</p>
                            <Badge
                              variant={
                                op.status === 'conflict' || op.status === 'failed'
                                  ? 'destructive'
                                  : op.status === 'syncing'
                                    ? 'info'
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle>Portabilidade de dados</CardTitle>
                  <CardDescription>
                    Exporte sua conta em JSON/CSV ou importe livros via planilha CSV.
                  </CardDescription>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
                  <Download aria-hidden="true" className="h-4 w-4" />
                </span>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                disabled={exportingJson}
                onClick={() => void handleExportJson()}
              >
                <Download className="h-4 w-4" />
                <span>
                  {exportingJson ? 'Gerando exportação JSON…' : 'Exportar conta completa (JSON)'}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                className="w-full justify-start"
                disabled={exportingCsv}
                onClick={() => void handleExportCsv()}
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>
                  {exportingCsv ? 'Gerando planilha CSV…' : 'Exportar biblioteca completa (CSV)'}
                </span>
              </Button>

              {exportError ? <Alert tone="error">{exportError}</Alert> : null}

              {lastExportSummary ? (
                <div className="space-y-1 rounded-xl border border-border/80 bg-surface-subtle/60 p-3 text-xs text-muted-foreground">
                  <p className="flex items-center gap-1.5 font-semibold text-foreground">
                    <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                    <span>JSON v{lastExportSummary.schemaVersion} baixado</span>
                  </p>
                  <p>
                    {lastExportSummary.counts.books} livros · {lastExportSummary.counts.mediaItems}{' '}
                    mídias · {lastExportSummary.counts.collections} estantes ·{' '}
                    {lastExportSummary.counts.readingSessions} sessões ·{' '}
                    {lastExportSummary.counts.biblePlans} planos.
                  </p>
                </div>
              ) : null}

              {lastCsvSummary ? (
                <div className="space-y-1 rounded-xl border border-border/80 bg-surface-subtle/60 p-3 text-xs text-muted-foreground">
                  <p className="flex items-center gap-1.5 font-semibold text-foreground">
                    <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-success" />
                    <span>{lastCsvSummary.filename} baixado</span>
                  </p>
                  <p>
                    {lastCsvSummary.booksCount} livros e {lastCsvSummary.mediaCount} mídias
                    exportados em CSV.
                  </p>
                </div>
              ) : null}

              <div className="pt-1">
                <BookCsvImport />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Privacidade, termos e sessão</CardTitle>
              <CardDescription>
                Documentos legais da conta e encerramento seguro da sessão neste navegador.
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3">
              <div className="divide-y divide-border/80 overflow-hidden rounded-xl border border-border/80 bg-surface-subtle/40">
                <Link
                  href="/privacidade"
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-surface-subtle"
                >
                  <span className="flex items-center gap-2.5">
                    <ShieldCheck aria-hidden="true" className="h-4 w-4 text-primary" />
                    <span>Política de Privacidade</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                </Link>
                <Link
                  href="/termos"
                  className="flex min-h-12 items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-foreground transition-colors hover:bg-surface-subtle"
                >
                  <span className="flex items-center gap-2.5">
                    <FileText aria-hidden="true" className="h-4 w-4 text-primary" />
                    <span>Termos de Uso</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 text-muted-foreground" />
                </Link>
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void handleSignOut()}
              >
                <LogOut className="h-4 w-4" />
                <span>
                  {authMode === 'firebase' ? 'Sair da conta Firebase' : 'Sair da sessão local'}
                </span>
              </Button>
            </CardContent>
          </Card>

          <Card className="border-destructive/35">
            <CardHeader>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-destructive-foreground">Excluir conta</CardTitle>
                  <CardDescription>
                    Apaga permanentemente seus livros, mídias, estantes, histórico e acesso.
                  </CardDescription>
                </div>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-destructive-subtle text-destructive-foreground">
                  <ShieldAlert aria-hidden="true" className="h-4 w-4" />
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
                  <span>Solicitar exclusão da conta</span>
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
                      <span>
                        {deletingAccount ? 'Excluindo conta...' : 'Excluir permanentemente'}
                      </span>
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
