import type { components } from '@bookself/api-client';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  BIBLE_TRANSLATION_VALUES,
  type BibleTranslationPreference,
  buildAccountExportFilename,
  buildDeleteAccountCopy,
  buildLibraryExportCsv,
  buildLibraryExportCsvFilename,
  COMMON_TIMEZONES,
  type CreateBookInput,
  DEFAULT_DAILY_REMINDER_TIME,
  DEFAULT_WEEKLY_SUMMARY_DAY,
  DEFAULT_WEEKLY_SUMMARY_TIME,
  DESIGN_TOKENS,
  detectDeviceTimezone,
  extractApiErrorMessage,
  formatReminderSummary,
  formatUserInitials,
  importBookIdentity,
  isValidDeleteConfirmation,
  isValidReminderTime,
  mapBookHeaders,
  normalizeUserPreferences,
  parseBookCsvText,
  prepareBookRow,
  resolveAuthProviderLabel,
  SyncMutationError,
  type ThemeMode,
  USER_LOCALE_LABELS,
  USER_LOCALE_VALUES,
  type UserLocale,
  type WeeklySummaryDay,
} from '@bookself/shared';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { AccountTabs, type MobileAccountTabId } from '../../src/components/account/account-tabs';
import {
  MobileAccountAppearanceTab,
  THEME_CARDS,
  ThemeMiniPreview,
} from '../../src/components/account/mobile-account-appearance-tab';
import {
  MobileAccountDataTab,
  type ParsedMobileCsvRow,
} from '../../src/components/account/mobile-account-data-tab';
import { MobileAccountRemindersTab } from '../../src/components/account/mobile-account-reminders-tab';
import { MobileAccountSecurityTab } from '../../src/components/account/mobile-account-security-tab';
import { MobileJsonImportSheet } from '../../src/components/mobile-json-import-sheet';
import {
  AlertBanner,
  Badge,
  Button,
  FilterChip,
  InputField,
  PageHeader,
  ScreenScrollView,
  SettingsSection,
  Sheet,
  SkeletonBox,
  SwitchField,
} from '../../src/components/ui';
import { useMobileAccountProfile } from '../../src/lib/account-profile-context';
import { createMobileApiClient, getMobileWebBaseUrl } from '../../src/lib/api';
import { useMobileAuth } from '../../src/lib/auth-context';
import { MobileAuthError } from '../../src/lib/auth-helpers';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import { exportTextFile, pickTextFile } from '../../src/lib/file-io';
import {
  cancelAllBookselfReminders,
  type ReminderSyncResult,
  syncMobileReminderNotifications,
} from '../../src/lib/reminders';
import { useMobileTheme } from '../../src/lib/theme-provider';

WebBrowser.maybeCompleteAuthSession();

type AccountExport = components['schemas']['AccountExport'];

function parseMobileCsvBooks(rawText: string): ParsedMobileCsvRow[] {
  const matrix = parseBookCsvText(rawText);
  if (matrix.length < 2) {
    throw new Error('Inclua um cabeçalho e ao menos 1 livro abaixo dele.');
  }
  const mapping = mapBookHeaders(matrix[0] ?? []);
  if (mapping.title < 0 || mapping.author < 0 || mapping.totalPages < 0) {
    throw new Error('Cabeçalho deve conter as colunas titulo, autor e paginas.');
  }

  const seenIdentities = new Set<string>();
  return matrix.slice(1, 51).map((cols, index) => {
    const prepared = prepareBookRow(cols, mapping);
    if ('error' in prepared) {
      return {
        lineNumber: index + 2,
        error: prepared.error,
      };
    }
    const identity = importBookIdentity(
      prepared.book.title,
      prepared.book.author,
      prepared.book.isbn,
    );
    if (seenIdentities.has(identity)) {
      return {
        lineNumber: index + 2,
        error: 'Livro duplicado neste arquivo CSV.',
      };
    }
    seenIdentities.add(identity);
    return {
      lineNumber: index + 2,
      book: prepared.book,
    };
  });
}

