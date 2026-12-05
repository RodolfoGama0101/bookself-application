export type MobileAuthMode = 'firebase' | 'demo' | 'unauthenticated';
export type MobileAuthPersistenceKind = 'react-native-async-storage' | 'browser-local' | 'memory';
export type MobileAuthErrorKind =
  'credentials' | 'validation' | 'network' | 'unavailable' | 'rate_limit' | 'session' | 'unknown';

export interface MobileAuthErrorDetails {
  title: string;
  message: string;
  kind: MobileAuthErrorKind;
  code?: string;
  recoverable: boolean;
}

export class MobileAuthError extends Error {
  readonly title: string;
  readonly kind: MobileAuthErrorKind;
  readonly code?: string;
  readonly recoverable: boolean;

  constructor(details: MobileAuthErrorDetails) {
    super(details.message);
    this.name = 'MobileAuthError';
    this.title = details.title;
    this.kind = details.kind;
    this.recoverable = details.recoverable;
    if (details.code !== undefined) {
      this.code = details.code;
    }
  }
}

export interface AuthValidationErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export type MobileAuthRouteDecision = 'loading' | 'redirect_to_auth' | 'redirect_to_tabs' | 'allow';

function extractErrorCode(err: unknown): string | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const record = err as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code.trim()) {
    return record.code.trim();
  }
  return undefined;
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  }
  return '';
}

