// Shared ESLint flat config for every workspace.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Session-level tenant settings leak to the next request on a pooled connection
 * (Phase 0, Issue 2). Only transaction-local set_config(..., true) is allowed.
 */
const bannedTenantSettings = [
  {
    selector: 'Literal[value=/set_config\\([^)]*,\\s*false\\s*\\)/i]',
    message: 'Use set_config(..., true): session-level settings leak tenant ids between requests.',
  },
  {
    selector: 'TemplateElement[value.raw=/set_config\\([^)]*,\\s*false\\s*\\)/i]',
    message: 'Use set_config(..., true): session-level settings leak tenant ids between requests.',
  },
  {
    selector: 'Literal[value=/^\\s*set\\s+(session\\s+)?app\\./i]',
    message: 'Do not SET app.* settings: use the TenantDb wrapper (transaction-local).',
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.output/**',
      '**/node_modules/**',
      '**/.turbo/**',
      '**/coverage/**',
      '**/routeTree.gen.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      'no-restricted-syntax': ['error', ...bannedTenantSettings],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'off',
    },
  },
  prettier,
);
