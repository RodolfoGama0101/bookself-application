import { z } from 'zod';
import type { ThemeMode } from './design-tokens.ts';

export const ACCOUNT_DELETE_CONFIRMATION = 'EXCLUIR' as const;
export const ACCOUNT_EXPORT_SCHEMA_VERSION = '1.0.0' as const;

export const USER_LOCALE_VALUES = ['pt-BR', 'en-US'] as const;
export type UserLocale = (typeof USER_LOCALE_VALUES)[number];

export const BIBLE_TRANSLATION_VALUES = ['ARC', 'ARA', 'NVI', 'NTLH'] as const;
export type BibleTranslationPreference = (typeof BIBLE_TRANSLATION_VALUES)[number];

export const USER_THEME_VALUES = ['system', 'light', 'dark'] as const;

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

export const userPreferencesSchema = z
  .object({
    theme: z.enum(USER_THEME_VALUES),
    locale: z.enum(USER_LOCALE_VALUES),
    bibleTranslation: z.enum(BIBLE_TRANSLATION_VALUES),
  })
  .strict();

export type UserPreferencesData = z.infer<typeof userPreferencesSchema>;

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
    preferences: userPreferencesSchema.partial().strict().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.displayName !== undefined ||
      data.timezone !== undefined ||
      (data.preferences !== undefined &&
        (data.preferences.theme !== undefined ||
          data.preferences.locale !== undefined ||
          data.preferences.bibleTranslation !== undefined)),
    { message: 'Informe ao menos um campo para atualizar a conta.' },
  );

export type UpdateUserProfileInput = z.infer<typeof updateUserProfileSchema>;

export const deleteAccountRequestSchema = z
  .object({
    confirmation: z.literal(ACCOUNT_DELETE_CONFIRMATION, {
      errorMap: () => ({
        message: `Digite ${ACCOUNT_DELETE_CONFIRMATION} para confirmar a exclusão permanente.`,
      }),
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
    summary: z.record(z.unknown()),
    books: z.array(z.unknown()),
    mediaItems: z.array(z.unknown()),
    collections: z.array(z.unknown()),
    readingSessions: z.array(z.unknown()),
    biblePlans: z.array(z.unknown()),
    bibleActivity: z.array(z.unknown()),
    counts: z
      .object({
        books: z.number().int().nonnegative(),
        mediaItems: z.number().int().nonnegative(),
        collections: z.number().int().nonnegative(),
        readingSessions: z.number().int().nonnegative(),
        biblePlans: z.number().int().nonnegative(),
        bibleActivityMonths: z.number().int().nonnegative(),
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
  const isoDate = Number.isNaN(date.getTime())
    ? new Date().toISOString().slice(0, 10)
    : date.toISOString().slice(0, 10);
  return `bookself-conta-${isoDate}.json`;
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
            ? 'A autenticação Firebase não está configurada neste build. Use o modo demonstração local ou configure as variáveis EXPO_PUBLIC_FIREBASE_*.'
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
