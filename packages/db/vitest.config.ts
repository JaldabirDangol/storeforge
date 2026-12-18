import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    // The database tests share one fresh database per run; keep files sequential.
    fileParallelism: false,
    globalSetup: ['test/support/global-setup.ts'],
  },
});
