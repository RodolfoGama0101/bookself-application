import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AUTH_EDITORIAL_PILLARS,
  AUTH_EDITORIAL_QUOTE,
  getFirstAuthValidationField,
  validateAuthForm,
} from './auth.ts';

describe('validateAuthForm', () => {
  it('validates password reset using only the trimmed email', () => {
    assert.deepEqual(validateAuthForm('reset', { email: '   ', password: '' }), {
      email: 'Informe seu e-mail.',
    });
    assert.deepEqual(validateAuthForm('reset', { email: 'invalido', password: '' }), {
      email: 'Informe um e-mail válido.',
    });
    assert.equal(validateAuthForm('reset', { email: ' leitor@bookself.app ', password: '' }), null);
  });

  it('validates sign-in fields without enforcing sign-up password rules', () => {
    assert.deepEqual(validateAuthForm('sign_in', { email: '', password: '' }), {
      email: 'Informe seu e-mail.',
      password: 'Informe sua senha.',
    });
    assert.equal(validateAuthForm('sign_in', { email: 'user@example.com', password: '123' }), null);
  });

  it('validates sign-up without confirmation when requirePasswordConfirmation is omitted or false', () => {
    assert.deepEqual(
      validateAuthForm('sign_up', {
        email: 'user@example.com',
        password: '123',
      }),
      {
        password: 'A senha precisa ter pelo menos 6 caracteres.',
      },
    );

    assert.equal(
      validateAuthForm('sign_up', {
        email: 'reader@bookself.app',
        password: 'secret123',
      }),
      null,
    );
  });

  it('validates sign-up with password confirmation when requirePasswordConfirmation is true', () => {
    assert.deepEqual(
      validateAuthForm('sign_up', {
        email: 'reader@bookself.app',
        password: 'secret123',
        confirmPassword: '',
        requirePasswordConfirmation: true,
      }),
      {
        confirmPassword: 'Confirme sua senha.',
      },
    );

    assert.deepEqual(
      validateAuthForm('sign_up', {
        email: 'invalid-email',
        password: '123',
        confirmPassword: '456',
        requirePasswordConfirmation: true,
      }),
      {
        email: 'Informe um e-mail válido.',
        password: 'A senha precisa ter pelo menos 6 caracteres.',
        confirmPassword: 'As senhas não coincidem.',
      },
    );

    assert.equal(
      validateAuthForm('sign_up', {
        email: 'reader@bookself.app',
        password: 'secret123',
        confirmPassword: 'secret123',
        requirePasswordConfirmation: true,
      }),
      null,
    );
  });
});

describe('getFirstAuthValidationField', () => {
  it('returns the first invalid field in deterministic order', () => {
    assert.equal(getFirstAuthValidationField(null), null);
    assert.equal(getFirstAuthValidationField({}), null);
    assert.equal(
      getFirstAuthValidationField({
        confirmPassword: 'As senhas não coincidem.',
        password: 'A senha precisa ter pelo menos 6 caracteres.',
        email: 'Informe seu e-mail.',
      }),
      'email',
    );
    assert.equal(
      getFirstAuthValidationField({
        confirmPassword: 'As senhas não coincidem.',
        password: 'Informe sua senha.',
      }),
      'password',
    );
    assert.equal(
      getFirstAuthValidationField({
        confirmPassword: 'Confirme sua senha.',
      }),
      'confirmPassword',
    );
  });
});

describe('editorial auth constants', () => {
  it('exposes the three core Bookself pillars and literary quote', () => {
    assert.deepEqual(
      AUTH_EDITORIAL_PILLARS.map((pillar) => pillar.id),
      ['bible', 'books', 'media'],
    );
    assert.deepEqual(
      AUTH_EDITORIAL_PILLARS.map((pillar) => pillar.label),
      ['Bíblia', 'Livros', 'Mídias'],
    );
    assert.ok(AUTH_EDITORIAL_QUOTE.text.length > 0);
    assert.equal(AUTH_EDITORIAL_QUOTE.author, 'Jorge Luis Borges');
  });
});
