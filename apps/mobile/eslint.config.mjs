import base from '@storeforge/config/eslint';
import globals from 'globals';

export default [
  ...base,
  {
    ignores: ['.expo/**', '.expo-export/**', 'android/**', 'ios/**', 'expo-env.d.ts'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser, __DEV__: 'readonly' },
    },
  },
  {
    files: ['**/*.test.{ts,tsx}', 'test/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.jest } },
    // jest.mock factories and setup files load modules with require().
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Config files run in Node with CommonJS.
    files: ['babel.config.js', 'metro.config.js', 'jest.config.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
];
