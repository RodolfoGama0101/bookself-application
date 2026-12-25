import { z } from 'zod';
import { toCivilDateIso } from './civil-date.ts';
import type { ColorThemeId, ThemeMode } from './design-tokens.ts';

export const ACCOUNT_DELETE_CONFIRMATION = 'EXCLUIR' as const;
export const ACCOUNT_EXPORT_SCHEMA_VERSION = '1.1.0' as const;

export const USER_COLOR_THEME_VALUES = ['papel', 'indigo', 'sage', 'amber', 'plum'] as const;

export const USER_LOCALE_VALUES = ['pt-BR', 'en-US'] as const;
export type UserLocale = (typeof USER_LOCALE_VALUES)[number];

export const BIBLE_TRANSLATION_VALUES = ['ARC', 'ARA', 'NVI', 'NTLH'] as const;
export type BibleTranslationPreference = (typeof BIBLE_TRANSLATION_VALUES)[number];

export const USER_THEME_VALUES = ['system', 'light', 'dark'] as const;

export const DEFAULT_DAILY_REMINDER_TIME = '08:00' as const;
export const DEFAULT_WEEKLY_SUMMARY_DAY = 0 as const;
export const DEFAULT_WEEKLY_SUMMARY_TIME = '19:00' as const;

export const REMINDER_TIME_PRESETS = [
  '06:30',
  '07:00',
  '08:00',
  '12:00',
  '19:00',
  '21:00',
  '22:00',
] as const;

export const WEEKLY_SUMMARY_DAY_OPTIONS = [
  { value: 0, label: 'Domingo', shortLabel: 'Dom' },
  { value: 1, label: 'Segunda-feira', shortLabel: 'Seg' },
  { value: 2, label: 'Terça-feira', shortLabel: 'Ter' },
  { value: 3, label: 'Quarta-feira', shortLabel: 'Qua' },
  { value: 4, label: 'Quinta-feira', shortLabel: 'Qui' },
  { value: 5, label: 'Sexta-feira', shortLabel: 'Sex' },
  { value: 6, label: 'Sábado', shortLabel: 'Sáb' },
] as const;

export type WeeklySummaryDay = (typeof WEEKLY_SUMMARY_DAY_OPTIONS)[number]['value'];

export const USER_LOCALE_LABELS: Record<UserLocale, string> = {
  'pt-BR': 'Português (Brasil)',
  'en-US': 'English (US)',
};

export const BIBLE_TRANSLATION_LABELS: Record<BibleTranslationPreference, string> = {
  ARC: 'Almeida Revista e Corrigida (ARC)',
  ARA: 'Almeida Revista e Atualizada (ARA)',
  NVI: 'Nova Versão Internacional (NVI)',
  NTLH: 'Nova Tradução na Linguagem de Hoje (NTLH)',
};

export const COMMON_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'America/Sao_Paulo', label: 'Brasília / São Paulo (UTC-3)' },
  { value: 'America/Manaus', label: 'Manaus (UTC-4)' },
  { value: 'America/Belem', label: 'Belém / Fortaleza (UTC-3)' },
  { value: 'America/Cuiaba', label: 'Cuiabá / Campo Grande (UTC-4)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco (UTC-5)' },
  { value: 'America/Noronha', label: 'Fernando de Noronha (UTC-2)' },
  { value: 'America/New_York', label: 'Nova York (America/New_York)' },
  { value: 'America/Chicago', label: 'Chicago (America/Chicago)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (America/Los_Angeles)' },
  { value: 'Europe/Lisbon', label: 'Lisboa (Europe/Lisbon)' },
  { value: 'Europe/London', label: 'Londres (Europe/London)' },
  { value: 'UTC', label: 'Tempo Universal Coordenado (UTC)' },
];

export const reminderTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Informe um horário válido no formato HH:MM.');

