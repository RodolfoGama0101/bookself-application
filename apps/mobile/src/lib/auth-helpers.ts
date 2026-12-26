import {
  type AccountAuthErrorContext,
  type AuthFieldName,
  type AuthFormMode,
  type AuthValidationErrors,
  getFirstAuthValidationField,
  translateFirebaseAuthError,
  validateAuthForm,
} from '@bookself/shared';

export type { AuthFieldName, AuthFormMode, AuthValidationErrors };
export { getFirstAuthValidationField };

export type MobileAuthMode = 'firebase' | 'unauthenticated';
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

export type MobileAuthRouteDecision =
  'loading' | 'redirect_to_welcome' | 'redirect_to_auth' | 'redirect_to_tabs' | 'allow';

export interface MobileGoogleAuthConfig {
  webClientId?: string;
  iosClientId?: string;
  androidClientId?: string;
}

export type MobileGoogleAuthSessionOutcome =
  | { status: 'success'; idToken: string }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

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

export function validateAuthCredentials(
  mode: AuthFormMode,
  input: { email: string; password: string; confirmPassword?: string },
): AuthValidationErrors | null {
  return validateAuthForm(mode, {
    ...input,
    requirePasswordConfirmation: mode === 'sign_up',
  });
}

export function resolveMobileGoogleAuthConfig(
  env: Record<string, string | undefined> = process.env,
): MobileGoogleAuthConfig {
  const webClientId = env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim() || undefined;
  const iosClientId = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim() || undefined;
  const androidClientId = env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID?.trim() || undefined;

  return {
    ...(webClientId ? { webClientId } : {}),
    ...(iosClientId ? { iosClientId } : {}),
    ...(androidClientId ? { androidClientId } : {}),
  };
}

export function isMobileGoogleAuthConfigured(
  platformOS: string,
  config: MobileGoogleAuthConfig,
): boolean {
  if (platformOS === 'web') {
    return true;
  }
  if (platformOS === 'ios') {
    return Boolean(config.iosClientId || config.webClientId);
  }
  if (platformOS === 'android') {
    return Boolean(config.androidClientId || config.webClientId);
  }
  return Boolean(config.webClientId);
}

export function parseGoogleAuthSessionOutcome(
  result: {
    type?: string;
    authentication?: { idToken?: string | null } | null;
    params?: Record<string, string | undefined>;
    error?: { message?: string | null } | null;
  } | null,
): MobileGoogleAuthSessionOutcome {
  if (!result || result.type === 'cancel' || result.type === 'dismiss') {
    return { status: 'cancelled' };
  }
  if (result.type === 'success') {
    const idToken = result.authentication?.idToken?.trim() || result.params?.id_token?.trim() || '';
    if (idToken) {
      return { status: 'success', idToken };
    }
    return {
      status: 'error',
      message: 'O Google não retornou um token de autenticação válido.',
    };
  }
  if (result.type === 'error') {
    return {
      status: 'error',
      message:
        result.error?.message?.trim() || 'Não foi possível concluir a autenticação com Google.',
    };
  }
  return { status: 'cancelled' };
}

export function resolveMobileAuthRouteDecision(input: {
  authReady: boolean;
  userUid: string | null;
  currentSegment: string | undefined;
  onboardingSeen?: boolean;
}): MobileAuthRouteDecision {
  if (!input.authReady) {
    return 'loading';
  }

  if (input.currentSegment === 'vitrine' || input.currentSegment === 'welcome') {
    return 'allow';
  }

  if (input.userUid !== null) {
    return input.currentSegment === 'auth' ? 'redirect_to_tabs' : 'allow';
  }

  if (input.onboardingSeen === false) {
    return 'redirect_to_welcome';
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
