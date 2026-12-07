import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  ACCOUNT_EXPORT_SCHEMA_VERSION,
  accountExportSchema,
  buildAccountExportFilename,
  deleteAccountRequestSchema,
  detectDeviceTimezone,
  isValidDeleteConfirmation,
  resolveAuthProviderLabel,
  translateFirebaseAuthError,
  updateUserProfileSchema,
} from './account.ts';

describe('account helpers & schemas', () => {
  it('validates delete confirmation strictly', () => {
    assert.equal(isValidDeleteConfirmation(ACCOUNT_DELETE_CONFIRMATION), true);
    assert.equal(isValidDeleteConfirmation('  EXCLUIR  '), true);
    assert.equal(isValidDeleteConfirmation('excluir'), false);
    assert.equal(isValidDeleteConfirmation('delete'), false);

    assert.equal(deleteAccountRequestSchema.safeParse({ confirmation: 'EXCLUIR' }).success, true);
    assert.equal(deleteAccountRequestSchema.safeParse({ confirmation: 'NO' }).success, false);
  });

  it('rejects empty profile updates and validates preferences', () => {
    assert.equal(updateUserProfileSchema.safeParse({}).success, false);
    assert.equal(updateUserProfileSchema.safeParse({ preferences: {} }).success, false);
    assert.equal(
      updateUserProfileSchema.safeParse({
        displayName: '  Maria Silva  ',
        timezone: 'America/Sao_Paulo',
        preferences: { theme: 'dark', locale: 'pt-BR', bibleTranslation: 'NVI' },
      }).success,
      true,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { bibleTranslation: 'KJV' },
      }).success,
      false,
    );
  });

  it('validates versioned account export schema and formats filename', () => {
    assert.equal(
      buildAccountExportFilename(new Date('2026-12-07T14:30:00Z')),
      'bookself-conta-2026-12-07.json',
    );
    const parsed = accountExportSchema.safeParse({
      schemaVersion: ACCOUNT_EXPORT_SCHEMA_VERSION,
      exportedAt: '2026-12-07T14:30:00Z',
      account: {
        uid: 'uid-1',
        email: 'leitor@bookself.app',
        emailVerified: true,
        authProvider: 'password',
        displayName: 'Leitor',
        timezone: 'America/Sao_Paulo',
        preferences: { theme: 'system', locale: 'pt-BR', bibleTranslation: 'ARC' },
        createdAt: null,
        updatedAt: null,
        activeBiblePlanId: null,
        readingGoal: null,
      },
      summary: {},
      books: [],
      mediaItems: [],
      collections: [],
      readingSessions: [],
      biblePlans: [],
      bibleActivity: [],
      counts: {
        books: 0,
        mediaItems: 0,
        collections: 0,
        readingSessions: 0,
        biblePlans: 0,
        bibleActivityMonths: 0,
      },
    });
    assert.equal(parsed.success, true);
  });

  it('resolves auth provider labels and device timezone safely', () => {
    assert.equal(resolveAuthProviderLabel('password'), 'E-mail e senha');
    assert.equal(resolveAuthProviderLabel('google.com'), 'Google');
    assert.equal(resolveAuthProviderLabel('dev'), 'Dev local');
    assert.equal(resolveAuthProviderLabel('unknown'), 'Conta autenticada');

    const tz = detectDeviceTimezone('America/Sao_Paulo');
    assert.ok(tz.length > 0 && tz !== 'Local');
  });

  it('translates Firebase Auth errors to safe Portuguese messages without leaking raw details', () => {
    const signInErr = translateFirebaseAuthError(
      new Error('Firebase: Error (auth/invalid-credential).'),
      'sign_in',
    );
    assert.equal(signInErr.kind, 'credentials');
    assert.match(signInErr.message, /E-mail ou senha incorretos/i);
    assert.doesNotMatch(signInErr.message, /Firebase: Error/i);

    const reauthErr = translateFirebaseAuthError({ code: 'auth/wrong-password' }, 'reauthenticate');
    assert.equal(reauthErr.kind, 'credentials');
    assert.match(reauthErr.message, /Senha atual incorreta/i);

    const resetUserNotFound = translateFirebaseAuthError(
      { code: 'auth/user-not-found' },
      'password_reset',
    );
    assert.match(resetUserNotFound.message, /Se houver uma conta associada/i);

    const requiresRecent = translateFirebaseAuthError(
      { code: 'auth/requires-recent-login' },
      'delete_account',
    );
    assert.equal(requiresRecent.kind, 'session');
    assert.match(requiresRecent.message, /confirme sua senha ou entre novamente/i);

    const unknownErr = translateFirebaseAuthError(
      new Error('internal secret url https://identitytoolkit.googleapis.com/secret'),
      'sign_in',
    );
    assert.equal(unknownErr.kind, 'unknown');
    assert.doesNotMatch(unknownErr.message, /identitytoolkit/i);
  });
});