export const userPreferencesSchema = z
  .object({
    theme: z.enum(USER_THEME_VALUES),
    colorTheme: z.enum(USER_COLOR_THEME_VALUES).optional().default('papel'),
    locale: z.enum(USER_LOCALE_VALUES),
    bibleTranslation: z.enum(BIBLE_TRANSLATION_VALUES),
    comfortableReading: z.boolean().default(false),
    showHomeStreak: z.boolean().default(true),
    dailyBibleReminderEnabled: z.boolean().default(false),
    dailyBibleReminderTime: reminderTimeSchema.default(DEFAULT_DAILY_REMINDER_TIME),
    weeklyGoalsSummaryEnabled: z.boolean().default(false),
    weeklyGoalsSummaryDay: z.number().int().min(0).max(6).default(DEFAULT_WEEKLY_SUMMARY_DAY),
    weeklyGoalsSummaryTime: reminderTimeSchema.default(DEFAULT_WEEKLY_SUMMARY_TIME),
  })
  .strict();

export type UserPreferencesData = z.infer<typeof userPreferencesSchema>;

export const DEFAULT_USER_PREFERENCES: UserPreferencesData = {
  theme: 'system',
  colorTheme: 'papel',
  locale: 'pt-BR',
  bibleTranslation: 'ARC',
  comfortableReading: false,
  showHomeStreak: true,
  dailyBibleReminderEnabled: false,
  dailyBibleReminderTime: DEFAULT_DAILY_REMINDER_TIME,
  weeklyGoalsSummaryEnabled: false,
  weeklyGoalsSummaryDay: DEFAULT_WEEKLY_SUMMARY_DAY,
  weeklyGoalsSummaryTime: DEFAULT_WEEKLY_SUMMARY_TIME,
};

export const updateUserPreferencesSchema = z
  .object({
    theme: z.enum(USER_THEME_VALUES).optional(),
    colorTheme: z.enum(USER_COLOR_THEME_VALUES).optional(),
    locale: z.enum(USER_LOCALE_VALUES).optional(),
    bibleTranslation: z.enum(BIBLE_TRANSLATION_VALUES).optional(),
    comfortableReading: z.boolean().optional(),
    showHomeStreak: z.boolean().optional(),
    dailyBibleReminderEnabled: z.boolean().optional(),
    dailyBibleReminderTime: reminderTimeSchema.optional(),
    weeklyGoalsSummaryEnabled: z.boolean().optional(),
    weeklyGoalsSummaryDay: z.number().int().min(0).max(6).optional(),
    weeklyGoalsSummaryTime: reminderTimeSchema.optional(),
  })
  .strict();

export type UpdateUserPreferencesInput = z.infer<typeof updateUserPreferencesSchema>;

