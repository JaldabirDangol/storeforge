/**
 * Product images (roadmap task 17): upload, gallery order, alt text, delete, files on disk, the
 * images inside the product, optimistic locking and audit rows.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MAX_PRODUCT_IMAGES } from '@storeforge/contracts';
import { AuthTestEnv } from '../support/auth.js';
import { api, createTeam, must, simpleProduct, type Team } from '../support/catalog.js';
import { filesUnder, getBytes, jpegWithExif, png, uploadImage, webp } from '../support/images.js';

const env = new AuthTestEnv();
let team: Team;

beforeAll(async () => {
  await env.start('single');
  team = await createTeam(env, 'gallery');
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const newProduct = async () =>
  must(await api(env, team.owner, 'POST', '/products', simpleProduct()), 201).body;

const jpg = async (name = 'photo.jpg') => ({
  data: await jpegWithExif(900, 600),
  filename: name,
  contentType: 'image/jpeg',
});

describe('upload', () => {
  it('stores a re-encoded image, answers 201 with sizes, and bumps the product ETag', async () => {
    const p = await newProduct();
    const r = must(
      await uploadImage(env, team.owner, p.id, await jpg(), { altText: '  Red scarf  ' }),
      201,
    );
    expect(r.body).toMatchObject({
      altText: 'Red scarf',
      position: 0,
      width: 900,
      height: 600,
    });
    expect(r.body.assetKey).toMatch(/^[0-9a-f]{32}$/);
    expect(r.body.files.map((f: { url: string }) => f.url.split('/').pop())).toEqual([
      'w320.webp',
      'w320.avif',
      'w640.webp',
      'w640.avif',
      'w900.webp',
      'w900.avif',
    ]);
    expect(r.headers.etag).toBe('"2"');
    const full = must(await api(env, team.owner, 'GET', `/products/${p.id}`), 200);
    expect(full.headers.etag).toBe('"2"');
    expect(full.body.images).toEqual([r.body]);
  });

  it('keeps its files under the tenant and a random key, never under the upload name', async () => {
    const p = await newProduct();
    const r = must(
      await uploadImage(env, team.owner, p.id, await jpg('../../etc/passwd.jpg')),
      201,
    );
    const files = filesUnder(env.config.storage.mediaDir).filter((f) =>
      f.includes(r.body.assetKey),
    );
    expect(files).toHaveLength(6);
    for (const f of files) {
      expect(f).toMatch(
        new RegExp(
          `^${team.owner.businessId}/product-images/${r.body.assetKey}/w\\d+\\.(webp|avif)$`,
        ),
      );
      expect(f).not.toMatch(/passwd|photo/);
    }
  });

  it('appends in order and accepts PNG and WebP too', async () => {
    const p = await newProduct();
    const a = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const b = must(
      await uploadImage(env, team.owner, p.id, {
        data: await png(),
        filename: 'x.png',
        contentType: 'image/png',
      }),
      201,
    ).body;
    const c = must(
      await uploadImage(env, team.owner, p.id, {
        data: await webp(),
        filename: 'x.webp',
        contentType: 'image/webp',
      }),
      201,
    ).body;
    expect([a.position, b.position, c.position]).toEqual([0, 1, 2]);
    const list = must(await api(env, team.owner, 'GET', `/products/${p.id}/images`), 200).body;
    expect(list.data.map((i: { id: string }) => i.id)).toEqual([a.id, b.id, c.id]);
  });

  it('serves the generated files to the dashboard with image headers', async () => {
    const p = await newProduct();
    const r = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const url = r.files[0].url as string;
    const got = await getBytes(env, env.config.adminHost, url, team.owner.cookie);
    expect(got.status).toBe(200);
    expect(got.headers['content-type']).toBe('image/webp');
    expect(got.headers['x-content-type-options']).toBe('nosniff');
    expect(got.body.length).toBe(r.files[0].bytes);
    expect(got.body.subarray(0, 4).toString()).toBe('RIFF');
  });

  it('needs the file field', async () => {
    const p = await newProduct();
    const r = await uploadImage(env, team.owner, p.id, null, { altText: 'x' });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('FILE_REQUIRED');
  });

  it('rejects unknown and too long text fields', async () => {
    const p = await newProduct();
    expect(
      (await uploadImage(env, team.owner, p.id, await jpg(), { productId: crypto.randomUUID() }))
        .status,
    ).toBe(422);
    expect(
      (await uploadImage(env, team.owner, p.id, await jpg(), { altText: 'x'.repeat(301) })).status,
    ).toBe(422);
  });

  it('refuses a stale If-Match with 412 and stores nothing', async () => {
    const p = await newProduct();
    const before = filesUnder(env.config.storage.mediaDir).length;
    const r = await uploadImage(env, team.owner, p.id, await jpg(), {}, { 'If-Match': '"99"' });
    expect(r.status).toBe(412);
    expect(filesUnder(env.config.storage.mediaDir)).toHaveLength(before);
  });

  it(`allows ${MAX_PRODUCT_IMAGES} images and then answers 409, leaving no files`, async () => {
    const p = await newProduct();
    const small = { data: await png(40, 40), filename: 's.png', contentType: 'image/png' };
    for (let i = 0; i < MAX_PRODUCT_IMAGES; i += 1) {
      must(await uploadImage(env, team.owner, p.id, small), 201);
    }
    const before = filesUnder(env.config.storage.mediaDir).length;
    const r = await uploadImage(env, team.owner, p.id, small);
    expect(r.status).toBe(409);
    expect(r.body.code).toBe('IMAGE_LIMIT_REACHED');
    expect(filesUnder(env.config.storage.mediaDir)).toHaveLength(before);
  }, 60_000);
});

describe('alt text, order and delete', () => {
  it('changes and clears the alt text', async () => {
    const p = await newProduct();
    const img = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const r = must(
      await api(env, team.owner, 'PATCH', `/products/${p.id}/images/${img.id}`, {
        altText: 'A red scarf',
      }),
      200,
    );
    expect(r.body.altText).toBe('A red scarf');
    expect(r.headers.etag).toBe('"3"');
    const cleared = must(
      await api(env, team.owner, 'PATCH', `/products/${p.id}/images/${img.id}`, { altText: ' ' }),
      200,
    );
    expect(cleared.body.altText).toBeNull();
    expect(
      (
        await api(env, team.owner, 'PATCH', `/products/${p.id}/images/${img.id}`, {
          altText: 'x'.repeat(301),
        })
      ).status,
    ).toBe(422);
    expect(
      (await api(env, team.owner, 'PATCH', `/products/${p.id}/images/${img.id}`, { position: 3 }))
        .status,
    ).toBe(422);
  });

  it('reorders the gallery and refuses a list that is not exactly the images', async () => {
    const p = await newProduct();
    const [a, b, c] = [
      must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body,
      must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body,
      must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body,
    ];
    const ok = must(
      await api(env, team.owner, 'PUT', `/products/${p.id}/images/order`, {
        imageIds: [c.id, a.id, b.id],
      }),
      200,
    );
    expect(ok.body.data.map((i: { id: string; position: number }) => [i.id, i.position])).toEqual([
      [c.id, 0],
      [a.id, 1],
      [b.id, 2],
    ]);
    const full = must(await api(env, team.owner, 'GET', `/products/${p.id}`), 200).body;
    expect(full.images.map((i: { id: string }) => i.id)).toEqual([c.id, a.id, b.id]);
    for (const imageIds of [
      [a.id, b.id],
      [a.id, b.id, c.id, crypto.randomUUID()],
      [a.id, a.id, b.id],
      [a.id, b.id, crypto.randomUUID()],
      [],
    ]) {
      const r = await api(env, team.owner, 'PUT', `/products/${p.id}/images/order`, { imageIds });
      expect(r.status, JSON.stringify(imageIds)).toBe(422);
    }
  });

  it('deletes the row and every file, and closes the gap in the order', async () => {
    const p = await newProduct();
    const a = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const b = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const c = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    expect(filesUnder(env.config.storage.mediaDir).some((f) => f.includes(b.assetKey))).toBe(true);
    const del = must(await api(env, team.owner, 'DELETE', `/products/${p.id}/images/${b.id}`), 204);
    expect(del.headers.etag).toMatch(/^"\d+"$/);
    expect(filesUnder(env.config.storage.mediaDir).some((f) => f.includes(b.assetKey))).toBe(false);
    const list = must(await api(env, team.owner, 'GET', `/products/${p.id}/images`), 200).body;
    expect(list.data.map((i: { id: string; position: number }) => [i.id, i.position])).toEqual([
      [a.id, 0],
      [c.id, 1],
    ]);
    expect(
      (await getBytes(env, env.config.adminHost, b.files[0].url, team.owner.cookie)).status,
    ).toBe(404);
    expect((await api(env, team.owner, 'DELETE', `/products/${p.id}/images/${b.id}`)).status).toBe(
      404,
    );
  });

  it('writes an audit row for each change', async () => {
    const p = await newProduct();
    const a = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    const b = must(await uploadImage(env, team.owner, p.id, await jpg()), 201).body;
    must(
      await api(env, team.owner, 'PATCH', `/products/${p.id}/images/${a.id}`, { altText: 'a' }),
      200,
    );
    must(
      await api(env, team.owner, 'PUT', `/products/${p.id}/images/order`, {
        imageIds: [b.id, a.id],
      }),
      200,
    );
    must(await api(env, team.owner, 'DELETE', `/products/${p.id}/images/${a.id}`), 204);
    const rows = await env.sql<{
      action: string;
      actor_user_id: string;
      data: { imageId?: string };
    }>(
      `select action, actor_user_id, data from app.audit_log
        where entity_type = 'product' and entity_id = $1 and action like 'image.%' order by id`,
      [p.id],
    );
    expect(rows.map((r) => r.action)).toEqual([
      'image.add',
      'image.add',
      'image.update',
      'image.reorder',
      'image.delete',
    ]);
    expect(new Set(rows.map((r) => r.actor_user_id))).toEqual(new Set([team.owner.userId]));
    expect(rows[0]!.data.imageId).toBe(a.id);
  });

  it('removes the product images with the product row (cascade) but not before', async () => {
    const p = await newProduct();
    must(await uploadImage(env, team.owner, p.id, await jpg()), 201);
    must(await api(env, team.owner, 'DELETE', `/products/${p.id}`), 204);
    // Archiving is a soft delete: the gallery stays.
    const full = must(await api(env, team.owner, 'GET', `/products/${p.id}`), 200).body;
    expect(full.images).toHaveLength(1);
  });
});