export default function AccountTabScreen() {
  const {
    user,
    authMode,
    googleAuthConfigured,
    emulatorMode,
    persistenceKind,
    getAuthToken,
    sendVerificationEmail,
    refreshAuthUser,
    reauthenticateWithPassword,
    reauthenticateWithGoogleCredential,
    reauthenticateWithGooglePopup,
    completeAccountDeletionCleanup,
    signOutAccount,
  } = useMobileAuth();
  const {
    syncingQueue,
    syncNow,
    pendingOperations,
    books,
    mediaItems,
    collections,
    readingSessions,
    plans,
    dashboardSummary,
    addBook,
  } = useBookselfMobile();
  const {
    mode,
    colorTheme,
    setMode,
    colors,
    comfortableReading,
    setComfortableReading,
    setShowHomeStreak,
    scaleFont,
    scaleLineHeight,
  } = useMobileTheme();
  const {
    profile,
    loading: profileLoading,
    error: profileLoadError,
    refreshProfile,
    updateProfile,
    clearProfile,
  } = useMobileAccountProfile();

  const [activeTab, setActiveTab] = useState<MobileAccountTabId>('perfil');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  const [displayNameInput, setDisplayNameInput] = useState('');
  const [timezoneInput, setTimezoneInput] = useState('America/Sao_Paulo');
  const [localeInput, setLocaleInput] = useState<UserLocale>('pt-BR');
  const [translationInput, setTranslationInput] = useState<BibleTranslationPreference>('ARC');

  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [appearanceNotice, setAppearanceNotice] = useState<{
    tone: 'success' | 'warning';
    message: string;
  } | null>(null);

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
  const [reminderSyncResult, setReminderSyncResult] = useState<ReminderSyncResult | null>(null);

  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);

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

  const [jsonImportOpen, setJsonImportOpen] = useState(false);
  const [jsonImportSummary, setJsonImportSummary] = useState<string | null>(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvImportText, setCsvImportText] = useState('');
  const [csvParsedRows, setCsvParsedRows] = useState<ParsedMobileCsvRow[]>([]);
  const [csvImportError, setCsvImportError] = useState<string | null>(null);
  const [csvImportReport, setCsvImportReport] = useState<string | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);

  const [legalSheet, setLegalSheet] = useState<'privacy' | 'terms' | null>(null);

  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const persistenceLabel =
    persistenceKind === 'react-native-async-storage'
      ? 'Persistência nativa'
      : persistenceKind === 'browser-local'
        ? 'Persistência local'
        : 'Sessão em memória';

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

  const isEmailVerified = profile?.emailVerified ?? user?.emailVerified ?? false;
  const isPasswordProvider =
    (profile?.authProvider ?? 'password') === 'password' ||
    Boolean(user?.providerData.some((item) => item.providerId === 'password'));

  const heroName =
    profile?.displayName?.trim() ||
    user?.displayName?.trim() ||
    profile?.email?.trim() ||
    user?.email?.trim() ||
    'Leitor Bookself';
  const heroEmail = profile?.email?.trim() || user?.email?.trim() || 'Sem e-mail';
  const heroInitials = formatUserInitials(
    profile?.displayName || user?.displayName,
    profile?.email || user?.email,
  );
  const providerLabel = resolveAuthProviderLabel(profile?.authProvider ?? 'password');
  const reminderSummaryText = formatReminderSummary({
    dailyBibleReminderEnabled: dailyEnabledInput,
    dailyBibleReminderTime: dailyTimeInput,
    weeklyGoalsSummaryEnabled: weeklyEnabledInput,
    weeklyGoalsSummaryDay: weeklyDayInput,
    weeklyGoalsSummaryTime: weeklyTimeInput,
  });

  async function handleSaveProfile() {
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
      setProfileSuccess('Perfil e preferências regionais salvos.');
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Não foi possível salvar o perfil.');
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleSelectTheme(nextMode: ThemeMode) {
    setAppearanceNotice(null);
    setMode(nextMode);
    if (authMode !== 'firebase' || !user) return;
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { theme: nextMode } });
      setAppearanceNotice({ tone: 'success', message: 'Tema atualizado na sua conta.' });
    } catch (err) {
      setAppearanceNotice({
        tone: 'warning',
        message:
          err instanceof Error
            ? err.message
            : 'Tema aplicado neste aparelho, mas falhou ao sincronizar.',
      });
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function handleToggleComfortableReading(next: boolean) {
    setAppearanceNotice(null);
    setComfortableReading(next);
    if (authMode !== 'firebase' || !user) return;
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { comfortableReading: next } });
      setAppearanceNotice({
        tone: 'success',
        message: next
          ? 'Modo de leitura confortável ativado.'
          : 'Modo de leitura confortável desativado.',
      });
    } catch (err) {
      setAppearanceNotice({
        tone: 'warning',
        message:
          err instanceof Error
            ? err.message
            : 'Aplicado localmente, mas falhou ao sincronizar na nuvem.',
      });
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function handleToggleShowHomeStreak(next: boolean) {
    setAppearanceNotice(null);
    setShowHomeStreak(next);
    if (authMode !== 'firebase' || !user) return;
    setAppearanceSaving(true);
    try {
      await updateProfile({ preferences: { showHomeStreak: next } });
      setAppearanceNotice({
        tone: 'success',
        message: next ? 'Sequência exibida no Início.' : 'Sequência ocultada no Início.',
      });
    } catch (err) {
      setAppearanceNotice({
        tone: 'warning',
        message:
          err instanceof Error
            ? err.message
            : 'Aplicado localmente, mas falhou ao sincronizar na nuvem.',
      });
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
      const updated = await updateProfile({
        preferences: {
          dailyBibleReminderEnabled: nextDailyEnabled,
          dailyBibleReminderTime: nextDailyTime,
          weeklyGoalsSummaryEnabled: nextWeeklyEnabled,
          weeklyGoalsSummaryDay: nextWeeklyDay,
          weeklyGoalsSummaryTime: nextWeeklyTime,
        },
      });
      const syncOutcome = await syncMobileReminderNotifications(
        normalizeUserPreferences(updated.preferences),
        { requestPermission: nextDailyEnabled || nextWeeklyEnabled },
      );
      setReminderSyncResult(syncOutcome);
      if (syncOutcome.status === 'synced') {
        setRemindersSuccess('Lembretes salvos e agendados neste aparelho.');
      } else if (syncOutcome.status === 'disabled') {
        setRemindersSuccess('Lembretes desativados na sua conta.');
      } else if (syncOutcome.status === 'unsupported') {
        setRemindersSuccess('Preferências salvas na conta. Agendamento ativo no app iOS/Android.');
      } else {
        setRemindersSuccess('Preferências salvas na conta.');
      }
    } catch (err) {
      setRemindersError(
        err instanceof Error ? err.message : 'Não foi possível salvar os lembretes.',
      );
    } finally {
      setRemindersSaving(false);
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
      await refreshProfile();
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

  async function handleExportJson() {
    setExportError(null);
    setExportingJson(true);
    try {
      const client = createMobileApiClient(() => getAuthToken());
      const res = await client.GET('/v1/me/export');
      if (res.error || !res.data) {
        throw new Error(extractApiErrorMessage(res.error, 'Falha ao exportar os dados da conta.'));
      }
      const filename = buildAccountExportFilename();
      await exportTextFile(filename, JSON.stringify(res.data, null, 2), 'application/json');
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
      const client = createMobileApiClient(() => getAuthToken());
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
      await exportTextFile(filename, csvText, 'text/csv');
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

  async function handlePickCsvFile() {
    setCsvImportError(null);
    setCsvImportReport(null);
    try {
      const picked = await pickTextFile(['text/csv', 'text/comma-separated-values', 'text/plain']);
      if (!picked) return;
      setCsvImportText(picked.content);
      setCsvParsedRows(parseMobileCsvBooks(picked.content));
    } catch (err) {
      setCsvImportError(
        err instanceof Error ? err.message : 'Não foi possível ler o arquivo CSV selecionado.',
      );
    }
  }

  function handleAnalyzeCsv() {
    setCsvImportError(null);
    setCsvImportReport(null);
    try {
      const parsed = parseMobileCsvBooks(csvImportText);
      setCsvParsedRows(parsed);
    } catch (err) {
      setCsvParsedRows([]);
      setCsvImportError(err instanceof Error ? err.message : 'Não foi possível interpretar o CSV.');
    }
  }

  async function handleConfirmCsvImport() {
    const validBooks = csvParsedRows
      .map((row) => row.book)
      .filter((item): item is CreateBookInput => item !== undefined);
    if (validBooks.length === 0) return;

    setCsvImporting(true);
    setCsvImportError(null);
    setCsvImportReport(null);
    let saved = 0;
    let queued = 0;
    let failed = 0;

    try {
      for (const item of validBooks) {
        try {
          const outcome = await addBook(item);
          if (outcome.status === 'queued') queued++;
          else saved++;
        } catch (err) {
          if (err instanceof SyncMutationError && err.status === 401) {
            throw err;
          }
          failed++;
        }
      }
      const skipped = csvParsedRows.length - validBooks.length;
      setCsvImportReport(
        `${saved} salvos, ${queued} na fila, ${skipped} ignorados` +
          (failed > 0 ? `, ${failed} falhas.` : '.'),
      );
    } catch (err) {
      setCsvImportError(err instanceof Error ? err.message : 'Falha ao importar livros do CSV.');
    } finally {
      setCsvImporting(false);
    }
  }

  async function handleConfirmSignOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      await cancelAllBookselfReminders();
      clearProfile();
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

  async function handleDeleteAccount(googleIdToken?: string) {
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
    if (provider === 'google.com' && Platform.OS !== 'web' && !googleIdToken) {
      setDeleteError(
        'Para excluir esta conta Google neste build nativo, configure os Client IDs Google ou saia e entre novamente antes de excluir.',
      );
      return;
    }

    setDeletingAccount(true);
    try {
      if (provider === 'password') {
        await reauthenticateWithPassword(deletePassword);
      } else if (provider === 'google.com') {
        if (Platform.OS === 'web') {
          await reauthenticateWithGooglePopup();
        } else if (googleIdToken) {
          await reauthenticateWithGoogleCredential(googleIdToken);
        }
      }

      const client = createMobileApiClient(() => getAuthToken(true));
      const res = await client.DELETE('/v1/me', {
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

      await cancelAllBookselfReminders();
      clearProfile();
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

  return (
    <ScreenScrollView avoidKeyboard>
      <PageHeader title="Conta e preferências" />

      {authMode === 'firebase' && user ? (
        <>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 24,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.secondary,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text
                  style={{
                    fontSize: scaleFont(16),
                    fontWeight: '600',
                    color: colors.foreground,
                  }}
                >
                  {heroInitials}
                </Text>
              </View>

              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View
                  style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: scaleFont(18),
                      lineHeight: scaleLineHeight(24),
                      fontWeight: '600',
                      color: colors.foreground,
                    }}
                  >
                    {heroName}
                  </Text>
                  <Badge
                    label={
                      isEmailVerified || profile?.authProvider === 'google.com'
                        ? 'Verificada'
                        : 'Pendente'
                    }
                    tone={
                      isEmailVerified || profile?.authProvider === 'google.com'
                        ? 'success'
                        : 'warning'
                    }
                  />
                </View>
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: scaleFont(12),
                    lineHeight: scaleLineHeight(17),
                    color: colors.mutedForeground,
                  }}
                >
                  {heroEmail} · {providerLabel}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <Button
                label={syncingQueue ? 'Sincronizando…' : 'Sincronizar'}
                icon="refresh-outline"
                variant="outline"
                size="sm"
                accessibilityLabel="Sincronizar conta na nuvem"
                disabled={syncingQueue}
                onPress={() => void syncNow()}
              />
              <Button
                testID="account-sign-out"
                label="Sair"
                icon="log-out-outline"
                variant="outline"
                size="sm"
                accessibilityLabel="Sair da conta"
                onPress={() => setConfirmSignOut((prev) => !prev)}
              />
              {emulatorMode ? <Badge label="Emulator" tone="secondary" /> : null}
            </View>

            {confirmSignOut ? (
              <View
                style={{
                  borderRadius: DESIGN_TOKENS.radius.lg,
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
                  {pendingOperations.length > 0
                    ? `Há ${pendingOperations.length} alteração(ões) pendente(s). Ao sair, os dados em cache e a fila local desta conta serão removidos deste aparelho.`
                    : 'Confirmar saída? Os dados em cache desta conta serão removidos deste aparelho.'}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label={signingOut ? 'Saindo...' : 'Confirmar saída'}
                    testID="account-confirm-sign-out"
                    variant="destructive"
                    size="sm"
                    icon="log-out-outline"
                    disabled={signingOut}
                    onPress={() => void handleConfirmSignOut()}
                  />
                  <Button
                    label="Cancelar"
                    variant="outline"
                    size="sm"
                    disabled={signingOut}
                    onPress={() => setConfirmSignOut(false)}
                  />
                </View>
                {signOutError ? (
                  <AlertBanner tone="error" title="Falha ao sair" message={signOutError} />
                ) : null}
              </View>
            ) : null}

            {isPasswordProvider && !isEmailVerified ? (
              <View style={{ gap: 8 }}>
                <AlertBanner
                  tone="warning"
                  title="Verificação de e-mail pendente"
                  message="Confirme seu e-mail para proteger a recuperação de acesso."
                />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    label="Reenviar verificação"
                    size="sm"
                    variant="secondary"
                    icon="mail-outline"
                    disabled={verificationBusy}
                    onPress={() => void handleResendVerification()}
                  />
                  <Button
                    label="Já verifiquei"
                    size="sm"
                    variant="outline"
                    icon="refresh-outline"
                    disabled={verificationBusy}
                    onPress={() => void handleRefreshVerification()}
                  />
                </View>
                {verificationMessage ? (
                  <AlertBanner tone="info" message={verificationMessage} />
                ) : null}
                {verificationError ? (
                  <AlertBanner tone="error" message={verificationError} />
                ) : null}
              </View>
            ) : null}

            {profileLoadError ? <AlertBanner tone="warning" message={profileLoadError} /> : null}
          </View>

          <AccountTabs
            value={activeTab}
            onChange={setActiveTab}
            pendingCount={pendingOperations.length}
          />

          {activeTab === 'perfil' ? (
            <View style={{ gap: 14 }}>
              {profileLoading && !profile ? (
                <View
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel="Carregando perfil da conta"
                  style={{ gap: 14, paddingVertical: 4 }}
                >
                  {[0, 1, 2].map((idx) => (
                    <View key={idx} style={{ gap: 6 }}>
                      <SkeletonBox width={120} height={12} borderRadius={6} />
                      <SkeletonBox height={44} borderRadius={10} />
                    </View>
                  ))}
                </View>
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
                      <Button
                        label="Detectar do aparelho"
                        variant="link"
                        onPress={() => setTimezoneInput(detectDeviceTimezone())}
                      />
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
                          label={
                            loc === 'pt-BR'
                              ? USER_LOCALE_LABELS[loc]
                              : `${USER_LOCALE_LABELS[loc]} (Em breve)`
                          }
                          active={localeInput === loc}
                          disabled={loc !== 'pt-BR'}
                          onPress={() => {
                            if (loc === 'pt-BR') setLocaleInput(loc);
                          }}
                        />
                      ))}
                    </View>
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      A interface atualmente está disponível em Português (Brasil).
                    </Text>
                  </View>

                  {profileError ? <AlertBanner tone="error" message={profileError} /> : null}
                  {profileSuccess ? <AlertBanner tone="success" message={profileSuccess} /> : null}

                  <Button
                    label={profileSaving ? 'Salvando...' : 'Salvar alterações'}
                    icon="save-outline"
                    fullWidth
                    disabled={profileSaving}
                    onPress={() => void handleSaveProfile()}
                  />
                </>
              )}
            </View>
          ) : null}

          {activeTab === 'aparencia' ? (
            <MobileAccountAppearanceTab
              saving={appearanceSaving}
              notice={appearanceNotice}
              onSelectTheme={(nextMode) => void handleSelectTheme(nextMode)}
              onToggleComfortableReading={(checked) => void handleToggleComfortableReading(checked)}
              onToggleShowHomeStreak={(checked) => void handleToggleShowHomeStreak(checked)}
            />
          ) : null}

          {activeTab === 'lembretes' ? (
            <MobileAccountRemindersTab
              reminderSummaryText={reminderSummaryText}
              dailyEnabled={dailyEnabledInput}
              dailyTime={dailyTimeInput}
              weeklyEnabled={weeklyEnabledInput}
              weeklyDay={weeklyDayInput}
              weeklyTime={weeklyTimeInput}
              saving={remindersSaving}
              error={remindersError}
              success={remindersSuccess}
              syncResult={reminderSyncResult}
              onChangeDailyEnabled={(checked) => {
                setDailyEnabledInput(checked);
                void persistReminders({ dailyEnabled: checked });
              }}
              onChangeDailyTime={setDailyTimeInput}
              onChangeWeeklyEnabled={(checked) => {
                setWeeklyEnabledInput(checked);
                void persistReminders({ weeklyEnabled: checked });
              }}
              onChangeWeeklyDay={setWeeklyDayInput}
              onChangeWeeklyTime={setWeeklyTimeInput}
              onSave={() => void persistReminders()}
            />
          ) : null}

          {activeTab === 'dados' ? (
            <MobileAccountDataTab
              exportingJson={exportingJson}
              exportingCsv={exportingCsv}
              exportError={exportError}
              lastExportSummary={lastExportSummary}
              lastCsvSummary={lastCsvSummary}
              jsonImportSummary={jsonImportSummary}
              csvImportOpen={csvImportOpen}
              csvImportText={csvImportText}
              csvParsedRows={csvParsedRows}
              csvImportError={csvImportError}
              csvImportReport={csvImportReport}
              csvImporting={csvImporting}
              onExportJson={() => void handleExportJson()}
              onExportCsv={() => void handleExportCsv()}
              onOpenJsonImport={() => {
                setJsonImportSummary(null);
                setJsonImportOpen(true);
              }}
              onToggleCsvImport={() => {
                setCsvImportOpen((prev) => !prev);
                setCsvImportError(null);
                setCsvImportReport(null);
              }}
              onChangeCsvImportText={setCsvImportText}
              onPickCsvFile={() => void handlePickCsvFile()}
              onAnalyzeCsv={handleAnalyzeCsv}
              onConfirmCsvImport={() => void handleConfirmCsvImport()}
            />
          ) : null}

          {activeTab === 'seguranca' ? (
            <MobileAccountSecurityTab
              providerLabel={providerLabel}
              persistenceLabel={persistenceLabel}
              collectionsCount={collections.length}
              readingSessionsCount={readingSessions.length}
              isPasswordProvider={isPasswordProvider}
              isGoogleProvider={profile?.authProvider === 'google.com'}
              googleAuthConfigured={googleAuthConfigured}
              deleteOpen={deleteOpen}
              deleteCopy={deleteCopy}
              deletePassword={deletePassword}
              deleteConfirmation={deleteConfirmation}
              deletingAccount={deletingAccount}
              deleteError={deleteError}
              onOpenLegal={setLegalSheet}
              onToggleDeleteOpen={() => {
                setDeleteOpen((prev) => !prev);
                setDeleteError(null);
              }}
              onCancelDelete={() => {
                setDeleteOpen(false);
                setDeletePassword('');
                setDeleteConfirmation('');
                setDeleteError(null);
              }}
              onChangeDeletePassword={setDeletePassword}
              onChangeDeleteConfirmation={setDeleteConfirmation}
              onDeleteError={setDeleteError}
              onDeleteAccount={(googleIdToken) => void handleDeleteAccount(googleIdToken)}
            />
          ) : null}
        </>
      ) : (
        <SettingsSection title="Aparência neste aparelho">
          <View style={{ padding: DESIGN_TOKENS.spacing.lg, gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {THEME_CARDS.map((opt) => {
                const active = mode === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    accessibilityRole="button"
                    accessibilityLabel={`Tema ${opt.label}: ${opt.subtitle}`}
                    accessibilityState={{ selected: active }}
                    onPress={() => setMode(opt.value)}
                    style={{
                      flex: 1,
                      minHeight: 92,
                      borderRadius: DESIGN_TOKENS.radius.md,
                      borderWidth: active ? 2 : 1,
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.secondary : colors.surfaceSubtle,
                      padding: 8,
                      gap: 8,
                    }}
                  >
                    <ThemeMiniPreview mode={opt.value} colorTheme={colorTheme} />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: active ? colors.secondaryForeground : colors.foreground,
                      }}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <SwitchField
              label="Modo de leitura confortável"
              checked={comfortableReading}
              onCheckedChange={setComfortableReading}
            />
          </View>
        </SettingsSection>
      )}

      <Sheet open={legalSheet !== null} onClose={() => setLegalSheet(null)}>
        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{
                fontSize: scaleFont(20),
                fontWeight: '600',
                color: colors.foreground,
                flex: 1,
              }}
            >
              {legalSheet === 'privacy' ? 'Política de Privacidade' : 'Termos de Uso'}
            </Text>
            <Button
              accessibilityLabel="Fechar documento"
              variant="ghost"
              size="icon"
              icon="close"
              onPress={() => setLegalSheet(null)}
            />
          </View>

          {legalSheet === 'privacy' ? (
            <View style={{ gap: 10 }}>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.foreground,
                }}
              >
                1. Dados coletados: armazenamos apenas UID, e-mail, nome de exibição, provedor de
                autenticação e os registros que você cria (livros, mídias, coleções, planos
                bíblicos, sessões e preferências).
              </Text>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.mutedForeground,
                }}
              >
                2. Isolamento e LGPD: todos os dados ficam isolados por usuário na API Bookself e
                podem ser exportados em JSON/CSV ou excluídos definitivamente nesta tela.
              </Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.foreground,
                }}
              >
                1. Uso pessoal: o Bookself organiza livros, mídias e planos de leitura bíblica com
                sincronização por conta autenticada.
              </Text>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  lineHeight: scaleLineHeight(19),
                  color: colors.mutedForeground,
                }}
              >
                2. Responsabilidade e disponibilidade: mantenha suas credenciais seguras; capas e
                metadados públicos vêm de provedores externos sujeitos à disponibilidade deles.
              </Text>
            </View>
          )}

          <Button
            label="Abrir página completa na Web"
            variant="outline"
            icon="open-outline"
            fullWidth
            onPress={() => {
              const path = legalSheet === 'privacy' ? '/privacidade' : '/termos';
              void Linking.openURL(`${getMobileWebBaseUrl()}${path}`);
            }}
          />
        </ScrollView>
      </Sheet>

      <MobileJsonImportSheet
        open={jsonImportOpen}
        onClose={() => setJsonImportOpen(false)}
        defaultMode="auto"
        allowModeSwitch
        onImported={(summary) => setJsonImportSummary(summary)}
      />
    </ScreenScrollView>
  );
}
