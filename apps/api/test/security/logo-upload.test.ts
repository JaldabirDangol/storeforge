/**
 * The store logo upload (roadmap task 28 with the task 17 image pipeline): the SEC-UPLOAD rules,
 * authorization per role, and that one store can never read or name another store's file.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import request from 'supertest';
import { MAX_IMAGE_UPLOAD_BYTES } from '@storeforge/contracts';
import { AuthTestEnv, nextIp, type Actor, type CallResult } from '../support/auth.js';
import { ADMIN, api, createTeam, must, type Team } from '../support/catalog.js';
import {
  SECRET_MARKER,
  SVG,
  filesUnder,
  getBytes,
  jpegWithExif,
  png,
  type UploadFile,
} from '../support/images.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const env = new AuthTestEnv();
const HOST_A = 'logo-a.test.example';
const HOST_B = 'logo-b.test.example';
const LOGO = `${ADMIN}/settings/theme/logo`;
let a: Team;
let b: Team;

const stored = () => filesUnder(env.config.storage.mediaDir);
const storeLogoUrl = async (host: string): Promise<string | null> =>
  (await env.call('GET', '/api/v1/store/storefront', { host, origin: null })).body.logoUrl as
    string | null;

function upload(
  actor: Actor | null,
  file: UploadFile | null,
  headers: Record<string, string> = {},
): Promise<CallResult> {
  let req = request(env.app.getHttpServer())
    .post(LOGO)
    .set('Host', env.config.adminHost)
    .set('Origin', env.config.adminOrigin)
    .set('X-Forwarded-For', nextIp());
  if (actor) req = req.set('Cookie', actor.cookie);
  for (const [k, v] of Object.entries(headers)) req = req.set(k, v);
  if (file)
    req = req.attach('file', file.data, { filename: file.filename, contentType: file.contentType });
  return req.then((res) => ({
    status: res.status,
    body: (res.body ?? {}) as CallResult['body'],
    headers: res.headers as CallResult['headers'],
    setCookies: [],
  }));
}

const jpeg = async (filename = 'logo.jpg'): Promise<UploadFile> => ({
  data: await jpegWithExif(700, 500),
  filename,
  contentType: 'image/jpeg',
});

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'logoa');
  b = await createTeam(env, 'logob');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, HOST_A, b.owner.businessId, HOST_B],
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

describe('authorization', () => {
  it('needs a session and settings:manage', async () => {
    const before = stored().length;
    expect((await upload(null, await jpeg())).status).toBe(401);
    for (const actor of [a.manager, a.staff]) {
      expect((await upload(actor, await jpeg())).status).toBe(403);
    }
    expect(stored()).toHaveLength(before);
  });
});

describe('what is accepted', () => {
  it('refuses SVG, renamed files and a missing file, storing nothing', async () => {
    const before = stored().length;
    const bad: UploadFile[] = [
      { data: SVG, filename: 'logo.png', contentType: 'image/png' },
      { data: Buffer.from('<html></html>'), filename: 'x.jpg', contentType: 'image/jpeg' },
      { data: Buffer.from('%PDF-1.7'), filename: 'x.png', contentType: 'image/png' },
    ];
    for (const file of bad) {
      const r = await upload(a.owner, file);
      expect(r.status).toBe(422);
      expect(r.body.code).toBe('UNSUPPORTED_IMAGE_TYPE');
    }
    const none = await upload(a.owner, null);
    expect(none.status).toBe(422);
    expect(none.body.code).toBe('FILE_REQUIRED');
    expect(stored()).toHaveLength(before);
  });

  it('refuses more than 10 MB with 413', async () => {
    const r = await upload(a.owner, {
      data: Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1, 0xff),
      filename: 'big.jpg',
      contentType: 'image/jpeg',
    });
    expect(r.status).toBe(413);
  });

  it('re-encodes: no EXIF, nothing appended, the file name never used', async () => {
    const data = Buffer.concat([
      await jpegWithExif(700, 500),
      Buffer.from('<script>alert(1)</script>'),
    ]);
    const r = must(
      await upload(a.owner, { data, filename: '../../etc/passwd.jpg', contentType: 'image/jpeg' }),
      201,
    );
    expect(r.body.logoRef).toMatch(/^media\/[0-9a-f]{32}\/w320\.webp$/);
    expect(r.body.logoUrl).toBe(`${LOGO}/${String(r.body.logoRef).slice('media/'.length)}`);
    expect(r.headers.etag).toMatch(/^"\d+"$/);
    const mine = stored().filter((f) => f.startsWith(`${a.owner.businessId}/store-logo/`));
    expect(mine).toHaveLength(1);
    expect(mine[0]).not.toContain('passwd');
    const bytes = readFileSync(join(env.config.storage.mediaDir, mine[0]!));
    expect((await sharp(bytes).metadata()).exif).toBeUndefined();
    expect(bytes.includes(SECRET_MARKER)).toBe(false);
    expect(bytes.includes('<script>')).toBe(false);
  });
});

describe('serving and replacing', () => {
  it('publishes the logo on the own store host only, and drops the replaced file', async () => {
    must(await upload(a.owner, await jpeg()), 201);
    const first = (await storeLogoUrl(HOST_A))!;
    expect(first).toMatch(/^\/api\/v1\/store\/logo\/[0-9a-f]{32}\/w320\.webp$/);
    const got = await getBytes(env, HOST_A, first);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/webp');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.headers['content-security-policy']).toContain("default-src 'none'");
    for (const host of [HOST_B, env.config.adminHost, 'unknown.test.example']) {
      expect((await getBytes(env, host, first)).status, host).toBe(404);
    }

    const small = { data: await png(64, 64), filename: 'b.png', contentType: 'image/png' };
    const replaced = must(await upload(a.admin, small), 201);
    expect(replaced.body.logoRef).toMatch(/w64\.webp$/);
    expect((await getBytes(env, HOST_A, first)).status).toBe(404);
    expect(stored().filter((f) => f.startsWith(`${a.owner.businessId}/`))).toHaveLength(1);

    const theme = must(await api(env, a.owner, 'PATCH', '/settings/theme', { logoRef: null }), 200);
    expect(theme.body).toMatchObject({ logoRef: null, logoUrl: null });
    expect(await storeLogoUrl(HOST_A)).toBeNull();
    expect(stored().filter((f) => f.startsWith(`${a.owner.businessId}/`))).toHaveLength(0);
  });

  it('refuses a stale If-Match and keeps no file from that upload', async () => {
    const before = stored().length;
    const r = await upload(a.owner, await jpeg(), { 'If-Match': '"999"' });
    expect(r.status).toBe(412);
    expect(stored()).toHaveLength(before);
  });
});

describe('cross-store', () => {
  it("cannot name, preview or serve another store's logo", async () => {
    const theirs = must(await upload(b.owner, await jpeg()), 201).body;
    const tail = String(theirs.logoRef).slice('media/'.length);

    const named = await api(env, a.owner, 'PATCH', '/settings/theme', {
      logoRef: theirs.logoRef,
    });
    expect(named.status).toBe(422);
    expect(named.body.code).toBe('UNKNOWN_ASSET');
    expect(await storeLogoUrl(HOST_A)).toBeNull();

    expect(
      (await getBytes(env, env.config.adminHost, `${LOGO}/${tail}`, a.owner.cookie)).status,
    ).toBe(404);
    expect(
      (await getBytes(env, env.config.adminHost, `${LOGO}/${tail}`, b.owner.cookie)).status,
    ).toBe(200);
    expect((await getBytes(env, HOST_A, `/api/v1/store/logo/${tail}`)).status).toBe(404);
    expect((await getBytes(env, HOST_B, `/api/v1/store/logo/${tail}`)).status).toBe(200);
  });

  it('rejects path-like keys and file names', async () => {
    for (const path of [
      '..%2F..%2Fetc/w320.webp',
      `${'0'.repeat(32)}/..%2F..%2Fpasswd`,
      `${'0'.repeat(32)}/w320.svg`,
    ]) {
      const r = await getBytes(env, HOST_A, `/api/v1/store/logo/${path}`);
      expect([404, 422], path).toContain(r.status);
    }
  });
});

describe('currency for staff without settings access', () => {
  it("is on /admin/me for every role, the signed-in business's own", async () => {
    await env.sql(`update app.tenant_settings set currency = 'INR' where tenant_id = $1`, [
      b.owner.businessId,
    ]);
    for (const actor of [a.manager, a.staff]) {
      expect((await api(env, actor, 'GET', '/me')).body.business).toMatchObject({
        currency: 'NPR',
      });
    }
    expect((await api(env, b.staff, 'GET', '/me')).body.business).toMatchObject({
      currency: 'INR',
    });
  });
});
