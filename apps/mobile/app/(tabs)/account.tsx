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
  COLOR_THEME_IDS,
  COLOR_THEMES,
  type ColorThemeId,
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
  REMINDER_TIME_PRESETS,
  resolveAuthProviderLabel,
  SyncMutationError,
  type ThemeMode,
  USER_LOCALE_LABELS,
  USER_LOCALE_VALUES,
  type UserLocale,
  WEEKLY_SUMMARY_DAY_OPTIONS,
  type WeeklySummaryDay,
} from '@bookself/shared';
import { Ionicons } from '@expo/vector-icons';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { type Href, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { exportTextFile, pickTextFile } from '../../src/lib/file-io';
import { AccountTabs, type MobileAccountTabId } from '../../src/components/account/account-tabs';
import { MobileJsonImportSheet } from '../../src/components/mobile-json-import-sheet';
import { SyncStatusCard } from '../../src/components/sync-status-card';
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
  SwitchField,
} from '../../src/components/ui';
import { useMobileAccountProfile } from '../../src/lib/account-profile-context';
import { createMobileApiClient, getMobileWebBaseUrl } from '../../src/lib/api';
import { useMobileAuth } from '../../src/lib/auth-context';
import {
  MobileAuthError,
  parseGoogleAuthSessionOutcome,
  resolveMobileGoogleAuthConfig,
} from '../../src/lib/auth-helpers';
import { useBookselfMobile } from '../../src/lib/bookself-context';
import {
  cancelAllBookselfReminders,
  type ReminderSyncResult,
  syncMobileReminderNotifications,
} from '../../src/lib/reminders';
import { useMobileTheme } from '../../src/lib/theme-provider';

WebBrowser.maybeCompleteAuthSession();

type AccountExport = components['schemas']['AccountExport'];

function NativeGoogleReauthDeleteButton({
  disabled,
  deleting,
  onConfirmWithIdToken,
  onError,
}: {
  disabled: boolean;
  deleting: boolean;
  onConfirmWithIdToken: (idToken: string) => void;
  onError: (message: string) => void;
}) {
  const googleConfig = resolveMobileGoogleAuthConfig();
  const [request, , promptAsync] = Google.useIdTokenAuthRequest({
    ...(googleConfig.webClientId ? { webClientId: googleConfig.webClientId } : {}),
    ...(googleConfig.iosClientId ? { iosClientId: googleConfig.iosClientId } : {}),
    ...(googleConfig.androidClientId ? { androidClientId: googleConfig.androidClientId } : {}),
  });
  const [prompting, setPrompting] = useState(false);

  async function handlePress() {
    if (!request) return;
    setPrompting(true);
    try {
      const result = await promptAsync();
      const outcome = parseGoogleAuthSessionOutcome(result);
      if (outcome.status === 'cancelled') {
        return;
      }
      if (outcome.status === 'error') {
        onError(outcome.message);
        return;
      }
      onConfirmWithIdToken(outcome.idToken);
    } catch (err) {
      onError(
        err instanceof Error
          ? err.message
          : 'Não foi possível confirmar sua identidade com o Google.',
      );
    } finally {
      setPrompting(false);
    }
  }

  return (
    <Button
      label={deleting || prompting ? 'Confirmando...' : 'Confirmar com Google e excluir'}
      variant="destructive"
      icon="trash-outline"
      disabled={disabled || deleting || prompting || !request}
      onPress={() => void handlePress()}
    />
  );
}

const THEME_CARDS: ReadonlyArray<{ value: ThemeMode; label: string; subtitle: string }> = [
  { value: 'light', label: 'Claro', subtitle: 'Luminoso' },
  { value: 'dark', label: 'Escuro', subtitle: 'Noturno' },
  { value: 'system', label: 'Sistema', subtitle: 'Automático' },
];

interface ParsedMobileCsvRow {
  lineNumber: number;
  book?: CreateBookInput;
  error?: string;
}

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