export const updateUserProfileSchema = z
  .object({
    displayName: z
      .string()
      .trim()
      .max(80, 'O nome deve ter no máximo 80 caracteres.')
      .nullable()
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(1, 'Informe um fuso horário IANA válido.')
      .max(64, 'Fuso horário inválido.')
      .optional(),
    preferences: updateUserPreferencesSchema.optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.displayName !== undefined ||
      data.timezone !== undefined ||
      (data.preferences !== undefined &&
        Object.values(data.preferences).some((value) => value !== undefined)),
    { message: 'Informe ao menos um campo para atualizar a conta.' },
  );

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;

export const deleteAccountRequestSchema = z
  .object({
    confirmation: z.literal(ACCOUNT_DELETE_CONFIRMATION, {
      error: `Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar a exclusão permanente.`,
    }),
  })
  .strict();

export type DeleteAccountRequestInput = z.infer<typeof deleteAccountRequestSchema>;

export const accountExportSchema = z
  .object({
    schemaVersion: z.literal(ACCOUNT_EXPORT_SCHEMA_VERSION),
    exportedAt: z.string().min(1),
    account: z
      .object({
        uid: z.string().min(1),
        email: z.string(),
        emailVerified: z.boolean(),
        authProvider: z.enum(['password', 'google.com', 'dev', 'unknown']),
        displayName: z.string(),
        timezone: z.string().min(1),
        preferences: userPreferencesSchema,
        createdAt: z.string().nullable(),
        updatedAt: z.string().nullable(),
        activeBiblePlanId: z.string().nullable(),
        readingGoal: z.unknown().nullable(),
      })
      .passthrough(),
    summary: z.record(z.string(), z.unknown()),
    books: z.array(z.unknown()),
    bookQuotes: z.array(z.unknown()).optional().default([]),
    mediaItems: z.array(z.unknown()),
    collections: z.array(z.unknown()),
    readingSessions: z.array(z.unknown()),
    biblePlans: z.array(z.unknown()),
    bibleActivity: z.array(z.unknown()),
    bibleNotes: z.array(z.unknown()).optional().default([]),
    rankings: z.array(z.unknown()).optional().default([]),
    familyMembers: z.array(z.unknown()).optional().default([]),
    familyInvites: z.array(z.unknown()).optional().default([]),
    counts: z
      .object({
        books: z.number().int().nonnegative(),
        bookQuotes: z.number().int().nonnegative().optional().default(0),
        mediaItems: z.number().int().nonnegative(),
        collections: z.number().int().nonnegative(),
        readingSessions: z.number().int().nonnegative(),
        biblePlans: z.number().int().nonnegative(),
        bibleActivityMonths: z.number().int().nonnegative(),
        bibleNotes: z.number().int().nonnegative().optional().default(0),
        rankings: z.number().int().nonnegative().optional().default(0),
        familyMembers: z.number().int().nonnegative().optional().default(0),
        familyInvites: z.number().int().nonnegative().optional().default(0),
      })
      .strict(),
  })
  .passthrough();

export type AccountExportValidation = z.infer<typeof accountExportSchema>;

export function detectDeviceTimezone(fallback = 'America/Sao_Paulo'): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (typeof resolved === 'string' && resolved.trim().length > 0 && resolved !== 'Local') {
      return resolved.trim();
    }
  } catch {
    // Ignore Intl errors in restricted runtimes
  }
  return fallback;
}

export function buildAccountExportFilename(date: Date = new Date()): string {
  const isoDate = toCivilDateIso(date);
  return `bookself-conta-${isoDate}.json`;
}

export function buildLibraryExportCsvFilename(date: Date = new Date()): string {
  const isoDate = toCivilDateIso(date);
  return `bookself-biblioteca-${isoDate}.csv`;
}

export function isValidDeleteConfirmation(input: string): boolean {
  return input.trim() === ACCOUNT_DELETE_CONFIRMATION;
}

export function resolveAuthProviderLabel(provider: string | null | undefined): string {
  switch (provider) {
    case 'password':
      return 'E-mail e senha';
    case 'google.com':
      return 'Google';
    case 'dev':
      return 'Dev local';
    default:
      return 'Conta autenticada';
  }
}

export function normalizeThemePreference(value: string | null | undefined): ThemeMode {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return 'system';
}

export function isValidReminderTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

export function parseReminderTime(value: string): { hour: number; minute: number } | null {
  const trimmed = value.trim();
  if (!isValidReminderTime(trimmed)) {
    return null;
  }
  const [hourRaw, minuteRaw] = trimmed.split(':');
  return {
    hour: Number(hourRaw),
    minute: Number(minuteRaw),
  };
}

