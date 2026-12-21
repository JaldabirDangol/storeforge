// jest-expo with Bun's isolated installs: every package lives under node_modules/.bun/<name>@<v>/
// node_modules/<name>, so the default transformIgnorePatterns (which only knows .pnpm) would skip
// Expo and React Native sources. `.bun` is let through here; the real package folder after it is
// then checked against the same list. openapi-fetch ships ESM, so it is transformed too.
const transformed = [
  '\\.bun',
  'react-native',
  '@react-native',
  '@react-native-community',
  '@react-native-async-storage',
  'expo',
  '@expo',
  '@expo-google-fonts',
  'react-navigation',
  '@react-navigation',
  'standard-navigation',
  'openapi-fetch',
  '@tanstack',
];

/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Reanimated 4 and Worklets run their JS implementations in Jest (their documented resolver).
  resolver: require.resolve('react-native-reanimated/jest/resolver.js'),
  // Like Metro's nodeModulesPaths: workspace packages (packages/*/dist) are transformed with this
  // app's Babel preset, so the helpers it adds (@babel/runtime) resolve from this app.
  modulePaths: ['<rootDir>/node_modules'],
  roots: ['<rootDir>/src', '<rootDir>/app', '<rootDir>/test'],
  setupFiles: ['<rootDir>/test/setup-env.ts'],
  setupFilesAfterEnv: ['<rootDir>/test/setup.ts'],
  transformIgnorePatterns: [
    `/node_modules/(?!(${transformed.join('|')}))`,
    '/node_modules/react-native-reanimated/plugin/',
    '/node_modules/@react-native/babel-preset/',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/.expo/', '/.expo-export/'],
  clearMocks: true,
};
