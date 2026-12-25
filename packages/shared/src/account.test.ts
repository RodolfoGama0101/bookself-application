import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACCOUNT_DELETE_CONFIRMATION,
  ACCOUNT_EXPORT_SCHEMA_VERSION,
  accountExportSchema,
  buildAccountExportFilename,
  buildLibraryExportCsv,
  buildLibraryExportCsvFilename,
  DEFAULT_USER_PREFERENCES,
  deleteAccountRequestSchema,
  detectDeviceTimezone,
  formatReminderSummary,
  formatUserInitials,
  isValidDeleteConfirmation,
  isValidReminderTime,
  normalizeUserPreferences,
  parseLibraryCsvText,
  parseReminderTime,
  resolveAuthProviderLabel,
  translateFirebaseAuthError,
  updateUserProfileSchema,
  userPreferencesSchema,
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

  it('rejects empty profile updates and validates extended preferences', () => {
    assert.equal(updateUserProfileSchema.safeParse({}).success, false);
    assert.equal(updateUserProfileSchema.safeParse({ preferences: {} }).success, false);
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { comfortableReading: true },
      }).success,
      true,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { showHomeStreak: false, dailyBibleReminderEnabled: true },
      }).success,
      true,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        displayName: '  Maria Silva  ',
        timezone: 'America/Sao_Paulo',
        preferences: {
          theme: 'dark',
          locale: 'pt-BR',
          bibleTranslation: 'NVI',
          comfortableReading: true,
          showHomeStreak: false,
          dailyBibleReminderEnabled: true,
          dailyBibleReminderTime: '07:45',
          weeklyGoalsSummaryEnabled: true,
          weeklyGoalsSummaryDay: 0,
          weeklyGoalsSummaryTime: '19:30',
        },
      }).success,
      true,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { bibleTranslation: 'KJV' },
      }).success,
      false,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { dailyBibleReminderTime: '25:00' },
      }).success,
      false,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { weeklyGoalsSummaryTime: '8:00' },
      }).success,
      false,
    );
    assert.equal(
      updateUserProfileSchema.safeParse({
        preferences: { weeklyGoalsSummaryDay: 7 },
      }).success,
      false,
    );
  });

  it('fills legacy preference defaults and normalizes reminder helpers', () => {
    const legacyParsed = userPreferencesSchema.parse({
      theme: 'light',
      locale: 'pt-BR',
      bibleTranslation: 'ARC',
    });
    assert.deepEqual(legacyParsed, {
      ...DEFAULT_USER_PREFERENCES,
      theme: 'light',
    });

    assert.equal(isValidReminderTime('00:00'), true);
    assert.equal(isValidReminderTime('23:59'), true);
    assert.equal(isValidReminderTime('24:00'), false);
    assert.equal(isValidReminderTime('8:30'), false);
    assert.deepEqual(parseReminderTime('07:15'), { hour: 7, minute: 15 });
    assert.equal(parseReminderTime('99:00'), null);

    const normalized = normalizeUserPreferences({
      theme: 'dark',
      dailyBibleReminderTime: 'bad',
      weeklyGoalsSummaryDay: 99,
      showHomeStreak: false,
    });
    assert.equal(normalized.theme, 'dark');
    assert.equal(normalized.showHomeStreak, false);
    assert.equal(normalized.dailyBibleReminderTime, '08:00');
    assert.equal(normalized.weeklyGoalsSummaryDay, 0);
  });

  it('formats user initials and reminder summaries consistently', () => {
    assert.equal(formatUserInitials('Maria Silva', 'maria@example.com'), 'MS');
    assert.equal(formatUserInitials('João Pedro Almeida', null), 'JA');
    assert.equal(formatUserInitials('Alice', null), 'AL');
    assert.equal(formatUserInitials('', 'rodolfo.gama@example.com'), 'RG');
    assert.equal(formatUserInitials('', ''), 'BS');

    assert.equal(
      formatReminderSummary({
        dailyBibleReminderEnabled: false,
        dailyBibleReminderTime: '08:00',
        weeklyGoalsSummaryEnabled: false,
        weeklyGoalsSummaryDay: 0,
        weeklyGoalsSummaryTime: '19:00',
      }),
      'Nenhum lembrete ativo',
    );
    assert.equal(
      formatReminderSummary({
        dailyBibleReminderEnabled: true,
        dailyBibleReminderTime: '07:30',
        weeklyGoalsSummaryEnabled: false,
        weeklyGoalsSummaryDay: 0,
        weeklyGoalsSummaryTime: '19:00',
      }),
      'Bíblia diária às 07:30',
    );
    assert.equal(
      formatReminderSummary({
        dailyBibleReminderEnabled: true,
        dailyBibleReminderTime: '07:30',
        weeklyGoalsSummaryEnabled: true,
        weeklyGoalsSummaryDay: 0,
        weeklyGoalsSummaryTime: '19:00',
      }),
      'Bíblia diária às 07:30 · Metas Dom às 19:00',
    );
  });

  it('validates versioned account export schema and formats export filenames', () => {
    assert.equal(
      buildAccountExportFilename(new Date('2026-12-07T14:30:00Z')),
      'bookself-conta-2026-12-07.json',
    );
    assert.equal(
      buildLibraryExportCsvFilename(new Date('2026-12-07T14:30:00Z')),
      'bookself-biblioteca-2026-12-07.csv',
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

  it('exports and parses library CSV safely with quotes, semicolons, and BOM', () => {
    const csv = buildLibraryExportCsv({
      books: [
        {
          title: 'Confissões, "Edição Especial"',
          status: 'in_progress',
          rating: 5,
          tags: ['teologia', 'clássico'],
          notes: 'Nota com\nquebra de linha',
          updatedAt: '2026-12-10T10:00:00Z',
          details: {
            author: 'Agostinho de Hipona',
            totalPages: 420,
            currentPage: 120,
            isbn: '9788532600000',
            format: 'physical',
          },
        },
      ],
      mediaItems: [
        {
          type: 'series',
          title: 'The Chosen',
          status: 'in_progress',
          rating: 5,
          tags: ['história'],
          notes: '',
          updatedAt: '2026-12-11T10:00:00Z',
          details: {
            creator: 'Dallas Jenkins',
            currentEpisode: 4,
            totalEpisodes: 8,
          },
        },
      ],
    });

    const parsed = parseLibraryCsvText(csv);
    assert.equal(parsed.length, 3);
    assert.equal(parsed[0]?.[1], 'titulo');
    assert.equal(parsed[1]?.[0], 'book');
    assert.equal(parsed[1]?.[1], 'Confissões, "Edição Especial"');
    assert.equal(parsed[1]?.[11], 'Nota com\nquebra de linha');
    assert.equal(parsed[2]?.[0], 'series');
    assert.equal(parsed[2]?.[6], '4/8');

    const semicolonRows = parseLibraryCsvText('titulo;autor;paginas\nPeregrino;John Bunyan;240');
    assert.equal(semicolonRows.length, 2);
    assert.deepEqual(semicolonRows[1], ['Peregrino', 'John Bunyan', '240']);

    assert.throws(() => parseLibraryCsvText('apenas_uma_coluna'), /cabeçalho/i);
  });

  it('neutralizes CSV formula injection (CWE-1236) and preserves safe round-trip parsing', () => {
    const csv = buildLibraryExportCsv({
      books: [
        {
          title: '=HYPERLINK("https://evil.example","Clique")',
          status: 'planned',
          notes: '+1+1',
          tags: ['@tag'],
          details: { author: '-Autor', totalPages: 100, currentPage: 0 },
        },
        {
          title: "\t=CMD|' /C calc'!A0",
          status: 'planned',
          notes: ' =SUM(1,1)',
          details: { author: '\r=1+2', totalPages: 120, currentPage: 0 },
        },
        {
          title: "'Salem's Lot",
          status: 'completed',
          notes: 'Texto comum',
          details: { author: 'Stephen King', totalPages: 439, currentPage: 439 },
        },
      ],
    });

    const rawLines = csv.replace(/^\uFEFF/, '').split('\r\n');
    assert.match(
      rawLines[1] ?? '',
      /^book,"'=HYPERLINK\(""https:\/\/evil\.example"",""Clique""\)",'-Autor,/,
    );
    assert.match(rawLines[1] ?? '', /,'@tag,'\+1\+1,/);
    assert.match(rawLines[2] ?? '', /,'\t=CMD\|' \/C calc'!A0,/);
    assert.match(rawLines[2] ?? '', /"'\r=1\+2"/);
    assert.match(rawLines[2] ?? '', /,"' =SUM\(1,1\)",/);
    assert.match(rawLines[3] ?? '', /^book,'Salem's Lot,Stephen King,/);

    const parsed = parseLibraryCsvText(csv);
    assert.equal(parsed[1]?.[1], '=HYPERLINK("https://evil.example","Clique")');
    assert.equal(parsed[1]?.[2], '-Autor');
    assert.equal(parsed[1]?.[10], '@tag');
    assert.equal(parsed[1]?.[11], '+1+1');
    assert.equal(parsed[2]?.[1], "\t=CMD|' /C calc'!A0");
    assert.equal(parsed[2]?.[2], '\r=1+2');
    assert.equal(parsed[2]?.[11], ' =SUM(1,1)');
    assert.equal(parsed[3]?.[1], "'Salem's Lot");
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