export function normalizeUserPreferences(
  input?: Partial<UserPreferencesData> | null,
): UserPreferencesData {
  const candidate = input ?? {};
  const theme = normalizeThemePreference(candidate.theme);
  const colorTheme: ColorThemeId =
    candidate.colorTheme &&
    (USER_COLOR_THEME_VALUES as readonly string[]).includes(candidate.colorTheme)
      ? candidate.colorTheme
      : 'papel';
  const locale: UserLocale =
    candidate.locale === 'en-US' || candidate.locale === 'pt-BR'
      ? candidate.locale
      : DEFAULT_USER_PREFERENCES.locale;
  const bibleTranslation: BibleTranslationPreference =
    candidate.bibleTranslation === 'ARC' ||
    candidate.bibleTranslation === 'ARA' ||
    candidate.bibleTranslation === 'NVI' ||
    candidate.bibleTranslation === 'NTLH'
      ? candidate.bibleTranslation
      : DEFAULT_USER_PREFERENCES.bibleTranslation;

  const dailyTime =
    typeof candidate.dailyBibleReminderTime === 'string' &&
    isValidReminderTime(candidate.dailyBibleReminderTime)
      ? candidate.dailyBibleReminderTime.trim()
      : DEFAULT_DAILY_REMINDER_TIME;
  const weeklyTime =
    typeof candidate.weeklyGoalsSummaryTime === 'string' &&
    isValidReminderTime(candidate.weeklyGoalsSummaryTime)
      ? candidate.weeklyGoalsSummaryTime.trim()
      : DEFAULT_WEEKLY_SUMMARY_TIME;
  const weeklyDay =
    typeof candidate.weeklyGoalsSummaryDay === 'number' &&
    Number.isInteger(candidate.weeklyGoalsSummaryDay) &&
    candidate.weeklyGoalsSummaryDay >= 0 &&
    candidate.weeklyGoalsSummaryDay <= 6
      ? candidate.weeklyGoalsSummaryDay
      : DEFAULT_WEEKLY_SUMMARY_DAY;

  return {
    theme,
    colorTheme,
    locale,
    bibleTranslation,
    comfortableReading:
      typeof candidate.comfortableReading === 'boolean'
        ? candidate.comfortableReading
        : DEFAULT_USER_PREFERENCES.comfortableReading,
    showHomeStreak:
      typeof candidate.showHomeStreak === 'boolean'
        ? candidate.showHomeStreak
        : DEFAULT_USER_PREFERENCES.showHomeStreak,
    dailyBibleReminderEnabled:
      typeof candidate.dailyBibleReminderEnabled === 'boolean'
        ? candidate.dailyBibleReminderEnabled
        : DEFAULT_USER_PREFERENCES.dailyBibleReminderEnabled,
    dailyBibleReminderTime: dailyTime,
    weeklyGoalsSummaryEnabled:
      typeof candidate.weeklyGoalsSummaryEnabled === 'boolean'
        ? candidate.weeklyGoalsSummaryEnabled
        : DEFAULT_USER_PREFERENCES.weeklyGoalsSummaryEnabled,
    weeklyGoalsSummaryDay: weeklyDay,
    weeklyGoalsSummaryTime: weeklyTime,
  };
}

export function formatUserInitials(displayName?: string | null, email?: string | null): string {
  const cleanedName = (displayName ?? '').trim();
  if (cleanedName) {
    const parts = cleanedName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      const first = parts[0]?.[0] ?? '';
      const last = parts[parts.length - 1]?.[0] ?? '';
      const combined = (first + last).toUpperCase();
      if (combined) return combined;
    }
    const single = parts[0] ?? '';
    if (single.length >= 2) {
      return single.slice(0, 2).toUpperCase();
    }
    if (single.length === 1) {
      return single.toUpperCase();
    }
  }

  const localPart = (email ?? '').trim().split('@')[0] ?? '';
  if (localPart) {
    const tokens = localPart.split(/[._-]+/).filter(Boolean);
    if (tokens.length >= 2) {
      const combined = ((tokens[0]?.[0] ?? '') + (tokens[1]?.[0] ?? '')).toUpperCase();
      if (combined) return combined;
    }
    if (localPart.length >= 2) {
      return localPart.slice(0, 2).toUpperCase();
    }
    return localPart.toUpperCase();
  }

  return 'BS';
}

