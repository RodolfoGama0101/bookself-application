import { type AccountAuthErrorContext, translateFirebaseAuthError } from '@bookself/shared';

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

export function formatFirebaseAuthError(
  err: unknown,
  context: AccountAuthErrorContext,
): MobileAuthError {
  if (err instanceof MobileAuthError) {
    return err;
  }

  return new MobileAuthError(translateFirebaseAuthError(err, context));
}

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthCredentials(
  mode: 'sign_in' | 'sign_up' | 'reset',
  input: { email: string; password: string; confirmPassword?: string },
): AuthValidationErrors | null {
  const errors: AuthValidationErrors = {};
  const trimmedEmail = input.email.trim();

  if (!trimmedEmail) {
    errors.email = 'Informe seu e-mail.';
  } else if (!SIMPLE_EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Informe um e-mail válido.';
  }

  if (mode === 'reset') {
    return Object.keys(errors).length > 0 ? errors : null;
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
