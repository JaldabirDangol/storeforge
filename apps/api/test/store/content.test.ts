/**
 * The shop's text pages, the analytics ids and the product specifications and video: who may
 * change them, what another store sees of them, and what reaches the public storefront.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, type Actor, type CallResult } from '../support/auth.js';
import { api, createTeam, must, npr, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Team;
const hostA = 'alpha-content.test.example';
const hostB = 'beta-content.test.example';
const store = (host: string, path: string) =>
  env.call('GET', `/api/v1/store${path}`, { host, origin: null });
const body = async (r: Promise<CallResult>, status = 200) => must(await r, status).body;
const page = { title: 'Returns', body: 'Seven days.', published: true };

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'alpha-content');
  b = await createTeam(env, 'beta-content');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, hostA, b.owner.businessId, hostB],
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

describe('text pages', () => {
  it('needs a session and settings:manage', async () => {
    const anonymous = await env.call('GET', '/api/v1/admin/pages', {});
    expect(anonymous.status).toBe(401);
    for (const actor of [a.manager, a.staff] satisfies Actor[]) {
      expect((await api(env, actor, 'GET', '/pages')).status).toBe(403);
      expect((await api(env, actor, 'GET', '/pages/about')).status).toBe(403);
      expect((await api(env, actor, 'PUT', '/pages/about', page)).status).toBe(403);
    }
  });

  it('offers marked templates that cannot be published as they are', async () => {
    const listed = (await body(api(env, a.owner, 'GET', '/pages'))) as {
      items: { slug: string; body: string; template: boolean; published: boolean }[];
    };
    expect(listed.items.map((p) => p.slug)).toEqual([
      'privacy',
      'terms',
      'returns',
      'about',
      'contact',
    ]);
    for (const item of listed.items) {
      expect(item).toMatchObject({ template: true, published: false });
      expect(item.body).toContain('[REVIEW BEFORE PUBLISHING');
    }
    const refused = await api(env, a.owner, 'PUT', '/pages/terms', {
      title: 'Terms',
      body: listed.items[1]!.body,
      published: true,
    });
    expect(refused.status).toBe(422);
    expect((await store(hostA, '/pages/terms')).status).toBe(404);
  });

  it('shows only a published page, only in its own store, with footer and sitemap links', async () => {
    must(await api(env, a.owner, 'PUT', '/pages/returns', { ...page, published: false }), 200);
    expect((await store(hostA, '/pages/returns')).status).toBe(404);
    must(await api(env, a.admin, 'PUT', '/pages/returns', page), 200);

    expect(await body(store(hostA, '/pages/returns'))).toMatchObject({ body: 'Seven days.' });
    expect((await store(hostB, '/pages/returns')).status).toBe(404);
    expect((await store(hostA, '/pages/secret')).status).toBe(404);

    const shell = await body(store(hostA, '/storefront'));
    expect(shell).toMatchObject({
      pages: [{ label: 'Returns', href: '/pages/returns' }],
      returnsUrl: '/pages/returns',
    });
    expect(await body(store(hostB, '/storefront'))).toMatchObject({
      pages: [],
      returnsUrl: null,
    });
    const map = (await body(store(hostA, '/sitemap'))) as { pages: { slug: string }[] };
    expect(map.pages.map((p) => p.slug)).toEqual(['returns']);

    // The other store's page of the same name is its own, still the template.
    const other = await body(api(env, b.owner, 'GET', '/pages/returns'));
    expect(other).toMatchObject({ template: true });
  });

  it('refuses a stale save', async () => {
    const stale = await api(env, a.owner, 'PUT', '/pages/returns', page, {
      'If-Match': '"0"',
    });
    expect(stale.status).toBe(412);
  });
});

describe('analytics ids', () => {
  it('reach the storefront of their own store only', async () => {
    must(
      await api(env, a.owner, 'PATCH', '/settings', {
        gaMeasurementId: 'G-ABC123DEF4',
        metaPixelId: '1234567890',
      }),
      200,
    );
    expect(await body(store(hostA, '/storefront'))).toMatchObject({
      analytics: { gaMeasurementId: 'G-ABC123DEF4', metaPixelId: '1234567890' },
    });
    expect(await body(store(hostB, '/storefront'))).toMatchObject({
      analytics: { gaMeasurementId: null, metaPixelId: null },
    });
    const bad = await api(env, a.owner, 'PATCH', '/settings', { gaMeasurementId: 'UA-1' });
    expect(bad.status).toBe(422);
  });
});

describe('specifications and video', () => {
  it('are saved, shown to shoppers and checked', async () => {
    const created = (await body(
      api(env, a.owner, 'POST', '/products', {
        title: 'Wool shawl',
        variants: [{ price: npr(1000) }],
        specifications: [{ name: 'Material', value: 'Wool' }],
        videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      }),
      201,
    )) as { id: string; slug: string };
    must(await api(env, a.owner, 'POST', `/products/${created.id}/publish`), 200);

    expect(await body(store(hostA, `/products/${created.slug}`))).toMatchObject({
      specifications: [{ name: 'Material', value: 'Wool' }],
      video: {
        provider: 'youtube',
        embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
      },
    });
    const bad = await api(env, a.owner, 'PATCH', `/products/${created.id}`, {
      videoUrl: 'https://evil.example/v',
    });
    expect(bad.status).toBe(422);
    const cross = await api(env, b.owner, 'PATCH', `/products/${created.id}`, {
      specifications: [],
    });
    expect(cross.status).toBe(404);

    const cleared = await body(
      api(env, a.owner, 'PATCH', `/products/${created.id}`, {
        specifications: [],
        videoUrl: null,
      }),
    );
    expect(cleared).toMatchObject({ specifications: [], videoUrl: null });
  });
});
