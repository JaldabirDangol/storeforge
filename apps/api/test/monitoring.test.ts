/** Optional error reporting: off without a DSN, scrubbed events with one. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadWorkerConfig } from '../src/platform/config/index.js';
import { JsonLogger } from '../src/platform/logging/index.js';
import {
  captureLogEntry,
  flushMonitoring,
  initMonitoring,
} from '../src/platform/monitoring/index.js';
import { PlatformTestController, createTestApp } from './support/app.js';
import { testConfig } from './support/config.js';

const base = {
  DATABASE_URL: 'postgres://app_user:pw@localhost:5432/db',
  ADMIN_HOST: 'admin.example.com',
  STORE_HOST: 'shop.example.com',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
};

const received: { url: string; body: string }[] = [];
let server: Server;
let dsn: string;
let app: NestExpressApplication;

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      received.push({ url: req.url ?? '', body });
      res.end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  dsn = `http://publickey@127.0.0.1:${(server.address() as AddressInfo).port}/7`;
  initMonitoring({ dsn, environment: 'test', release: '9.9.9' }, 'api');
  app = await createTestApp(testConfig(), [PlatformTestController]);
});

afterAll(async () => {
  initMonitoring(undefined, 'api');
  await app.close();
  server.close();
});

describe('configuration', () => {
  it('is off when unset or empty, and refuses a wrong DSN', () => {
    expect(loadConfig(base).monitoring).toBeUndefined();
    expect(loadConfig({ ...base, SENTRY_DSN: '' }).monitoring).toBeUndefined();
    expect(loadConfig({ ...base, SENTRY_DSN: dsn }).monitoring).toEqual({
      dsn,
      environment: 'development',
      release: undefined,
    });
    expect(
      loadWorkerConfig({ DATABASE_URL: base.DATABASE_URL, SENTRY_DSN: dsn }).monitoring,
    ).toBeDefined();
    expect(() => loadConfig({ ...base, SENTRY_DSN: 'nope' })).toThrow(ConfigError);
  });
});

describe('api error reporting', () => {
  it('reports an unexpected error once, without SQL input or tokens', async () => {
    received.length = 0;
    const res = await request(app.getHttpServer()).get(
      '/api/v1/__test/boom?email=sita@example.com',
    );
    expect(res.status).toBe(500);
    await flushMonitoring();
    expect(received).toHaveLength(1);
    expect(received[0]!.url).toContain('/api/7/envelope/?sentry_key=publickey');
    const event = JSON.parse(received[0]!.body.split('\n')[2]!) as {
      tags: Record<string, string>;
      release: string;
      transaction: string;
    };
    expect(event.release).toBe('9.9.9');
    expect(event.transaction).toBe('/api/v1/__test/boom');
    expect(event.tags).toMatchObject({ runtime: 'api', requestId: res.body.requestId });
    expect(received[0]!.body).not.toContain('tok-in-sql-0006');
    expect(received[0]!.body).not.toContain('sita@');
  });

  it('does not report client errors', async () => {
    received.length = 0;
    await request(app.getHttpServer()).get('/api/v1/nothing-here').expect(404);
    await flushMonitoring();
    expect(received).toHaveLength(0);
  });

  it('reports background failures logged as errors', async () => {
    received.length = 0;
    const logger = new JsonLogger({ write: () => {}, report: captureLogEntry });
    logger.error(
      { msg: 'mail given up', error: '550 no such user sita@example.com' },
      undefined,
      'Outbox',
    );
    logger.warn({ msg: 'only a warning' }, 'Outbox');
    await flushMonitoring();
    expect(received).toHaveLength(1);
    expect(received[0]!.body).toContain('mail given up');
    expect(received[0]!.body).not.toContain('sita@');
  });
});