export function formatReminderSummary(
  prefs: Pick<
    UserPreferencesData,
    | 'dailyBibleReminderEnabled'
    | 'dailyBibleReminderTime'
    | 'weeklyGoalsSummaryEnabled'
    | 'weeklyGoalsSummaryDay'
    | 'weeklyGoalsSummaryTime'
  >,
): string {
  const parts: string[] = [];
  if (prefs.dailyBibleReminderEnabled) {
    const time = isValidReminderTime(prefs.dailyBibleReminderTime)
      ? prefs.dailyBibleReminderTime
      : DEFAULT_DAILY_REMINDER_TIME;
    parts.push(`Bíblia diária às ${time}`);
  }
  if (prefs.weeklyGoalsSummaryEnabled) {
    const dayOpt =
      WEEKLY_SUMMARY_DAY_OPTIONS.find((item) => item.value === prefs.weeklyGoalsSummaryDay) ??
      WEEKLY_SUMMARY_DAY_OPTIONS[0];
    const time = isValidReminderTime(prefs.weeklyGoalsSummaryTime)
      ? prefs.weeklyGoalsSummaryTime
      : DEFAULT_WEEKLY_SUMMARY_TIME;
    parts.push(
      prefs.dailyBibleReminderEnabled
        ? `Metas ${dayOpt.shortLabel} às ${time}`
        : `Resumo semanal ${dayOpt.shortLabel} às ${time}`,
    );
  }
  return parts.length > 0 ? parts.join(' · ') : 'Nenhum lembrete ativo';
}

export interface LibraryExportBookLike {
  title: string;
  status: string;
  rating?: number | null;
  tags?: ReadonlyArray<string>;
  notes?: string;
  updatedAt?: string;
  details: {
    author: string;
    totalPages: number;
    currentPage: number;
    isbn?: string | null;
    format?: string;
  };
}

export interface LibraryExportMediaLike {
  type: string;
  title: string;
  status: string;
  rating?: number | null;
  tags?: ReadonlyArray<string>;
  notes?: string;
  updatedAt?: string;
  details?: {
    creator?: string | null;
    totalEpisodes?: number | null;
    currentEpisode?: number | null;
    runtimeMinutes?: number | null;
  };
}

const CSV_FORMULA_PREFIX_RE = /^[\t\r ]*[=+\-@]/;
const CSV_SANITIZED_FORMULA_RE = /^'(?=[\t\r ]*[=+\-@])/;