export function formatFirebaseAuthError(
  err: unknown,
  context: 'sign_in' | 'sign_up' | 'sign_out',
): MobileAuthError {
  if (err instanceof MobileAuthError) {
    return err;
  }

  const code = extractErrorCode(err);
  const rawMessage = extractErrorMessage(err);

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return new MobileAuthError({
        title: 'Credenciais inválidas',
        message: 'E-mail ou senha incorretos. Confira os dados e tente novamente.',
        kind: 'credentials',
        code,
        recoverable: true,
      });

    case 'auth/invalid-email':
      return new MobileAuthError({
        title: 'E-mail inválido',
        message: 'Informe um endereço de e-mail válido.',
        kind: 'validation',
        code,
        recoverable: true,
      });

    case 'auth/email-already-in-use':
      return new MobileAuthError({
        title: 'Conta já existente',
        message: 'Este e-mail já está cadastrado. Tente entrar com sua senha ou use outro e-mail.',
        kind: 'validation',
        code,
        recoverable: true,
      });

    case 'auth/weak-password':
      return new MobileAuthError({
        title: 'Senha muito fraca',
        message: 'Use uma senha com pelo menos 6 caracteres.',
        kind: 'validation',
        code,
        recoverable: true,
      });

    case 'auth/too-many-requests':
      return new MobileAuthError({
        title: 'Muitas tentativas',
        message: 'Muitas tentativas seguidas. Aguarde alguns instantes antes de tentar novamente.',
        kind: 'rate_limit',
        code,
        recoverable: true,
      });

    case 'auth/network-request-failed':
      return new MobileAuthError({
        title: 'Sem conexão com a internet',
        message:
          'Não foi possível falar com o serviço de autenticação. Verifique sua rede e tente novamente.',
        kind: 'network',
        code,
        recoverable: true,
      });

    case 'auth/user-disabled':
      return new MobileAuthError({
        title: 'Conta desativada',
        message: 'Esta conta foi desativada. Entre em contato com o suporte.',
        kind: 'credentials',
        code,
        recoverable: false,
      });

    case 'auth/operation-not-allowed':
      return new MobileAuthError({
        title: 'Método indisponível',
        message: 'O login por e-mail e senha não está habilitado neste projeto Firebase.',
        kind: 'unavailable',
        code,
        recoverable: false,
      });

    case 'auth/internal-error':
    case 'auth/unavailable':
    case 'auth/not-configured':
      return new MobileAuthError({
        title: 'Serviço indisponível',
        message:
          code === 'auth/not-configured'
            ? 'A autenticação Firebase não está configurada neste build. Use o modo demonstração local ou configure as variáveis EXPO_PUBLIC_FIREBASE_*.'
            : 'O serviço de autenticação está temporariamente indisponível. Tente novamente em instantes.',
        kind: 'unavailable',
        code,
        recoverable: code !== 'auth/not-configured',
      });

    case 'auth/user-token-expired':
    case 'auth/invalid-user-token':
    case 'auth/requires-recent-login':
    case 'auth/no-current-user':
      return new MobileAuthError({
        title: 'Sessão expirada',
        message: 'Sua sessão expirou ou foi invalidada. Entre novamente para continuar.',
        kind: 'session',
        code,
        recoverable: true,
      });

    default: {
      if (
        /network|offline|fetch|timeout|timed out|econnrefused|load failed/i.test(rawMessage) ||
        err instanceof TypeError
      ) {
        return new MobileAuthError({
          title: 'Sem conexão com a internet',
          message:
            'Não foi possível completar a autenticação por falta de rede. Tente novamente quando estiver conectado.',
          kind: 'network',
          ...(code ? { code } : {}),
          recoverable: true,
        });
      }

      const fallbackByContext: Record<'sign_in' | 'sign_up' | 'sign_out', string> = {
        sign_in: 'Não foi possível entrar agora. Tente novamente.',
        sign_up: 'Não foi possível criar sua conta agora. Tente novamente.',
        sign_out: 'Não foi possível encerrar a sessão no Firebase.',
      };

      return new MobileAuthError({
        title:
          context === 'sign_up'
            ? 'Falha ao criar conta'
            : context === 'sign_out'
              ? 'Falha ao sair'
              : 'Falha ao entrar',
        message: fallbackByContext[context],
        kind: 'unknown',
        ...(code ? { code } : {}),
        recoverable: true,
      });
    }
  }
}

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthCredentials(
  mode: 'sign_in' | 'sign_up',
  input: { email: string; password: string; confirmPassword?: string },
): AuthValidationErrors | null {
  const errors: AuthValidationErrors = {};
  const trimmedEmail = input.email.trim();

  if (!trimmedEmail) {
    errors.email = 'Informe seu e-mail.';
  } else if (!SIMPLE_EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Informe um e-mail válido.';
  }

  if (!input.password) {
    errors.password = 'Informe sua senha.';
  } else if (mode === 'sign_up' && input.password.length < 6) {
    errors.password = 'A senha precisa ter pelo menos 6 caracteres.';
  }

  if (mode === 'sign_up') {
    if (!input.confirmPassword) {
      errors.confirmPassword = 'Confirme sua senha.';
    } else if (input.confirmPassword !== input.password) {
      errors.confirmPassword = 'As senhas não coincidem.';
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

export function resolveMobileAuthRouteDecision(input: {
  authReady: boolean;
  userUid: string | null;
  demoActive: boolean;
  currentSegment: string | undefined;
}): MobileAuthRouteDecision {
  if (!input.authReady) {
    return 'loading';
  }

  const hasAccess = input.userUid !== null || input.demoActive;
  if (hasAccess) {
    return input.currentSegment === 'auth' ? 'redirect_to_tabs' : 'allow';
  }

  return input.currentSegment !== 'auth' ? 'redirect_to_auth' : 'allow';
}

export interface FirebaseAuthInitInput<TApp, TAuth, TPersistence, TStorage> {
  platformOS: string;
  app: TApp;
  storage: TStorage;
  getAuth: (app: TApp) => TAuth;
  initializeAuth: (app: TApp, deps: { persistence: TPersistence }) => TAuth;
  getReactNativePersistence?: ((storage: TStorage) => TPersistence) | undefined;
}

export function resolveFirebaseAuthInitialization<TApp, TAuth, TPersistence, TStorage>(
  input: FirebaseAuthInitInput<TApp, TAuth, TPersistence, TStorage>,
): { auth: TAuth; persistenceKind: MobileAuthPersistenceKind } {
  if (input.platformOS !== 'web' && typeof input.getReactNativePersistence === 'function') {
    try {
      const persistence = input.getReactNativePersistence(input.storage);
      const auth = input.initializeAuth(input.app, { persistence });
      return { auth, persistenceKind: 'react-native-async-storage' };
    } catch (err) {
      const code = extractErrorCode(err);
      if (code === 'auth/already-initialized') {
        return {
          auth: input.getAuth(input.app),
          persistenceKind: 'react-native-async-storage',
        };
      }
      throw err;
    }
  }

  return {
    auth: input.getAuth(input.app),
    persistenceKind: input.platformOS === 'web' ? 'browser-local' : 'memory',
  };
}
