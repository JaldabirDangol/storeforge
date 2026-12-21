import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../src/platform/config/index.js';

export const ADMIN_ORIGIN = 'https://admin.test.example';

/** Points nowhere: nothing listens on port 1, so connections fail at once. */
export const UNREACHABLE_DATABASE_URL = 'postgres://postgres@127.0.0.1:1/unreachable';

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'test',
    port: 0,
    deploymentMode: 'single',
    databaseUrl: UNREACHABLE_DATABASE_URL,
    adminHost: 'admin.test.example',
    storeHost: 'shop.test.example',
    apiHost: undefined,
    publicHttpsPort: undefined,
    adminOrigin: ADMIN_ORIGIN,
    // Out of the way: the suites hammer routes; the limits have their own tests.
    rateLimits: { storePerMinute: 1_000_000, adminPerMinute: 1_000_000 },
    authSecret: 'test-only-secret-test-only-secret-0123456789',
    // A fresh directory per config: tests never share or pollute uploaded files.
    storage: { driver: 'disk', mediaDir: mkdtempSync(join(tmpdir(), 'sf-media-test-')) },
    ...overrides,
  };
}
