import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatFirebaseAuthError,
  getFirstAuthValidationField,
  isMobileGoogleAuthConfigured,
  MobileAuthError,
  parseGoogleAuthSessionOutcome,
  resolveFirebaseAuthInitialization,
  resolveMobileAuthRouteDecision,
  resolveMobileGoogleAuthConfig,
  validateAuthCredentials,
} from './auth-helpers.ts';

describe('formatFirebaseAuthError', () => {
  it('maps invalid credentials, duplicate email, rate limit, network, unavailability, and expired session codes', () => {
    const invalidCreds = formatFirebaseAuthError({ code: 'auth/invalid-credential' }, 'sign_in');
    assert.ok(invalidCreds instanceof MobileAuthError);
    assert.equal(invalidCreds.kind, 'credentials');
    assert.match(invalidCreds.message, /E-mail ou senha incorretos/i);

    const emailInUse = formatFirebaseAuthError({ code: 'auth/email-already-in-use' }, 'sign_up');
    assert.equal(emailInUse.kind, 'validation');
    assert.match(emailInUse.message, /já está cadastrado/i);

    const rateLimit = formatFirebaseAuthError({ code: 'auth/too-many-requests' }, 'sign_in');
    assert.equal(rateLimit.kind, 'rate_limit');

    const network = formatFirebaseAuthError({ code: 'auth/network-request-failed' }, 'sign_in');
    assert.equal(network.kind, 'network');

    const unavailable = formatFirebaseAuthError({ code: 'auth/not-configured' }, 'sign_in');
    assert.equal(unavailable.kind, 'unavailable');
    assert.equal(unavailable.recoverable, false);

    const expired = formatFirebaseAuthError({ code: 'auth/user-token-expired' }, 'sign_in');
    assert.equal(expired.kind, 'session');
  });

  it('classifies TypeError fetch failures as network errors', () => {
    const err = formatFirebaseAuthError(new TypeError('Network request failed'), 'sign_in');
    assert.equal(err.kind, 'network');
    assert.equal(err.recoverable, true);
  });

  it('translates password reset, reauthentication, and account deletion contexts safely', () => {
    const reauthErr = formatFirebaseAuthError(
      { code: 'auth/invalid-credential' },
      'reauthenticate',
    );
    assert.match(reauthErr.message, /Senha atual incorreta/i);

    const resetErr = formatFirebaseAuthError({ code: 'auth/user-not-found' }, 'password_reset');
    assert.match(resetErr.message, /Se houver uma conta associada/i);

    const deleteErr = formatFirebaseAuthError(
      { code: 'auth/requires-recent-login' },
      'delete_account',
    );
    assert.equal(deleteErr.kind, 'session');
  });
});

describe('validateAuthCredentials', () => {
  it('validates password reset email without requiring password', () => {
    assert.deepEqual(validateAuthCredentials('reset', { email: '', password: '' }), {
      email: 'Informe seu e-mail.',
    });
    assert.equal(
      validateAuthCredentials('reset', { email: 'user@example.com', password: '' }),
      null,
    );
  });
  it('validates sign-in fields without enforcing sign-up password rules', () => {
    assert.deepEqual(validateAuthCredentials('sign_in', { email: '', password: '' }), {
      email: 'Informe seu e-mail.',
      password: 'Informe sua senha.',
    });
    assert.equal(
      validateAuthCredentials('sign_in', { email: 'user@example.com', password: '123' }),
      null,
    );
  });

  it('validates email format, password minimum length, and confirmation on sign-up', () => {
    assert.deepEqual(
      validateAuthCredentials('sign_up', {
        email: 'invalid-email',
        password: '123',
        confirmPassword: '456',
      }),
      {
        email: 'Informe um e-mail válido.',
        password: 'A senha precisa ter pelo menos 6 caracteres.',
        confirmPassword: 'As senhas não coincidem.',
      },
    );

    assert.equal(
      validateAuthCredentials('sign_up', {
        email: 'reader@bookself.app',
        password: 'secret123',
        confirmPassword: 'secret123',
      }),
      null,
    );
  });
});

describe('resolveMobileAuthRouteDecision', () => {
  it('gates navigation while auth is initializing', () => {
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: false,
        userUid: null,
        currentSegment: '(tabs)',
      }),
      'loading',
    );
  });

  it('redirects unauthenticated users outside /auth to /auth', () => {
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        currentSegment: '(tabs)',
      }),
      'redirect_to_auth',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        currentSegment: 'auth',
      }),
      'allow',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        currentSegment: 'vitrine',
      }),
      'allow',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        currentSegment: 'welcome',
        onboardingSeen: false,
      }),
      'allow',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        currentSegment: '(tabs)',
        onboardingSeen: false,
      }),
      'redirect_to_welcome',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: 'uid-123',
        currentSegment: 'welcome',
        onboardingSeen: true,
      }),
      'allow',
    );
  });

  it('redirects authenticated users away from /auth to tabs', () => {
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: 'uid-123',
        currentSegment: 'auth',
      }),
      'redirect_to_tabs',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: 'uid-123',
        currentSegment: '(tabs)',
      }),
      'allow',
    );
  });
});