function escapeCsvCell(value: string): string {
  const safeValue = CSV_FORMULA_PREFIX_RE.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

function unsanitizeCsvFormulaCell(value: string): string {
  if (CSV_SANITIZED_FORMULA_RE.test(value)) {
    return value.slice(1);
  }
  return value;
}

export function buildLibraryExportCsv(payload: {
  books?: ReadonlyArray<LibraryExportBookLike>;
  mediaItems?: ReadonlyArray<LibraryExportMediaLike>;
}): string {
  const header = [
    'tipo',
    'titulo',
    'autor',
    'status',
    'paginas',
    'pagina_atual',
    'progresso',
    'nota',
    'isbn',
    'formato',
    'tags',
    'notas',
    'atualizado_em',
  ];
  const rows: string[][] = [header];

  for (const book of payload.books ?? []) {
    rows.push([
      'book',
      book.title,
      book.details.author,
      book.status,
      String(book.details.totalPages),
      String(book.details.currentPage),
      `${book.details.currentPage}/${book.details.totalPages}`,
      book.rating != null ? String(book.rating) : '',
      book.details.isbn ?? '',
      book.details.format ?? '',
      (book.tags ?? []).join('|'),
      book.notes ?? '',
      book.updatedAt ?? '',
    ]);
  }

  for (const item of payload.mediaItems ?? []) {
    const details = item.details;
    let progress = '';
    if (details?.totalEpisodes != null || details?.currentEpisode != null) {
      progress = `${details?.currentEpisode ?? 0}/${details?.totalEpisodes ?? ''}`;
    } else if (details?.runtimeMinutes != null) {
      progress = `${details.runtimeMinutes} min`;
    }

    rows.push([
      item.type,
      item.title,
      details?.creator ?? '',
      item.status,
      '',
      '',
      progress,
      item.rating != null ? String(item.rating) : '',
      '',
      '',
      (item.tags ?? []).join('|'),
      item.notes ?? '',
      item.updatedAt ?? '',
    ]);
  }

  return '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
}

function parseDelimitedText(input: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && input[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      if (row.some((value) => value.trim().length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim().length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

export function parseLibraryCsvText(text: string): string[][] {
  const normalized = text.replace(/^\uFEFF/, '');
  for (const delimiter of [',', ';', '\t']) {
    const parsed = parseDelimitedText(normalized, delimiter);
    if (parsed.length > 0 && (parsed[0]?.length ?? 0) > 1) {
      return parsed.map((row) => row.map(unsanitizeCsvFormulaCell));
    }
  }
  throw new Error('Use um CSV com cabeçalho e colunas separadas por vírgula ou ponto e vírgula.');
}

export type AccountAuthErrorKind =
  'credentials' | 'validation' | 'network' | 'unavailable' | 'rate_limit' | 'session' | 'unknown';

export type AccountAuthErrorContext =
  | 'sign_in'
  | 'sign_up'
  | 'sign_out'
  | 'password_reset'
  | 'email_verification'
  | 'reauthenticate'
  | 'delete_account';

export interface AccountAuthErrorInfo {
  title: string;
  message: string;
  kind: AccountAuthErrorKind;
  code?: string;
  recoverable: boolean;
}

function extractAuthErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code.trim().length > 0) {
    return record.code.trim();
  }
  const message = typeof record.message === 'string' ? record.message : '';
  const matched = /auth\/[a-z0-9-]+/i.exec(message);
  return matched ? matched[0].toLowerCase() : undefined;
}

function extractRawErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg.trim();
    }
  }
  return '';
}

