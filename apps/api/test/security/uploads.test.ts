/**
 * File upload abuse (docs/security/security-tests.md section 8, SEC-UPLOAD-01 to 06), plus the
 * image rows of SEC-AUTHZ, SEC-IDOR-04 and cross-tenant access, against two stores in one
 * install. The disk driver stands in for private storage: there are no signed URLs, so the
 * "private object" cases become the dashboard and store routes and what they refuse.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_IMAGE_UPLOAD_BYTES, ROLE_PERMISSIONS } from '@storeforge/contracts';
import { AuthTestEnv, type Actor } from '../support/auth.js';
import { ADMIN, api, createTeam, must, simpleProduct, type Team } from '../support/catalog.js';
import {
  SECRET_MARKER,
  SVG,
  filesUnder,
  getBytes,
  jpegWithExif,
  png,
  uploadImage,
} from '../support/images.js';

const env = new AuthTestEnv();
const HOST_A = 'shop-a.test.example';
const HOST_B = 'shop-b.test.example';
let a: Team;
let b: Team;
let productA: { id: string };
let productB: { id: string };
let imageB: {
  id: string;
  assetKey: string;
  files: { url: string }[];
};

const stored = () => filesUnder(env.config.storage.mediaDir);
const file = async (name = 'photo.jpg') => ({
  data: await jpegWithExif(700, 500),
  filename: name,
  contentType: 'image/jpeg',
});

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'upa');
  b = await createTeam(env, 'upb');
  for (const [team, host] of [
    [a, HOST_A],
    [b, HOST_B],
  ] as const) {
    await env.sql(
      `insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())`,
      [team.owner.businessId, host],
    );
  }
  productA = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
  productB = must(await api(env, b.owner, 'POST', '/products', simpleProduct()), 201).body;
  imageB = must(await uploadImage(env, b.owner, productB.id, await file()), 201).body;
}, 180_000);

afterAll(async () => {
  await env.stop();
});

describe('SEC-UPLOAD-01 SVG is refused', () => {
  it('as image/svg+xml, and as image/png named .png; nothing is stored', async () => {
    const before = stored().length;
    for (const [name, type] of [
      ['logo.svg', 'image/svg+xml'],
      ['logo.png', 'image/png'],
      ['logo.jpg', 'image/jpeg'],
    ]) {
      const r = await uploadImage(env, a.owner, productA.id, {
        data: SVG,
        filename: name!,
        contentType: type!,
      });
      expect(r.status, `${name} as ${type}`).toBe(422);
      expect(r.body.code).toBe('UNSUPPORTED_IMAGE_TYPE');
    }
    expect(stored()).toHaveLength(before);
  });
});

describe('SEC-UPLOAD-02 the type comes from the bytes, not the name or content type', () => {
  it('refuses a renamed executable, an HTML file and a PDF named .jpg with image/jpeg', async () => {
    const before = stored().length;
    const things: [string, Buffer][] = [
      ['elf', Buffer.from('\x7fELF\x02\x01\x01\x00 not really', 'latin1')],
      ['exe', Buffer.from('MZ\x90\x00\x03\x00\x00\x00 not really', 'latin1')],
      ['html', Buffer.from('<!doctype html><html><script>alert(1)</script></html>')],
      ['pdf', Buffer.from('%PDF-1.7\n1 0 obj <<>> endobj\n')],
      ['zip', Buffer.from('PK\x03\x04\x14\x00\x00\x00', 'latin1')],
      ['gif', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')],
      ['empty', Buffer.alloc(0)],
    ];
    for (const [label, data] of things) {
      const r = await uploadImage(env, a.owner, productA.id, {
        data,
        filename: `${label}.jpg`,
        contentType: 'image/jpeg',
      });
      expect(r.status, label).toBe(422);
      expect(['UNSUPPORTED_IMAGE_TYPE', 'FILE_REQUIRED']).toContain(r.body.code);
    }
    expect(stored()).toHaveLength(before);
  });

  it('accepts a real JPEG whatever it is called or declared as', async () => {
    const r = await uploadImage(env, a.owner, productA.id, {
      data: await jpegWithExif(),
      filename: 'not-an-image.txt',
      contentType: 'text/plain',
    });
    expect(r.status).toBe(201);
  });
});

describe('SEC-UPLOAD-03 polyglot and pixel bomb', () => {
  it('stores no trailing payload from a JPEG with a ZIP and a script appended', async () => {
    const payload = Buffer.concat([
      Buffer.from('PK\x03\x04', 'latin1'),
      Buffer.from('<script>alert("POLYGLOT-PAYLOAD")</script>'),
    ]);
    const r = must(
      await uploadImage(env, a.owner, productA.id, {
        data: Buffer.concat([await jpegWithExif(), payload]),
        filename: 'poly.jpg',
        contentType: 'image/jpeg',
      }),
      201,
    );
    for (const f of r.body.files as { url: string }[]) {
      const got = await getBytes(env, env.config.adminHost, f.url, a.owner.cookie);
      expect(got.status).toBe(200);
      expect(got.body.includes(Buffer.from('POLYGLOT-PAYLOAD'))).toBe(false);
      expect(got.body.includes(Buffer.from('PK\x03\x04', 'latin1'))).toBe(false);
    }
  });

  it('refuses an image over the pixel limit with 422 and stores nothing', async () => {
    const sharp = (await import('sharp')).default;
    const bomb = await sharp({
      create: { width: 7000, height: 7000, channels: 3, background: '#000' },
      limitInputPixels: false,
    })
      .png({ compressionLevel: 9 })
      .toBuffer();
    const before = stored().length;
    const r = await uploadImage(env, a.owner, productA.id, {
      data: bomb,
      filename: 'bomb.png',
      contentType: 'image/png',
    });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('IMAGE_TOO_LARGE');
    expect(stored()).toHaveLength(before);
  }, 60_000);
});

describe('SEC-UPLOAD-04 size limit', () => {
  const junk = (bytes: number) => ({
    data: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 0x41)]),
    filename: 'big.jpg',
    contentType: 'image/jpeg',
  });

  it('accepts exactly 10 MB into the image check (junk bytes then fail as an image)', async () => {
    // 10 MB exactly is within the limit: it reaches the image check and fails there, as junk.
    const r = await uploadImage(env, a.owner, productA.id, junk(MAX_IMAGE_UPLOAD_BYTES));
    expect(r.status).toBe(422);
  }, 60_000);

  it('answers 413 for 10 MB plus one byte (parser limit) and for 50 MB (Content-Length)', async () => {
    const before = stored().length;
    for (const size of [MAX_IMAGE_UPLOAD_BYTES + 1, 50 * 1024 * 1024]) {
      const r = await uploadImage(env, a.owner, productA.id, junk(size));
      expect(r.status, `${size} bytes`).toBe(413);
      expect(r.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(r.body).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
    }
    expect(stored()).toHaveLength(before);
  }, 120_000);
});

describe('SEC-UPLOAD-05 EXIF stripped, names never used, correct headers', () => {
  it('re-encodes a JPEG with GPS EXIF and a ../../etc/passwd.jpg name', async () => {
    const r = must(
      await uploadImage(env, a.owner, productA.id, await file('../../etc/passwd.jpg'), {
        altText: 'Scarf',
      }),
      201,
    );
    expect(JSON.stringify(r.body)).not.toMatch(/passwd/);
    expect(r.body.files.every((f: { url: string }) => !/passwd/.test(f.url))).toBe(true);
    expect(stored().some((f) => /passwd|\.\./.test(f))).toBe(false);
    for (const f of r.body.files as { url: string }[]) {
      const got = await getBytes(env, env.config.adminHost, f.url, a.owner.cookie);
      expect(got.status).toBe(200);
      expect(got.headers['x-content-type-options']).toBe('nosniff');
      expect(got.headers['content-type']).toMatch(/^image\/(webp|avif)$/);
      expect(got.body.includes(Buffer.from(SECRET_MARKER))).toBe(false);
      expect(got.body.includes(Buffer.from('Exif'))).toBe(false);
    }
  });

  it('rejects a path-like key or file name on the media routes', async () => {
    const key = imageB.assetKey;
    for (const path of [
      `/api/v1/admin/media/..%2F..%2Fetc%2Fpasswd/w320.webp`,
      `/api/v1/admin/media/${key}/..%2F..%2Fetc%2Fpasswd`,
      `/api/v1/admin/media/${key}/w320.webp%00.png`,
      `/api/v1/admin/media/${key}/w320.svg`,
      `/api/v1/admin/media/${key}/w320.webp.exe`,
    ]) {
      const got = await getBytes(env, env.config.adminHost, path, b.owner.cookie);
      expect([404, 422], path).toContain(got.status);
    }
  });
});

describe('SEC-UPLOAD-06 who can fetch what', () => {
  let draft: { assetKey: string; files: { url: string }[] };

  beforeAll(async () => {
    const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    draft = must(await uploadImage(env, a.owner, p.id, await file()), 201).body;
    draft = { ...draft, files: draft.files };
    (draft as unknown as { productId: string }).productId = p.id;
  });

  const storeUrl = (d: { assetKey: string; files: { url: string }[] }, i = 0) =>
    d.files[i]!.url.replace('/admin/media/', '/store/media/');

  it('the dashboard route needs a staff session with products:read', async () => {
    const path = draft.files[0]!.url;
    expect((await getBytes(env, env.config.adminHost, path)).status).toBe(401);
    expect((await getBytes(env, env.config.adminHost, path, a.staff.cookie)).status).toBe(403);
    expect((await getBytes(env, env.config.adminHost, path, a.manager.cookie)).status).toBe(200);
  });

  it('unpublished product media is not on the public path; published media is', async () => {
    const productId = (draft as unknown as { productId: string }).productId;
    const url = storeUrl(draft);
    expect((await getBytes(env, HOST_A, url)).status).toBe(404);
    must(await api(env, a.owner, 'POST', `/products/${productId}/publish`), 200);
    const pub = await getBytes(env, HOST_A, url);
    expect(pub.status).toBe(200);
    expect(pub.headers['x-content-type-options']).toBe('nosniff');
    expect(pub.headers['cache-control']).toMatch(/^public/);
    expect(pub.headers['content-type']).toMatch(/^image\//);
    // Taking the product back to draft closes the public path again.
    must(await api(env, a.owner, 'POST', `/products/${productId}/unpublish`), 200);
    expect((await getBytes(env, HOST_A, url)).status).toBe(404);
  });

  it('the public path never serves a key through another store, the dashboard host or an unknown host', async () => {
    const productId = (draft as unknown as { productId: string }).productId;
    must(await api(env, a.owner, 'POST', `/products/${productId}/publish`), 200);
    const url = storeUrl(draft);
    expect((await getBytes(env, HOST_A, url)).status).toBe(200);
    expect((await getBytes(env, HOST_B, url)).status).toBe(404);
    expect((await getBytes(env, env.config.adminHost, url)).status).toBe(404);
    expect((await getBytes(env, 'unknown.test.example', url)).status).toBe(404);
  });

  it('sizes that were not generated, and made-up keys, are 404', async () => {
    const productId = (draft as unknown as { productId: string }).productId;
    must(await api(env, a.owner, 'POST', `/products/${productId}/publish`), 200);
    const base = `/api/v1/store/media/${draft.assetKey}`;
    expect((await getBytes(env, HOST_A, `${base}/w9999.webp`)).status).toBe(404);
    expect((await getBytes(env, HOST_A, `${base}/w640.avif`)).status).toBe(200);
    expect(
      (await getBytes(env, HOST_A, `/api/v1/store/media/${'0'.repeat(32)}/w320.webp`)).status,
    ).toBe(404);
  });
});

describe('cross-tenant access to images (SEC-TEN, SEC-IDOR)', () => {
  it("A cannot read, upload to, change, reorder or delete B's product images: 404", async () => {
    const before = stored().length;
    const base = `/products/${productB.id}/images`;
    expect((await api(env, a.owner, 'GET', base)).status).toBe(404);
    expect((await uploadImage(env, a.owner, productB.id, await file())).status).toBe(404);
    expect(
      (await api(env, a.owner, 'PATCH', `${base}/${imageB.id}`, { altText: 'pwned' })).status,
    ).toBe(404);
    expect(
      (await api(env, a.owner, 'PUT', `${base}/order`, { imageIds: [imageB.id] })).status,
    ).toBe(404);
    expect((await api(env, a.owner, 'DELETE', `${base}/${imageB.id}`)).status).toBe(404);
    expect(stored()).toHaveLength(before);
    const still = must(await api(env, b.owner, 'GET', base), 200).body;
    expect(still.data).toHaveLength(1);
    expect(still.data[0].altText).toBeNull();
  });

  it("A cannot fetch B's files through the dashboard, whatever the host", async () => {
    const path = imageB.files[0]!.url;
    expect((await getBytes(env, env.config.adminHost, path, a.owner.cookie)).status).toBe(404);
    expect((await getBytes(env, env.config.adminHost, path, b.owner.cookie)).status).toBe(200);
  });

  it("SEC-IDOR-04: an image of A's product addressed through another product of A is 404", async () => {
    const other = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    const mine = must(await uploadImage(env, a.owner, other.id, await file()), 201).body;
    const third = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
    const base = `/products/${third.id}/images/${mine.id}`;
    expect((await api(env, a.owner, 'PATCH', base, { altText: 'x' })).status).toBe(404);
    expect((await api(env, a.owner, 'DELETE', base)).status).toBe(404);
    expect(
      (
        await api(env, a.owner, 'PUT', `/products/${third.id}/images/order`, {
          imageIds: [mine.id],
        })
      ).status,
    ).toBe(422);
    const list = must(await api(env, a.owner, 'GET', `/products/${other.id}/images`), 200).body;
    expect(list.data).toHaveLength(1);
  });

  it('the rows and files of B sit under B only', async () => {
    const rows = await env.sql<{ tenant_id: string }>(
      'select tenant_id from app.product_image where tenant_id = $1',
      [b.owner.businessId],
    );
    expect(rows).toHaveLength(1);
    // Files live under each tenant's own directory.
    expect(stored().filter((f) => f.startsWith(`${b.owner.businessId}/`)).length).toBeGreaterThan(
      0,
    );
    expect(
      stored().some((f) => f.includes(imageB.assetKey) && !f.startsWith(`${b.owner.businessId}/`)),
    ).toBe(false);
  });
});

describe('SEC-AUTHZ image routes need a session and the right permission', () => {
  const roles = (): [string, Actor][] => [
    ['owner', a.owner],
    ['admin', a.admin],
    ['manager', a.manager],
    ['staff', a.staff],
  ];
  const has = (role: string, perm: string) =>
    (ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]!.includes(perm);

  it('is a 401 without a session, for every image route', async () => {
    const id = crypto.randomUUID();
    const base = `${ADMIN}/products/${id}/images`;
    for (const [method, path] of [
      ['GET', base],
      ['POST', base],
      ['PUT', `${base}/order`],
      ['PATCH', `${base}/${id}`],
      ['DELETE', `${base}/${id}`],
    ] as const) {
      const r = await env.call(method, path, {
        body: method === 'GET' || method === 'DELETE' || method === 'POST' ? undefined : {},
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
    expect((await uploadImage(env, null, id, await file())).status).toBe(401);
  });

  it.each(['owner', 'admin', 'manager', 'staff'])(
    '%s: as the permission map says',
    async (role) => {
      const actor = roles().find(([r]) => r === role)![1];
      const p = must(await api(env, a.owner, 'POST', '/products', simpleProduct()), 201).body;
      const img = must(await uploadImage(env, a.owner, p.id, await file()), 201).body;
      const read = has(role, 'products:read');
      const write = has(role, 'products:write');
      const attempts: [number, () => Promise<{ status: number }>][] = [
        [read ? 200 : 403, () => api(env, actor, 'GET', `/products/${p.id}/images`)],
        [
          write ? 200 : 403,
          () => api(env, actor, 'PATCH', `/products/${p.id}/images/${img.id}`, { altText: role }),
        ],
        [
          write ? 200 : 403,
          () => api(env, actor, 'PUT', `/products/${p.id}/images/order`, { imageIds: [img.id] }),
        ],
        [write ? 201 : 403, async () => uploadImage(env, actor, p.id, await file())],
      ];
      for (const [expected, run] of attempts) expect((await run()).status).toBe(expected);
      if (!write) {
        // A refused upload or change stored nothing and changed nothing.
        const list = must(await api(env, a.owner, 'GET', `/products/${p.id}/images`), 200).body;
        expect(list.data).toHaveLength(1);
        expect(list.data[0].altText).toBeNull();
      }
      expect((await api(env, actor, 'DELETE', `/products/${p.id}/images/${img.id}`)).status).toBe(
        write ? 204 : 403,
      );
    },
  );

  it('a staff upload is refused before any file is read or stored', async () => {
    const before = stored().length;
    const r = await uploadImage(env, a.staff, productA.id, {
      data: await png(),
      filename: 'a.png',
      contentType: 'image/png',
    });
    expect(r.status).toBe(403);
    expect(stored()).toHaveLength(before);
  });
});