function ThemeMiniPreview({
  mode,
  colorTheme = 'papel',
}: {
  mode: ThemeMode;
  colorTheme?: ColorThemeId;
}) {
  const light = COLOR_THEMES[colorTheme].colors.light;
  const dark = COLOR_THEMES[colorTheme].colors.dark;

  if (mode === 'light') {
    return (
      <View
        style={{
          height: 44,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: light.border,
          backgroundColor: light.background,
          padding: 6,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 10, borderRadius: 4, backgroundColor: light.success }} />
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: light.card }} />
          <View style={{ width: 12, height: 6, borderRadius: 3, backgroundColor: light.primary }} />
        </View>
      </View>
    );
  }
  if (mode === 'dark') {
    return (
      <View
        style={{
          height: 44,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: dark.border,
          backgroundColor: dark.background,
          padding: 6,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 10, borderRadius: 4, backgroundColor: dark.success }} />
        <View
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ width: 22, height: 6, borderRadius: 3, backgroundColor: dark.card }} />
          <View style={{ width: 12, height: 6, borderRadius: 3, backgroundColor: dark.primary }} />
        </View>
      </View>
    );
  }
  return (
    <View
      style={{
        height: 44,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: light.border,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: light.background,
          padding: 5,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 9, borderRadius: 3, backgroundColor: light.success }} />
        <View style={{ height: 5, width: 14, borderRadius: 2, backgroundColor: light.primary }} />
      </View>
      <View
        style={{
          flex: 1,
          backgroundColor: dark.background,
          padding: 5,
          justifyContent: 'space-between',
        }}
      >
        <View style={{ height: 9, borderRadius: 3, backgroundColor: dark.success }} />
        <View style={{ height: 5, width: 14, borderRadius: 2, backgroundColor: dark.primary }} />
      </View>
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
    resolvedTheme,
    colorTheme,
    setColorTheme,
    setMode,
    colors,
    comfortableReading,
    setComfortableReading,
    showHomeStreak,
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
                          label={USER_LOCALE_LABELS[loc]}
                          active={localeInput === loc}
                          onPress={() => setLocaleInput(loc)}
                        />
                      ))}
                    </View>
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
            <View style={{ gap: 14 }}>
              <SettingsSection description="Escolha a paleta de cores local e sincronize modo claro/escuro, leitura confortável e sequência.">
                <View
                  style={{
                    padding: DESIGN_TOKENS.spacing.lg,
                    gap: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <Text
                    style={{ fontSize: scaleFont(13), fontWeight: '700', color: colors.foreground }}
                  >
                    Paleta de cores
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {COLOR_THEME_IDS.map((id) => {
                      const meta = COLOR_THEMES[id];
                      const active = colorTheme === id;
                      const [bgSwatch, primarySwatch, highlightSwatch] =
                        meta.swatches[resolvedTheme];
                      return (
                        <Pressable
                          key={id}
                          accessibilityRole="button"
                          accessibilityLabel={`Paleta ${meta.label}: ${meta.description}`}
                          accessibilityState={{ selected: active }}
                          onPress={() => setColorTheme(id)}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 8,
                            minHeight: 44,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            borderRadius: DESIGN_TOKENS.radius.md,
                            borderWidth: active ? 2 : 1,
                            borderColor: active ? colors.primary : colors.border,
                            backgroundColor: active ? colors.accent : colors.surfaceSubtle,
                          }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <View
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: 9999,
                                borderWidth: 1,
                                borderColor: colors.border,
                                backgroundColor: bgSwatch,
                              }}
                            />
                            <View
                              style={{
                                width: 12,
                                height: 12,
                                borderRadius: 9999,
                                backgroundColor: primarySwatch,
                              }}
                            />
                            <View
                              style={{
                                width: 10,
                                height: 10,
                                borderRadius: 9999,
                                backgroundColor: highlightSwatch,
                              }}
                            />
                          </View>
                          <Text
                            style={{
                              fontSize: 12,
                              fontWeight: active ? '700' : '600',
                              color: active ? colors.accentForeground : colors.foreground,
                            }}
                          >
                            {meta.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View
                  style={{
                    padding: DESIGN_TOKENS.spacing.lg,
                    gap: 12,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <Text
                    style={{ fontSize: scaleFont(13), fontWeight: '700', color: colors.foreground }}
                  >
                    Tema visual
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {THEME_CARDS.map((opt) => {
                      const active = mode === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          accessibilityRole="button"
                          accessibilityLabel={`Tema ${opt.label}: ${opt.subtitle}`}
                          accessibilityState={{ selected: active }}
                          disabled={appearanceSaving}
                          onPress={() => void handleSelectTheme(opt.value)}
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
                          <View
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 4,
                            }}
                          >
                            <View style={{ flex: 1 }}>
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
                              <Text
                                numberOfLines={1}
                                style={{ fontSize: 10, color: colors.mutedForeground }}
                              >
                                {opt.subtitle}
                              </Text>
                            </View>
                            {active ? (
                              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                            ) : null}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>

                <View
                  style={{
                    paddingHorizontal: DESIGN_TOKENS.spacing.lg,
                    paddingVertical: 10,
                    gap: 10,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <SwitchField
                    label="Modo de leitura confortável"
                    checked={comfortableReading}
                    disabled={appearanceSaving}
                    onCheckedChange={(checked) => void handleToggleComfortableReading(checked)}
                  />
                  <View
                    style={{
                      borderRadius: DESIGN_TOKENS.radius.md,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.surfaceSubtle,
                      padding: 12,
                      gap: 4,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: scaleFont(15),
                        lineHeight: scaleLineHeight(21),
                        fontWeight: '600',
                        color: colors.foreground,
                      }}
                    >
                      {comfortableReading ? 'Leitura confortável ampliada (+15%)' : 'Escala padrão'}
                    </Text>
                    <Text
                      style={{
                        fontSize: scaleFont(12),
                        lineHeight: scaleLineHeight(17),
                        color: colors.mutedForeground,
                      }}
                    >
                      Aumenta títulos, citações e descrições para sessões prolongadas de leitura.
                    </Text>
                  </View>
                </View>

                <View style={{ paddingHorizontal: DESIGN_TOKENS.spacing.lg, paddingVertical: 10 }}>
                  <SwitchField
                    label="Exibir sequência no Início"
                    checked={showHomeStreak}
                    disabled={appearanceSaving}
                    onCheckedChange={(checked) => void handleToggleShowHomeStreak(checked)}
                  />
                </View>
              </SettingsSection>

              {appearanceNotice ? (
                <AlertBanner tone={appearanceNotice.tone} message={appearanceNotice.message} />
              ) : null}
            </View>
          ) : null}

          {activeTab === 'lembretes' ? (
            <SettingsSection
              title="Agenda de lembretes"
              rightAccessory={
                <Badge
                  label={reminderSummaryText}
                  tone={dailyEnabledInput || weeklyEnabledInput ? 'success' : 'muted'}
                />
              }
            >
              <View style={{ padding: DESIGN_TOKENS.spacing.lg, gap: 16 }}>
                <View style={{ gap: 10 }}>
                  <SwitchField
                    label="Lembrete diário de leitura bíblica"
                    checked={dailyEnabledInput}
                    disabled={remindersSaving}
                    onCheckedChange={(checked) => {
                      setDailyEnabledInput(checked);
                      void persistReminders({ dailyEnabled: checked });
                    }}
                  />
                  {dailyEnabledInput ? (
                    <>
                      <InputField
                        label="Horário diário (HH:MM)"
                        icon="time-outline"
                        placeholder="08:00"
                        value={dailyTimeInput}
                        onChangeText={setDailyTimeInput}
                        maxLength={5}
                        keyboardType="numbers-and-punctuation"
                      />
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {REMINDER_TIME_PRESETS.slice(0, 6).map((preset) => (
                          <FilterChip
                            key={preset}
                            label={preset}
                            active={dailyTimeInput === preset}
                            onPress={() => setDailyTimeInput(preset)}
                          />
                        ))}
                      </ScrollView>
                    </>
                  ) : (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Desativado · horário salvo: {dailyTimeInput}
                    </Text>
                  )}
                </View>

                <View style={{ height: 1, backgroundColor: colors.border }} />

                <View style={{ gap: 10 }}>
                  <SwitchField
                    label="Resumo semanal de metas"
                    checked={weeklyEnabledInput}
                    disabled={remindersSaving}
                    onCheckedChange={(checked) => {
                      setWeeklyEnabledInput(checked);
                      void persistReminders({ weeklyEnabled: checked });
                    }}
                  />
                  {weeklyEnabledInput ? (
                    <>
                      <View style={{ gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}>
                          Dia da semana
                        </Text>
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 8 }}
                        >
                          {WEEKLY_SUMMARY_DAY_OPTIONS.map((day) => (
                            <FilterChip
                              key={day.value}
                              label={day.shortLabel}
                              active={weeklyDayInput === day.value}
                              onPress={() => setWeeklyDayInput(day.value)}
                            />
                          ))}
                        </ScrollView>
                      </View>

                      <InputField
                        label="Horário semanal (HH:MM)"
                        icon="calendar-outline"
                        placeholder="19:00"
                        value={weeklyTimeInput}
                        onChangeText={setWeeklyTimeInput}
                        maxLength={5}
                        keyboardType="numbers-and-punctuation"
                      />
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {(['08:00', '12:00', '19:00', '21:00', '22:00'] as const).map((preset) => (
                          <FilterChip
                            key={preset}
                            label={preset}
                            active={weeklyTimeInput === preset}
                            onPress={() => setWeeklyTimeInput(preset)}
                          />
                        ))}
                      </ScrollView>
                    </>
                  ) : (
                    <Text style={{ fontSize: 12, color: colors.mutedForeground }}>
                      Desativado · salvo para{' '}
                      {
                        (
                          WEEKLY_SUMMARY_DAY_OPTIONS.find(
                            (item) => item.value === weeklyDayInput,
                          ) ?? WEEKLY_SUMMARY_DAY_OPTIONS[0]
                        ).shortLabel
                      }{' '}
                      às {weeklyTimeInput}
                    </Text>
                  )}
                </View>

                {remindersError ? <AlertBanner tone="error" message={remindersError} /> : null}
                {remindersSuccess ? (
                  <AlertBanner tone="success" message={remindersSuccess} />
                ) : null}
                {reminderSyncResult?.status === 'permission_denied' ? (
                  <AlertBanner
                    tone="warning"
                    title="Permissão de notificações necessária"
                    message={
                      reminderSyncResult.message ??
                      'Ative as notificações nas configurações do aparelho.'
                    }
                    actionLabel="Abrir ajustes"
                    onAction={() => void Linking.openSettings()}
                  />
                ) : null}

                <Button
                  label={remindersSaving ? 'Salvando lembretes...' : 'Salvar lembretes'}
                  icon="notifications-outline"
                  fullWidth
                  disabled={remindersSaving}
                  onPress={() => void persistReminders()}
                />
              </View>
            </SettingsSection>
          ) : null}

          {activeTab === 'dados' ? (
            <View style={{ gap: 14 }}>
              <SyncStatusCard />

              <SettingsSection title="Portabilidade de dados">
                <SettingsRow
                  icon="download-outline"
                  title={
                    exportingJson ? 'Gerando exportação JSON...' : 'Exportar conta completa (JSON)'
                  }
                  subtitle="Livros, mídias, estantes, sessões e planos bíblicos"
                  disabled={exportingJson}
                  onPress={() => void handleExportJson()}
                />
                <SettingsRow
                  icon="document-text-outline"
                  iconTone="success"
                  title={exportingCsv ? 'Gerando planilha CSV...' : 'Exportar biblioteca (CSV)'}
                  subtitle="Planilha compatível com Excel, Sheets e reimportação"
                  disabled={exportingCsv}
                  onPress={() => void handleExportCsv()}
                />
                <SettingsRow
                  icon="sparkles-outline"
                  title="Importar lista em JSON"
                  subtitle="Cole livros, filmes ou séries e busque automaticamente no catálogo"
                  onPress={() => {
                    setJsonImportSummary(null);
                    setJsonImportOpen(true);
                  }}
                />
                <SettingsRow
                  icon="cloud-upload-outline"
                  title="Importar livros por CSV"
                  subtitle="Cole linhas CSV com título, autor, páginas e ISBN"
                  isLast
                  onPress={() => {
                    setCsvImportOpen((prev) => !prev);
                    setCsvImportError(null);
                    setCsvImportReport(null);
                  }}
                />
              </SettingsSection>

              {exportError ? <AlertBanner tone="error" message={exportError} /> : null}
              {lastExportSummary ? (
                <AlertBanner
                  tone="success"
                  title={`Exportação JSON v${lastExportSummary.schemaVersion}`}
                  message={`${lastExportSummary.counts.books} livros, ${lastExportSummary.counts.mediaItems} mídias, ${lastExportSummary.counts.collections} estantes, ${lastExportSummary.counts.readingSessions} sessões e ${lastExportSummary.counts.biblePlans} planos.`}
                />
              ) : null}
              {lastCsvSummary ? (
                <AlertBanner
                  tone="success"
                  title={lastCsvSummary.filename}
                  message={`${lastCsvSummary.booksCount} livros e ${lastCsvSummary.mediaCount} mídias exportados em CSV.`}
                />
              ) : null}

              {jsonImportSummary ? (
                <AlertBanner
                  tone="success"
                  title="Importação JSON concluída"
                  message={jsonImportSummary}
                />
              ) : null}
              {csvImportOpen ? (
                <Card style={{ gap: 12 }}>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: colors.foreground }}>
                    Importar livros via CSV
                  </Text>
                  <Text style={{ fontSize: 12, lineHeight: 18, color: colors.mutedForeground }}>
                    Cole o conteúdo CSV com cabeçalho (colunas titulo, autor, paginas e
                    opcionalmente isbn) até 50 livros por vez.
                  </Text>

                  <InputField
                    label="Conteúdo CSV"
                    placeholder={
                      'titulo,autor,paginas,isbn\nO Peregrino,John Bunyan,240,9788538300000'
                    }
                    value={csvImportText}
                    onChangeText={setCsvImportText}
                    multiline
                  />

                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      label="Selecionar arquivo .csv"
                      variant="outline"
                      icon="document-outline"
                      disabled={csvImporting}
                      onPress={() => void handlePickCsvFile()}
                    />
                    <Button
                      label="Analisar CSV"
                      variant="outline"
                      icon="search-outline"
                      disabled={csvImporting || !csvImportText.trim()}
                      onPress={handleAnalyzeCsv}
                    />
                    {csvParsedRows.some((r) => r.book) ? (
                      <Button
                        label={csvImporting ? 'Importando...' : 'Importar livros válidos'}
                        icon="cloud-upload-outline"
                        disabled={csvImporting}
                        onPress={() => void handleConfirmCsvImport()}
                      />
                    ) : null}
                  </View>

                  {csvParsedRows.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      {csvParsedRows.slice(0, 8).map((row) => (
                        <View
                          key={row.lineNumber}
                          style={{
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: colors.border,
                            backgroundColor: colors.surfaceSubtle,
                            padding: 10,
                          }}
                        >
                          <Text
                            style={{ fontSize: 12, fontWeight: '600', color: colors.foreground }}
                          >
                            Linha {row.lineNumber}:{' '}
                            {row.book
                              ? `${row.book.title} · ${row.book.author} (${row.book.totalPages}p)`
                              : row.error}
                          </Text>
                        </View>
                      ))}
                      {csvParsedRows.length > 8 ? (
                        <Text style={{ fontSize: 11, color: colors.mutedForeground }}>
                          +{csvParsedRows.length - 8} linha(s) prontas para revisão.
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  {csvImportError ? <AlertBanner tone="error" message={csvImportError} /> : null}
                  {csvImportReport ? (
                    <AlertBanner tone="success" message={csvImportReport} />
                  ) : null}
                </Card>
              ) : null}
            </View>
          ) : null}

          {activeTab === 'seguranca' ? (
            <View style={{ gap: 14 }}>
              <SettingsSection title="Sessão e armazenamento">
                <SettingsRow icon="key-outline" title="Método de login" value={providerLabel} />
                <SettingsRow
                  icon="phone-portrait-outline"
                  iconTone="muted"
                  title="Armazenamento local"
                  value={persistenceLabel}
                  isLast
                />
              </SettingsSection>

              <SettingsSection title="Atalhos da biblioteca">
                <SettingsRow
                  icon="layers-outline"
                  title="Coleções"
                  subtitle="Estantes temáticas e vitrines compartilháveis"
                  badge={{
                    label: `${collections.length} ${collections.length === 1 ? 'estante' : 'estantes'}`,
                    tone: 'secondary',
                  }}
                  onPress={() => router.push('/collections' as unknown as Href)}
                />
                <SettingsRow
                  icon="timer-outline"
                  iconTone="success"
                  title="Leitura & Metas"
                  subtitle="Cronômetro de foco, heatmap e marcos"
                  badge={{
                    label: `${readingSessions.length} ${readingSessions.length === 1 ? 'sessão' : 'sessões'}`,
                    tone: 'muted',
                  }}
                  onPress={() => router.push('/reading' as unknown as Href)}
                />
                <SettingsRow
                  icon="people-outline"
                  title="Família"
                  subtitle="Convites privados com controle de visualização"
                  isLast
                  onPress={() => router.push('/family' as unknown as Href)}
                />
              </SettingsSection>

              <SettingsSection title="Privacidade e termos">
                <SettingsRow
                  icon="shield-checkmark-outline"
                  title="Política de Privacidade"
                  subtitle="Armazenamento, isolamento por UID e direitos LGPD"
                  onPress={() => setLegalSheet('privacy')}
                />
                <SettingsRow
                  icon="document-outline"
                  title="Termos de Uso"
                  subtitle="Regras de uso da biblioteca e limites de serviço"
                  isLast
                  onPress={() => setLegalSheet('terms')}
                />
              </SettingsSection>

              <SettingsSection title="Zona de perigo">
                <SettingsRow
                  icon="trash-outline"
                  destructive
                  title="Excluir conta permanentemente"
                  subtitle="Remove todos os dados no servidor e encerra o acesso Firebase"
                  isLast
                  onPress={() => {
                    setDeleteOpen((prev) => !prev);
                    setDeleteError(null);
                  }}
                />
              </SettingsSection>

              {deleteOpen ? (
                <Card style={{ gap: 12, borderColor: colors.destructive }}>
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
                    {profile?.authProvider === 'google.com' &&
                    Platform.OS !== 'web' &&
                    googleAuthConfigured ? (
                      <NativeGoogleReauthDeleteButton
                        disabled={!isValidDeleteConfirmation(deleteConfirmation)}
                        deleting={deletingAccount}
                        onConfirmWithIdToken={(idToken) => void handleDeleteAccount(idToken)}
                        onError={(message) => setDeleteError(message)}
                      />
                    ) : (
                      <Button
                        label={deletingAccount ? 'Excluindo...' : 'Excluir definitivamente'}
                        variant="destructive"
                        icon="trash-outline"
                        disabled={deletingAccount || !isValidDeleteConfirmation(deleteConfirmation)}
                        onPress={() => void handleDeleteAccount()}
                      />
                    )}
                  </View>
                </Card>
              ) : null}
            </View>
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
