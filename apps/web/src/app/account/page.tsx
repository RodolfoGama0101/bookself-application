'use client';

import {
  type BibleTranslationPreference,
  buildDeleteAccountCopy,
  DEFAULT_DAILY_REMINDER_TIME,
  DEFAULT_WEEKLY_SUMMARY_DAY,
  DEFAULT_WEEKLY_SUMMARY_TIME,
  formatUserInitials,
  normalizeUserPreferences,
  resolveAuthProviderLabel,
  type ThemeMode,
  type UserLocale,
  type WeeklySummaryDay,
} from '@bookself/shared';
import {
  Bell,
  Database,
  LogOut,
  MailCheck,
  Palette,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { AccountAppearanceTab } from '@/components/account/account-appearance-tab';
import { AccountDataTab } from '@/components/account/account-data-tab';
import { AccountProfileTab } from '@/components/account/account-profile-tab';
import { AccountRemindersTab } from '@/components/account/account-reminders-tab';
import { AccountSecurityTab } from '@/components/account/account-security-tab';
import { type AccountTabId, parseAccountTab } from '@/components/account/types';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/ui/page-header';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAccountProfile } from '@/lib/account-profile-provider';
import { useAuth } from '@/lib/auth-provider';
import { useBookself } from '@/lib/bookself-provider';
import { useTheme } from '@/lib/theme-provider';
import { cn } from '@/lib/utils';

const TAB_CONFIG: ReadonlyArray<{
  id: AccountTabId;
  label: string;
  icon: typeof UserRound;
}> = [
  { id: 'perfil', label: 'Perfil', icon: UserRound },
  { id: 'aparencia', label: 'Aparência', icon: Palette },
  { id: 'lembretes', label: 'Lembretes', icon: Bell },
  { id: 'dados', label: 'Dados', icon: Database },
  { id: 'seguranca', label: 'Segurança', icon: ShieldCheck },
];

function AccountPageContent() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTab = parseAccountTab(searchParams.get('tab'));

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

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [timezoneInput, setTimezoneInput] = useState('America/Sao_Paulo');
  const [localeInput, setLocaleInput] = useState<UserLocale>('pt-BR');
  const [translationInput, setTranslationInput] = useState<BibleTranslationPreference>('ARC');

  const [dailyEnabledInput, setDailyEnabledInput] = useState(false);
  const [dailyTimeInput, setDailyTimeInput] = useState<string>(DEFAULT_DAILY_REMINDER_TIME);
  const [weeklyEnabledInput, setWeeklyEnabledInput] = useState(false);
  const [weeklyDayInput, setWeeklyDayInput] = useState<WeeklySummaryDay>(
    DEFAULT_WEEKLY_SUMMARY_DAY,
  );
  const [weeklyTimeInput, setWeeklyTimeInput] = useState<string>(DEFAULT_WEEKLY_SUMMARY_TIME);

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

  const handleTabChange = useCallback(
    (next: string) => {
      const tab = parseAccountTab(next);
      const params = new URLSearchParams(searchParams.toString());
      if (tab === 'perfil') {
        params.delete('tab');
      } else {
        params.set('tab', tab);
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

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
    Boolean(user) &&
    (profile?.authProvider === 'password' ||
      Boolean(user?.providerData.some((item) => item.providerId === 'password')));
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
  const environmentLabel = emulatorMode
    ? 'Auth Emulator'
    : firebaseConfigured
      ? 'Nuvem ativa'
      : 'Modo local';
  const verificationBadge =
    authMode === 'dev'
      ? { label: 'Sessão local', variant: 'secondary' as const }
      : isEmailVerified || profile?.authProvider === 'google.com'
        ? { label: 'Conta verificada', variant: 'success' as const }
        : { label: 'Verificação pendente', variant: 'warning' as const };

  async function handleSaveProfile() {
    await updateProfile({
      displayName: displayNameInput.trim() || null,
      timezone: timezoneInput,
      preferences: {
        locale: localeInput,
        bibleTranslation: translationInput,
      },
    });
  }

  async function handleSelectTheme(nextTheme: ThemeMode) {
    setTheme(nextTheme);
    await updateProfile({ preferences: { theme: nextTheme } });
  }

  async function handleToggleComfortableReading(next: boolean) {
    setComfortableReading(next);
    await updateProfile({ preferences: { comfortableReading: next } });
  }

  async function handleToggleShowHomeStreak(next: boolean) {
    setShowHomeStreak(next);
    await updateProfile({ preferences: { showHomeStreak: next } });
  }

  async function handlePersistReminders(overrides?: {
    dailyEnabled?: boolean;
    dailyTime?: string;
    weeklyEnabled?: boolean;
    weeklyDay?: WeeklySummaryDay;
    weeklyTime?: string;
  }) {
    await updateProfile({
      preferences: {
        dailyBibleReminderEnabled: overrides?.dailyEnabled ?? dailyEnabledInput,
        dailyBibleReminderTime: (overrides?.dailyTime ?? dailyTimeInput).trim(),
        weeklyGoalsSummaryEnabled: overrides?.weeklyEnabled ?? weeklyEnabledInput,
        weeklyGoalsSummaryDay: overrides?.weeklyDay ?? weeklyDayInput,
        weeklyGoalsSummaryTime: (overrides?.weeklyTime ?? weeklyTimeInput).trim(),
      },
    });
  }

  async function handleResendVerification() {
    setError(null);
    setNotice(null);
    setVerificationBusy(true);
    try {
      await sendVerificationEmail();
      setNotice('E-mail de verificação enviado. Confira sua caixa de entrada e spam.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível enviar a verificação.');
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleRefreshVerification() {
    setError(null);
    setNotice(null);
    setVerificationBusy(true);
    try {
      const verified = await refreshAuthUser();
      await refreshProfile();
      setNotice(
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

  async function handleSignOut() {
    clearProfile();
    await logout();
  }

  return (
    <div className="space-y-6">
      <div className="space-y-5">
        <PageHeader
          title="Conta e preferências"
          className="border-0 pb-0"
          badge={
            <Badge variant="secondary">{authMode === 'firebase' ? 'Conectado' : 'Dev local'}</Badge>
          }
        />

        <section
          aria-label="Resumo da conta"
          className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            {user?.photoURL && !avatarLoadError ? (
              <img
                src={user.photoURL}
                alt={heroName}
                width={48}
                height={48}
                onError={() => setAvatarLoadError(true)}
                className="h-12 w-12 shrink-0 rounded-full border border-border object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-base font-semibold text-foreground"
              >
                {heroInitials}
              </span>
            )}

            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold leading-tight text-foreground">
                  {heroName}
                </h2>
                <Badge variant={verificationBadge.variant}>{verificationBadge.label}</Badge>
              </div>
              <p className="truncate text-xs text-muted-foreground">
                {heroName === heroEmail ? providerLabel : `${heroEmail} · ${providerLabel}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={syncingQueue || authState === 'expired'}
              onClick={() => void syncNow()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', syncingQueue && 'animate-spin')} />
              <span>{syncingQueue ? 'Sincronizando…' : 'Sincronizar'}</span>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => void handleSignOut()}>
              <LogOut className="h-3.5 w-3.5" />
              <span>
                {authMode === 'firebase' ? 'Sair da conta Firebase' : 'Sair da sessão local'}
              </span>
            </Button>
          </div>
        </section>

        {emailProviderUser && !isEmailVerified ? (
          <div className="flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning-subtle/80 p-3.5 text-xs text-warning-foreground sm:flex-row sm:items-center sm:justify-between">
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

        {notice ? <Alert tone="info">{notice}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {profileLoadError ? <Alert tone="warning">{profileLoadError}</Alert> : null}
      </div>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList aria-label="Seções de conta e preferências">
          {TAB_CONFIG.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id}>
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span>{label}</span>
              {id === 'dados' && pendingOperations.length > 0 ? (
                <Badge variant="warning" className="px-1.5 py-0 text-[10px]">
                  {pendingOperations.length}
                </Badge>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="perfil">
          <AccountProfileTab
            loading={profileLoading}
            hasProfile={Boolean(profile)}
            displayName={displayNameInput}
            timezone={timezoneInput}
            locale={localeInput}
            bibleTranslation={translationInput}
            onDisplayNameChange={setDisplayNameInput}
            onTimezoneChange={setTimezoneInput}
            onLocaleChange={setLocaleInput}
            onBibleTranslationChange={setTranslationInput}
            onSave={handleSaveProfile}
          />
        </TabsContent>

        <TabsContent value="aparencia">
          <AccountAppearanceTab
            theme={theme}
            comfortableReading={comfortableReading}
            showHomeStreak={showHomeStreak}
            onSelectTheme={handleSelectTheme}
            onToggleComfortableReading={handleToggleComfortableReading}
            onToggleShowHomeStreak={handleToggleShowHomeStreak}
          />
        </TabsContent>

        <TabsContent value="lembretes">
          <AccountRemindersTab
            dailyEnabled={dailyEnabledInput}
            dailyTime={dailyTimeInput}
            weeklyEnabled={weeklyEnabledInput}
            weeklyDay={weeklyDayInput}
            weeklyTime={weeklyTimeInput}
            onDailyEnabledChange={setDailyEnabledInput}
            onDailyTimeChange={setDailyTimeInput}
            onWeeklyEnabledChange={setWeeklyEnabledInput}
            onWeeklyDayChange={setWeeklyDayInput}
            onWeeklyTimeChange={setWeeklyTimeInput}
            onPersist={handlePersistReminders}
          />
        </TabsContent>

        <TabsContent value="dados">
          <AccountDataTab
            getToken={getToken}
            connectivity={connectivity}
            authState={authState}
            syncSummary={syncSummary}
            pendingOperations={pendingOperations}
            syncingQueue={syncingQueue}
            onSyncNow={syncNow}
            onRetryOperation={retryOperation}
            onDiscardOperation={discardOperation}
            onReauthenticateExpiredSession={reauthenticateExpiredSession}
          />
        </TabsContent>

        <TabsContent value="seguranca">
          <AccountSecurityTab
            authMode={authMode}
            authProvider={profile?.authProvider}
            providerLabel={providerLabel}
            emailProviderUser={emailProviderUser}
            isEmailVerified={isEmailVerified}
            environmentLabel={environmentLabel}
            verificationBadge={verificationBadge}
            deleteCopy={deleteCopy}
            uidToClean={profile?.uid || user?.uid || devUid}
            getToken={getToken}
            onResendVerification={handleResendVerification}
            onRefreshVerification={handleRefreshVerification}
            verificationBusy={verificationBusy}
            onReauthenticateWithPassword={reauthenticateWithPassword}
            onReauthenticateWithGoogle={reauthenticateWithGoogle}
            onClearProfile={clearProfile}
            onCompleteAccountDeletionCleanup={completeAccountDeletionCleanup}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function AccountPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <Skeleton className="h-10 w-56 rounded-lg" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-11 w-full rounded-lg" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      }
    >
      <AccountPageContent />
    </Suspense>
  );
}