export function translateFirebaseAuthError(
  err: unknown,
  context: AccountAuthErrorContext,
): AccountAuthErrorInfo {
  const code = extractAuthErrorCode(err);
  const rawMessage = extractRawErrorMessage(err);

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found': {
      if (context === 'reauthenticate') {
        return {
          title: 'Senha incorreta',
          message: 'Senha atual incorreta. Confira sua senha e tente novamente.',
          kind: 'credentials',
          code,
          recoverable: true,
        };
      }
      if (context === 'password_reset') {
        return {
          title: 'Solicitação enviada',
          message:
            'Se houver uma conta associada a este e-mail, enviaremos um link de recuperação em instantes.',
          kind: 'credentials',
          code,
          recoverable: true,
        };
      }
      return {
        title: 'Credenciais inválidas',
        message: 'E-mail ou senha incorretos. Confira os dados e tente novamente.',
        kind: 'credentials',
        code,
        recoverable: true,
      };
    }

    case 'auth/invalid-email':
      return {
        title: 'E-mail inválido',
        message: 'Informe um endereço de e-mail válido.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/email-already-in-use':
      return {
        title: 'Conta já existente',
        message: 'Este e-mail já está cadastrado. Tente entrar com sua senha ou use outro e-mail.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/weak-password':
      return {
        title: 'Senha muito fraca',
        message: 'Use uma senha com pelo menos 6 caracteres.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/missing-password':
      return {
        title: 'Senha obrigatória',
        message: 'Informe sua senha para continuar.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/too-many-requests':
      return {
        title: 'Muitas tentativas',
        message: 'Muitas tentativas seguidas. Aguarde alguns instantes antes de tentar novamente.',
        kind: 'rate_limit',
        code,
        recoverable: true,
      };

    case 'auth/network-request-failed':
      return {
        title: 'Sem conexão com a internet',
        message:
          'Não foi possível falar com o serviço de autenticação. Verifique sua rede e tente novamente.',
        kind: 'network',
        code,
        recoverable: true,
      };

    case 'auth/user-disabled':
      return {
        title: 'Conta desativada',
        message: 'Esta conta foi desativada. Entre em contato com o suporte.',
        kind: 'credentials',
        code,
        recoverable: false,
      };

    case 'auth/operation-not-allowed':
      return {
        title: 'Método indisponível',
        message: 'Este método de autenticação não está habilitado no momento.',
        kind: 'unavailable',
        code,
        recoverable: false,
      };

    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return {
        title: 'Autenticação cancelada',
        message: 'A janela de login foi fechada antes de concluir a verificação.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/popup-blocked':
      return {
        title: 'Pop-up bloqueado',
        message:
          'O navegador bloqueou a janela de autenticação. Permita pop-ups e tente novamente.',
        kind: 'validation',
        code,
        recoverable: true,
      };

    case 'auth/user-mismatch':
      return {
        title: 'Conta diferente selecionada',
        message: 'Selecione a mesma conta conectada atualmente para confirmar a reautenticação.',
        kind: 'credentials',
        code,
        recoverable: true,
      };

    case 'auth/internal-error':
    case 'auth/unavailable':
    case 'auth/not-configured':
      return {
        title: 'Serviço indisponível',
        message:
          code === 'auth/not-configured'
            ? 'A autenticação Firebase não está configurada neste build. Configure as variáveis de ambiente do Firebase para entrar.'
            : 'O serviço de autenticação está temporariamente indisponível. Tente novamente em instantes.',
        kind: 'unavailable',
        code,
        recoverable: code !== 'auth/not-configured',
      };

    case 'auth/user-token-expired':
    case 'auth/invalid-user-token':
    case 'auth/requires-recent-login':
    case 'auth/no-current-user':
      return {
        title:
          code === 'auth/requires-recent-login' ? 'Reautenticação necessária' : 'Sessão expirada',
        message:
          code === 'auth/requires-recent-login'
            ? 'Por segurança, confirme sua senha ou entre novamente antes de concluir esta ação.'
            : 'Sua sessão expirou ou foi invalidada. Entre novamente para continuar.',
        kind: 'session',
        code,
        recoverable: true,
      };

    default: {
      if (
        /network|offline|fetch|timeout|timed out|econnrefused|load failed/i.test(rawMessage) ||
        err instanceof TypeError
      ) {
        return {
          title: 'Sem conexão com a internet',
          message:
            'Não foi possível completar a autenticação por falta de rede. Tente novamente quando estiver conectado.',
          kind: 'network',
          ...(code ? { code } : {}),
          recoverable: true,
        };
      }

      const fallbackByContext: Record<AccountAuthErrorContext, { title: string; message: string }> =
        {
          sign_in: {
            title: 'Falha ao entrar',
            message: 'Não foi possível entrar agora. Tente novamente.',
          },
          sign_up: {
            title: 'Falha ao criar conta',
            message: 'Não foi possível criar sua conta agora. Tente novamente.',
          },
          sign_out: {
            title: 'Falha ao sair',
            message: 'Não foi possível encerrar a sessão no Firebase.',
          },
          password_reset: {
            title: 'Falha na recuperação',
            message: 'Não foi possível enviar o e-mail de recuperação agora. Tente novamente.',
          },
          email_verification: {
            title: 'Falha na verificação',
            message: 'Não foi possível enviar o e-mail de verificação agora. Tente novamente.',
          },
          reauthenticate: {
            title: 'Falha ao confirmar identidade',
            message: 'Não foi possível confirmar sua identidade agora. Tente novamente.',
          },
          delete_account: {
            title: 'Falha ao excluir conta',
            message: 'Não foi possível concluir a exclusão da conta agora. Tente novamente.',
          },
        };

      const fallback = fallbackByContext[context];
      return {
        title: fallback.title,
        message: fallback.message,
        kind: 'unknown',
        ...(code ? { code } : {}),
        recoverable: true,
      };
    }
  }
}
