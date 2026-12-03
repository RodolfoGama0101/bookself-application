import js from '@eslint/js';
import eslintConfigPrettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'node_modules/**',
      '.next/**',
      'apps/web/.next/**',
      'apps/web/next-env.d.ts',
      'apps/mobile/.expo/**',
      'apps/mobile/nativewind-env.d.ts',
      '.turbo/**',
      'dist/**',
      'build/**',
      'apps/api/**',
      'packages/api-client/src/generated/**',
      'pnpm-lock.yaml',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  eslintConfigPrettier,
);
