export type AuthFormMode = 'sign_in' | 'sign_up' | 'reset';

export type AuthFieldName = 'email' | 'password' | 'confirmPassword';

export interface AuthValidationErrors {
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export interface AuthEditorialPillar {
  id: 'bible' | 'books' | 'media';
  label: string;
  description: string;
}

export interface AuthEditorialQuote {
  text: string;
  author: string;
}

export const AUTH_EDITORIAL_PILLARS: readonly AuthEditorialPillar[] = [
  {
    id: 'bible',
    label: 'Bíblia',
    description: 'Planos diários, capítulos concluídos e notas de estudo.',
  },
  {
    id: 'books',
    label: 'Livros',
    description: 'Estante editorial com metas, páginas e citações.',
  },
  {
    id: 'media',
    label: 'Mídias',
    description: 'Filmes, séries e músicas organizados em coleções.',
  },
] as const;

export const AUTH_EDITORIAL_QUOTE: AuthEditorialQuote = {
  text: 'Sempre imaginei que o paraíso fosse uma espécie de biblioteca.',
  author: 'Jorge Luis Borges',
};

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAuthForm(
  mode: AuthFormMode,
  input: {
    email: string;
    password: string;
    confirmPassword?: string;
    requirePasswordConfirmation?: boolean;
  },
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

  if (mode === 'sign_up' && input.requirePasswordConfirmation) {
    if (!input.confirmPassword) {
      errors.confirmPassword = 'Confirme sua senha.';
    } else if (input.confirmPassword !== input.password) {
      errors.confirmPassword = 'As senhas não coincidem.';
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

export function getFirstAuthValidationField(
  errors: AuthValidationErrors | null,
): AuthFieldName | null {
  if (!errors) return null;
  if (errors.email) return 'email';
  if (errors.password) return 'password';
  if (errors.confirmPassword) return 'confirmPassword';
  return null;
}
