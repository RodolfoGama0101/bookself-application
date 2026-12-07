import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatFirebaseAuthError,
  MobileAuthError,
  resolveFirebaseAuthInitialization,
  resolveMobileAuthRouteDecision,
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
        demoActive: false,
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
        demoActive: false,
        currentSegment: '(tabs)',
      }),
      'redirect_to_auth',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        demoActive: false,
        currentSegment: 'auth',
      }),
      'allow',
    );
  });

  it('redirects authenticated or demo users away from /auth to tabs', () => {
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: 'uid-123',
        demoActive: false,
        currentSegment: 'auth',
      }),
      'redirect_to_tabs',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: null,
        demoActive: true,
        currentSegment: 'auth',
      }),
      'redirect_to_tabs',
    );
    assert.equal(
      resolveMobileAuthRouteDecision({
        authReady: true,
        userUid: 'uid-123',
        demoActive: false,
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
