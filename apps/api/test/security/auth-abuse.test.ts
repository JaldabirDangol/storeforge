/** SEC-ABUSE-06: sign-in limits are counted in PostgreSQL, so they hold across api instances. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { ACCOUNT_SIGN_IN_LIMIT, AUTH_MAILER } from '../../src/platform/auth/index.js';
import { configureApp } from '../../src/platform/http/index.js';
import { AuthTestEnv, nextIp } from '../support/auth.js';

const env = new AuthTestEnv();
let second: NestExpressApplication;

beforeAll(async () => {
  await env.start('multi');
  await env.createOwner('owner@instances.test', 'Two instances');
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env.config)] })
    .overrideProvider(AUTH_MAILER)
    .useValue(env.mailer)
    .compile();
  second = moduleRef.createNestApplication<NestExpressApplication>({
    bodyParser: false,
    logger: false,
  });
  configureApp(second, env.config);
  await second.init();
}, 120_000);

afterAll(async () => {
  await second?.close();
  await env.stop();
});

describe('SEC-ABUSE-06 limits across instances', () => {
  it('SEC-ABUSE-06 one account is limited although requests alternate', async () => {
    const statuses: number[] = [];
    for (let i = 0; i <= ACCOUNT_SIGN_IN_LIMIT.account.max; i += 1) {
      const app = i % 2 ? second : env.app;
      const r = await request(app.getHttpServer())
        .post('/api/v1/auth/sign-in/email')
        .set('Host', env.config.adminHost)
        .set('Origin', env.config.adminOrigin)
        .set('X-Forwarded-For', nextIp())
        .send({ email: 'owner@instances.test', password: 'wrong password 1' });
      statuses.push(r.status);
    }
    // Neither instance alone saw more than half the attempts.
    expect(statuses.at(-1)).toBe(429);
  });
});
