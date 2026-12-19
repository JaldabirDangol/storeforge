/** SEC-RLS-08: many interleaved requests for two stores through the real api on a pool of 2. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PG_POOL } from '../../src/platform/db/index.js';
import type pg from 'pg';
import { AuthTestEnv } from '../support/auth.js';
import { api, must, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
let owners: Owner[];

beforeAll(async () => {
  await env.start('multi');
  owners = [
    await env.createOwner('a@concurrency.test', 'Concurrency A'),
    await env.createOwner('b@concurrency.test', 'Concurrency B'),
  ];
  for (const [i, owner] of owners.entries()) {
    must(
      await api(env, owner, 'POST', '/products', simpleProduct({ title: `Only store ${i}` })),
      201,
    );
  }
  env.app.get<pg.Pool>(PG_POOL).options.max = 2;
}, 120_000);

afterAll(async () => {
  await env.stop();
});

describe('SEC-RLS-08 concurrency', () => {
  it('SEC-RLS-08 answers 1,000 interleaved requests with only the caller’s rows', async () => {
    const one = async (n: number) => {
      const i = n % 2;
      const r = must(await api(env, owners[i]!, 'GET', '/products'), 200);
      expect(r.body.data.map((p: { title: string }) => p.title)).toEqual([`Only store ${i}`]);
    };
    for (let start = 0; start < 1000; start += 20) {
      await Promise.all(Array.from({ length: 20 }, (_, k) => one(start + k)));
    }
  }, 120_000);
});
