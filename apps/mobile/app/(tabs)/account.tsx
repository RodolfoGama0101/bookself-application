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
  COLOR_THEMES,
  COMMON_TIMEZONES,
  type CreateBookInput,
  DEFAULT_DAILY_REMINDER_TIME,
  DEFAULT_WEEKLY_SUMMARY_DAY,
  DEFAULT_WEEKLY_SUMMARY_TIME,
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
import { Ionicons } from '@expo/vector-icons';
import { type Href, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useState } from 'react';
import {
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MobileAccountAppearanceTab } from '../../src/components/account/mobile-account-appearance-tab';
import {
  MobileAccountDataTab,
  type ParsedMobileCsvRow,
} from '../../src/components/account/mobile-account-data-tab';
import { MobileAccountRemindersTab } from '../../src/components/account/mobile-account-reminders-tab';
import { NativeGoogleReauthDeleteButton } from '../../src/components/account/mobile-account-security-tab';
import { MobileJsonImportSheet } from '../../src/components/mobile-json-import-sheet';
import {
  AlertBanner,
  Badge,
  Button,
  Card,
  FilterChip,
  InputField,
  PageHeader,
  ScreenScrollView,
  SettingsRow,
  SettingsSection,
  Sheet,
  SkeletonBox,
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
type AccountSheetId = 'profile' | 'appearance' | 'reminders' | 'data' | 'delete' | null;

const THEME_MODE_LABELS: Record<ThemeMode, string> = {
  light: 'Claro',
  dark: 'Escuro',
  system: 'Sistema',
};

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

function SheetHeader({
  title,
  onClose,
  closeLabel = 'Fechar',
}: {
  title: string;
  onClose: () => void;
  closeLabel?: string;
}) {
  const { colors } = useMobileTheme();
  return (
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
        numberOfLines={1}
        style={{ flex: 1, fontSize: 18, fontWeight: '700', color: colors.foreground }}
      >
        {title}
      </Text>
      <Button
        accessibilityLabel={closeLabel}
        variant="ghost"
        size="icon"
        icon="close"
        onPress={onClose}
      />
    </View>
  );
}

export default function AccountTabScreen() {
  const router = useRouter();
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

  const [openSheet, setOpenSheet] = useState<AccountSheetId>(null);
  const [timezonePickerOpen, setTimezonePickerOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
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
  const [verificationExpanded, setVerificationExpanded] = useState(false);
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

  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const persistenceLabel =
    persistenceKind === 'react-native-async-storage'
      ? 'Nativa'
      : persistenceKind === 'browser-local'
        ? 'Local'
        : 'Memória';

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
    if (COMMON_TIMEZONES.some((tz) => tz.value === timezoneInput) || !timezoneInput.trim()) {
      return COMMON_TIMEZONES;
    }
    return [{ value: timezoneInput, label: `${timezoneInput} (atual)` }, ...COMMON_TIMEZONES];
  }, [timezoneInput]);

  const currentTimezoneLabel = useMemo(() => {
    return timezoneChoices.find((tz) => tz.value === timezoneInput)?.label ?? timezoneInput;
  }, [timezoneChoices, timezoneInput]);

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

  const heroEmail = profile?.email?.trim() || user?.email?.trim() || 'Sem e-mail';
  const rawDisplayName = profile?.displayName?.trim() || user?.displayName?.trim() || '';
  const heroName = rawDisplayName || heroEmail.split('@')[0] || 'Leitor Bookself';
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

  const isVerifiedAccount = isEmailVerified || profile?.authProvider === 'google.com';

  return (
    <ScreenScrollView avoidKeyboard contentContainerStyle={{ gap: 20 }}>
      <PageHeader
        title="Conta"
        action={
          <Badge
            label={authMode === 'firebase' && user ? 'Conectado' : 'Dev local'}
            tone={authMode === 'firebase' && user ? 'success' : 'muted'}
          />
        }
      />

      {authMode === 'firebase' && user ? (
        <>
          {/* Profile Hero Card */}
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: colors.border,
                  backgroundColor: colors.secondary,
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {user.photoURL && !avatarFailed ? (
                  <Image
                    source={{ uri: user.photoURL }}
                    onError={() => setAvatarFailed(true)}
                    style={{ width: 56, height: 56 }}
                    accessibilityLabel={`Foto de ${heroName}`}
                  />
                ) : (
                  <Text
                    style={{
                      fontSize: scaleFont(18),
                      fontWeight: '700',
                      color: colors.foreground,
                    }}
                  >
                    {heroInitials}
                  </Text>
                )}
              </View>

              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: scaleFont(18),
                      lineHeight: scaleLineHeight(24),
                      fontWeight: '700',
                      color: colors.foreground,
                      flexShrink: 1,
                    }}
                  >
                    {heroName}
                  </Text>
                  <Ionicons
                    name={isVerifiedAccount ? 'checkmark-circle' : 'alert-circle'}
                    size={16}
                    color={isVerifiedAccount ? colors.success : colors.warning}
                    accessibilityLabel={
                      isVerifiedAccount ? 'Conta verificada' : 'Verificação pendente'
                    }
                  />
                </View>

                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: scaleFont(13),
                    color: colors.mutedForeground,
                  }}
                >
                  {heroEmail}
                </Text>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                    {providerLabel}
                  </Text>
                  {emulatorMode ? <Badge label="Emulator" tone="muted" /> : null}
                </View>
              </View>

              <Button
                accessibilityLabel="Sincronizar conta na nuvem"
                icon="refresh-outline"
                variant="outline"
                size="icon"
                disabled={syncingQueue}
                onPress={() => void syncNow()}
              />
            </View>

            {isPasswordProvider && !isEmailVerified ? (
              <View
                style={{
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                  paddingTop: 10,
                  gap: 8,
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
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      flex: 1,
                      minWidth: 0,
                    }}
                  >
                    <Ionicons name="warning-outline" size={16} color={colors.warning} />
                    <Text
                      numberOfLines={1}
                      style={{
                        flexShrink: 1,
                        fontSize: 12,
                        fontWeight: '600',
                        color: colors.warningForeground,
                      }}
                    >
                      E-mail ainda não verificado
                    </Text>
                  </View>
                  <Button
                    label={verificationExpanded ? 'Ocultar' : 'Verificar'}
                    variant="secondary"
                    size="sm"
                    onPress={() => setVerificationExpanded((prev) => !prev)}
                  />
                </View>

                {verificationExpanded ? (
                  <View style={{ gap: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <Button
                        label="Reenviar e-mail"
                        size="sm"
                        variant="outline"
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
              </View>
            ) : null}
          </Card>

          {profileLoadError ? <AlertBanner tone="warning" message={profileLoadError} /> : null}

          {/* Preferências */}
          <SettingsSection title="Preferências">
            <SettingsRow
              icon="person-outline"
              title="Perfil e região"
              subtitle={`${translationInput} · ${currentTimezoneLabel}`}
              onPress={() => {
                setProfileError(null);
                setProfileSuccess(null);
                setTimezonePickerOpen(false);
                setOpenSheet('profile');
              }}
            />
            <SettingsRow
              icon="color-palette-outline"
              title="Aparência"
              subtitle={`${COLOR_THEMES[colorTheme].label} · ${THEME_MODE_LABELS[mode]}`}
              onPress={() => {
                setAppearanceNotice(null);
                setOpenSheet('appearance');
              }}
            />
            <SettingsRow
              icon="notifications-outline"
              iconTone={dailyEnabledInput || weeklyEnabledInput ? 'success' : 'muted'}
              title="Lembretes"
              subtitle={reminderSummaryText}
              isLast
              onPress={() => {
                setRemindersError(null);
                setRemindersSuccess(null);
                setOpenSheet('reminders');
              }}
            />
          </SettingsSection>

          {/* Biblioteca */}
          <SettingsSection title="Biblioteca">
            <SettingsRow
              icon="albums-outline"
              title="Coleções"
              subtitle="Listas temáticas e vitrines públicas"
              value={String(collections.length)}
              onPress={() => router.push('/collections')}
            />
            <SettingsRow
              icon="timer-outline"
              iconTone="success"
              title="Leitura e metas"
              subtitle="Cronômetro de foco e constância"
              value={String(readingSessions.length)}
              onPress={() => router.push('/reading')}
            />
            <SettingsRow
              icon="people-outline"
              title="Família"
              subtitle="Compartilhar progresso por convite"
              isLast
              onPress={() => router.push('/family' as unknown as Href)}
            />
          </SettingsSection>

          {/* Dados */}
          <SettingsSection title="Dados">
            <SettingsRow
              icon="server-outline"
              iconTone={pendingOperations.length > 0 ? 'warning' : 'primary'}
              title="Sincronização e backup"
              subtitle="Exportar ou importar em JSON e CSV"
              badge={
                pendingOperations.length > 0
                  ? { label: `${pendingOperations.length} pend.`, tone: 'warning' }
                  : undefined
              }
              isLast
              onPress={() => {
                setExportError(null);
                setOpenSheet('data');
              }}
            />
          </SettingsSection>

          {/* Privacidade e segurança */}
          <SettingsSection title="Privacidade e segurança">
            <SettingsRow icon="key-outline" title="Método de login" value={providerLabel} />
            <SettingsRow
              icon="phone-portrait-outline"
              iconTone="muted"
              title="Armazenamento local"
              value={persistenceLabel}
            />
            <SettingsRow
              icon="shield-checkmark-outline"
              title="Política de Privacidade"
              onPress={() => setLegalSheet('privacy')}
            />
            <SettingsRow
              icon="document-outline"
              title="Termos de Uso"
              onPress={() => setLegalSheet('terms')}
            />
            <SettingsRow
              icon="sparkles-outline"
              title="Apresentação do app"
              subtitle="Rever a introdução do Bookself"
              isLast
              onPress={() => router.push('/welcome' as unknown as Href)}
            />
          </SettingsSection>

          {/* Sessão */}
          <SettingsSection title="Sessão">
            <SettingsRow
              testID="account-sign-out"
              icon="log-out-outline"
              title="Sair da conta"
              destructive
              onPress={() => setConfirmSignOut((prev) => !prev)}
            />
            <SettingsRow
              icon="trash-outline"
              title="Excluir conta permanentemente"
              subtitle="Remove todos os seus dados"
              destructive
              isLast
              onPress={() => {
                setDeleteError(null);
                setDeletePassword('');
                setDeleteConfirmation('');
                setOpenSheet('delete');
              }}
            />
          </SettingsSection>

          {confirmSignOut ? (
            <Card style={{ gap: 10, borderColor: colors.destructive }}>
              <Text
                style={{
                  fontSize: scaleFont(13),
                  fontWeight: '600',
                  lineHeight: scaleLineHeight(19),
                  color: colors.destructiveForeground,
                }}
              >
                {pendingOperations.length > 0
                  ? `Há ${pendingOperations.length} alteração(ões) pendente(s). Ao sair, os dados em cache e a fila local serão removidos deste aparelho.`
                  : 'Confirmar saída? Os dados em cache desta conta serão removidos deste aparelho.'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                  label="Cancelar"
                  variant="outline"
                  style={{ flex: 1 }}
                  disabled={signingOut}
                  onPress={() => setConfirmSignOut(false)}
                />
                <Button
                  label={signingOut ? 'Saindo...' : 'Confirmar saída'}
                  testID="account-confirm-sign-out"
                  variant="destructive"
                  icon="log-out-outline"
                  style={{ flex: 1 }}
                  disabled={signingOut}
                  onPress={() => void handleConfirmSignOut()}
                />
              </View>
              {signOutError ? (
                <AlertBanner tone="error" title="Falha ao sair" message={signOutError} />
              ) : null}
            </Card>
          ) : null}
        </>
      ) : (
        <MobileAccountAppearanceTab
          saving={appearanceSaving}
          notice={appearanceNotice}
          onSelectTheme={(nextMode) => {
            setMode(nextMode);
            setAppearanceNotice({
              tone: 'success',
              message: 'Tema atualizado neste aparelho.',
            });
          }}
          onToggleComfortableReading={(next) => {
            setComfortableReading(next);
            setAppearanceNotice({
              tone: 'success',
              message: next
                ? 'Leitura confortável ativada neste aparelho.'
                : 'Escala de texto padrão restaurada.',
            });
          }}
          onToggleShowHomeStreak={(next) => {
            setShowHomeStreak(next);
            setAppearanceNotice({
              tone: 'success',
              message: next
                ? 'Sequência exibida na tela Início.'
                : 'Sequência ocultada da tela Início.',
            });
          }}
        />
      )}

      {/* Profile & Region Sheet */}
      <Sheet open={openSheet === 'profile'} onClose={() => setOpenSheet(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
        >
          <SheetHeader title="Perfil e região" onClose={() => setOpenSheet(null)} />

          {profileLoading && !profile ? (
            <View style={{ gap: 12 }}>
              <SkeletonBox height={44} borderRadius={12} />
              <SkeletonBox height={44} borderRadius={12} />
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
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                    Fuso horário
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Usar fuso do dispositivo"
                    onPress={() => setTimezoneInput(detectDeviceTimezone())}
                    hitSlop={6}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '600', color: colors.primary }}>
                      Detectar
                    </Text>
                  </Pressable>
                </View>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Selecionar fuso horário. Atual: ${currentTimezoneLabel}`}
                  onPress={() => setTimezonePickerOpen((prev) => !prev)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    minHeight: 44,
                    borderRadius: 12,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: colors.border,
                    backgroundColor: colors.surfaceSubtle,
                    paddingHorizontal: 12,
                    opacity: pressed ? 0.78 : 1,
                  })}
                >
                  <Text style={{ fontSize: 14, color: colors.foreground, flex: 1 }}>
                    {currentTimezoneLabel}
                  </Text>
                  <Ionicons
                    name={timezonePickerOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={colors.mutedForeground}
                  />
                </Pressable>

                {timezonePickerOpen ? (
                  <View
                    style={{
                      borderRadius: 12,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      overflow: 'hidden',
                    }}
                  >
                    {timezoneChoices.map((tz, idx) => {
                      const active = timezoneInput === tz.value;
                      return (
                        <Pressable
                          key={tz.value}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          onPress={() => {
                            setTimezoneInput(tz.value);
                            setTimezonePickerOpen(false);
                          }}
                          style={({ pressed }) => ({
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            minHeight: 44,
                            paddingHorizontal: 12,
                            borderTopWidth: idx > 0 ? StyleSheet.hairlineWidth : 0,
                            borderTopColor: colors.border,
                            backgroundColor: active
                              ? colors.surfaceSubtle
                              : pressed
                                ? colors.surfaceSubtle
                                : colors.card,
                          })}
                        >
                          <Text
                            style={{
                              fontSize: 14,
                              fontWeight: active ? '600' : '400',
                              color: colors.foreground,
                            }}
                          >
                            {tz.label}
                          </Text>
                          {active ? (
                            <Ionicons name="checkmark" size={16} color={colors.primary} />
                          ) : null}
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
                  Tradução bíblica padrão
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {BIBLE_TRANSLATION_VALUES.map((tr) => (
                    <FilterChip
                      key={tr}
                      label={BIBLE_TRANSLATION_LABELS[tr]}
                      active={translationInput === tr}
                      onPress={() => setTranslationInput(tr)}
                    />
                  ))}
                </View>
              </View>

              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.foreground }}>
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
              </View>

              {profileError ? <AlertBanner tone="error" message={profileError} /> : null}
              {profileSuccess ? <AlertBanner tone="success" message={profileSuccess} /> : null}

              <Button
                label={profileSaving ? 'Salvando...' : 'Salvar alterações'}
                icon="save-outline"
                size="md"
                fullWidth
                disabled={profileSaving}
                onPress={() => void handleSaveProfile()}
              />
            </>
          )}
        </ScrollView>
      </Sheet>

      {/* Appearance Sheet */}
      <Sheet open={openSheet === 'appearance'} onClose={() => setOpenSheet(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
        >
          <SheetHeader title="Aparência" onClose={() => setOpenSheet(null)} />
          <MobileAccountAppearanceTab
            saving={appearanceSaving}
            notice={appearanceNotice}
            onSelectTheme={(nextMode) => void handleSelectTheme(nextMode)}
            onToggleComfortableReading={(checked) => void handleToggleComfortableReading(checked)}
            onToggleShowHomeStreak={(checked) => void handleToggleShowHomeStreak(checked)}
          />
        </ScrollView>
      </Sheet>

      {/* Reminders Sheet */}
      <Sheet open={openSheet === 'reminders'} onClose={() => setOpenSheet(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
        >
          <SheetHeader title="Lembretes" onClose={() => setOpenSheet(null)} />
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
        </ScrollView>
      </Sheet>

      {/* Data & Backup Sheet */}
      <Sheet open={openSheet === 'data'} onClose={() => setOpenSheet(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 16, paddingBottom: 16 }}
        >
          <SheetHeader title="Sincronização e backup" onClose={() => setOpenSheet(null)} />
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
              setOpenSheet(null);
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
        </ScrollView>
      </Sheet>

      {/* Delete Account Sheet */}
      <Sheet
        open={openSheet === 'delete'}
        onClose={() => {
          if (!deletingAccount) setOpenSheet(null);
        }}
      >
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
        >
          <SheetHeader
            title="Excluir conta"
            onClose={() => {
              if (!deletingAccount) setOpenSheet(null);
            }}
          />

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

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              label="Cancelar"
              variant="outline"
              size="md"
              style={{ flex: 1 }}
              disabled={deletingAccount}
              onPress={() => setOpenSheet(null)}
            />
            {profile?.authProvider === 'google.com' &&
            Platform.OS !== 'web' &&
            googleAuthConfigured ? (
              <NativeGoogleReauthDeleteButton
                disabled={!isValidDeleteConfirmation(deleteConfirmation)}
                deleting={deletingAccount}
                onConfirmWithIdToken={(idToken) => void handleDeleteAccount(idToken)}
                onError={setDeleteError}
              />
            ) : (
              <Button
                label={deletingAccount ? 'Excluindo...' : 'Excluir conta'}
                variant="destructive"
                icon="trash-outline"
                size="md"
                style={{ flex: 1.4 }}
                disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                onPress={() => void handleDeleteAccount()}
              />
            )}
          </View>
        </ScrollView>
      </Sheet>

      {/* Legal Sheet */}
      <Sheet open={legalSheet !== null} onClose={() => setLegalSheet(null)}>
        <ScrollView
          style={{ flexShrink: 1, minHeight: 0 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ gap: 12, paddingBottom: 16 }}
        >
          <SheetHeader
            title={legalSheet === 'privacy' ? 'Política de Privacidade' : 'Termos de Uso'}
            closeLabel="Fechar documento"
            onClose={() => setLegalSheet(null)}
          />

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