describe('resolveFirebaseAuthInitialization', () => {
  it('initializes React Native Auth with AsyncStorage persistence on native platforms', () => {
    const fakeApp = { name: 'app' };
    const fakeStorage = { name: 'async-storage' };
    const fakePersistence = { type: 'LOCAL' };
    const fakeAuth = { app: fakeApp };

    let receivedStorage: unknown;
    let initializeCalls = 0;

    const result = resolveFirebaseAuthInitialization({
      platformOS: 'android',
      app: fakeApp,
      storage: fakeStorage,
      getAuth: () => {
        throw new Error('getAuth should not be called');
      },
      initializeAuth: (_app, deps) => {
        initializeCalls += 1;
        assert.equal(deps.persistence, fakePersistence);
        return fakeAuth;
      },
      getReactNativePersistence: (storage) => {
        receivedStorage = storage;
        return fakePersistence;
      },
    });

    assert.equal(initializeCalls, 1);
    assert.equal(receivedStorage, fakeStorage);
    assert.equal(result.auth, fakeAuth);
    assert.equal(result.persistenceKind, 'react-native-async-storage');
  });

  it('falls back to getAuth when native Auth was already initialized (e.g. fast refresh)', () => {
    const fakeApp = { name: 'app' };
    const fakeAuth = { app: fakeApp };
    let getAuthCalls = 0;

    const result = resolveFirebaseAuthInitialization({
      platformOS: 'ios',
      app: fakeApp,
      storage: {},
      getAuth: () => {
        getAuthCalls += 1;
        return fakeAuth;
      },
      initializeAuth: () => {
        throw Object.assign(new Error('Already initialized'), { code: 'auth/already-initialized' });
      },
      getReactNativePersistence: () => ({}),
    });

    assert.equal(getAuthCalls, 1);
    assert.equal(result.auth, fakeAuth);
    assert.equal(result.persistenceKind, 'react-native-async-storage');
  });

  it('uses getAuth with browser-local persistence on web', () => {
    const fakeApp = { name: 'app' };
    const fakeAuth = { app: fakeApp };

    const result = resolveFirebaseAuthInitialization({
      platformOS: 'web',
      app: fakeApp,
      storage: {},
      getAuth: () => fakeAuth,
      initializeAuth: () => {
        throw new Error('initializeAuth should not be called on web');
      },
      getReactNativePersistence: () => ({}),
    });

    assert.equal(result.auth, fakeAuth);
    assert.equal(result.persistenceKind, 'browser-local');
  });
});

describe('getFirstAuthValidationField', () => {
  it('returns the first invalid field in deterministic order', () => {
    assert.equal(
      getFirstAuthValidationField(
        validateAuthCredentials('sign_up', {
          email: 'bad',
          password: '123',
          confirmPassword: '456',
        }),
      ),
      'email',
    );
    assert.equal(
      getFirstAuthValidationField(
        validateAuthCredentials('sign_up', {
          email: 'reader@bookself.app',
          password: '123',
          confirmPassword: '456',
        }),
      ),
      'password',
    );
    assert.equal(
      getFirstAuthValidationField(
        validateAuthCredentials('sign_up', {
          email: 'reader@bookself.app',
          password: 'secret123',
          confirmPassword: '456',
        }),
      ),
      'confirmPassword',
    );
  });
});

describe('mobile Google OAuth helpers', () => {
  it('resolves trimmed client IDs from environment variables', () => {
    const config = resolveMobileGoogleAuthConfig({
      EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: '  web-client.apps.googleusercontent.com  ',
      EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: '   ',
      EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID: 'android-client.apps.googleusercontent.com',
    });

    assert.deepEqual(config, {
      webClientId: 'web-client.apps.googleusercontent.com',
      androidClientId: 'android-client.apps.googleusercontent.com',
    });
  });

  it('determines platform configuration availability accurately', () => {
    assert.equal(isMobileGoogleAuthConfigured('web', {}), true);
    assert.equal(isMobileGoogleAuthConfigured('ios', {}), false);
    assert.equal(isMobileGoogleAuthConfigured('android', {}), false);
    assert.equal(isMobileGoogleAuthConfigured('ios', { iosClientId: 'ios-id' }), true);
    assert.equal(isMobileGoogleAuthConfigured('ios', { webClientId: 'web-id' }), true);
    assert.equal(isMobileGoogleAuthConfigured('android', { androidClientId: 'android-id' }), true);
    assert.equal(isMobileGoogleAuthConfigured('android', { webClientId: 'web-id' }), true);
  });

  it('parses auth session success, cancel, error, and missing idToken outcomes', () => {
    assert.deepEqual(
      parseGoogleAuthSessionOutcome({
        type: 'success',
        authentication: { idToken: 'token-from-auth' },
      }),
      { status: 'success', idToken: 'token-from-auth' },
    );

    assert.deepEqual(
      parseGoogleAuthSessionOutcome({
        type: 'success',
        params: { id_token: 'token-from-params' },
      }),
      { status: 'success', idToken: 'token-from-params' },
    );

    assert.deepEqual(parseGoogleAuthSessionOutcome({ type: 'cancel' }), {
      status: 'cancelled',
    });
    assert.deepEqual(parseGoogleAuthSessionOutcome({ type: 'dismiss' }), {
      status: 'cancelled',
    });
    assert.deepEqual(parseGoogleAuthSessionOutcome(null), {
      status: 'cancelled',
    });

    const missingToken = parseGoogleAuthSessionOutcome({ type: 'success' });
    assert.equal(missingToken.status, 'error');

    const failed = parseGoogleAuthSessionOutcome({
      type: 'error',
      error: { message: 'Access denied' },
    });
    assert.deepEqual(failed, { status: 'error', message: 'Access denied' });
  });
});
