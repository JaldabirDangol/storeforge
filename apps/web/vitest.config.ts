import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Tests render components directly; the Start plugin is not needed here.
export default defineConfig({
  plugins: [viteReact()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['./src/test/setup.ts'],
  },
});
