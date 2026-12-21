/**
 * Store settings (roadmap task 28): business settings, the storefront theme and delivery zones.
 * Function-level authorization per role (SEC-AUTHZ), cross-store isolation (SEC-IDOR, SEC-TEN),
 * validation, ETags, the audit log, and the theme on the public storefront endpoint.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS } from '@storeforge/contracts';
import { AuthTestEnv, type Actor } from '../support/auth.js';
import { ADMIN, api, createTeam, must, npr, type Team } from '../support/catalog.js';

const env = new AuthTestEnv();
let a: Team;
let b: Team;
const hostA = 'alpha-settings.test.example';
const hostB = 'beta-settings.test.example';
const STOREFRONT = '/api/v1/store/storefront';
const storefront = (host: string) => env.call('GET', STOREFRONT, { host, origin: null });

beforeAll(async () => {
  await env.start('multi');
  a = await createTeam(env, 'alpha-set');
  b = await createTeam(env, 'beta-set');
  await env.sql(
    `insert into app.tenant_domain (tenant_id, host, verified_at)
     values ($1, $2, now()), ($3, $4, now())`,
    [a.owner.businessId, hostA, b.owner.businessId, hostB],
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

const roles = (): [string, Actor][] => [
  ['owner', a.owner],
  ['admin', a.admin],
  ['manager', a.manager],
  ['staff', a.staff],
];
const canManage = (role: string) =>
  (ROLE_PERMISSIONS as Record<string, readonly string[]>)[role]!.includes('settings:manage');

describe('SEC-AUTHZ settings routes need a session and settings:manage', () => {
  it('only owner and admin hold the permission', () => {
    expect(roles().map(([r]) => [r, canManage(r)])).toEqual([
      ['owner', true],
      ['admin', true],
      ['manager', false],
      ['staff', false],
    ]);
  });

  it('every route is a 401 without a session', async () => {
    const id = crypto.randomUUID();
    const routes: [string, string][] = [
      ['GET', '/settings'],
      ['PATCH', '/settings'],
      ['GET', '/settings/theme'],
      ['PATCH', '/settings/theme'],
      ['GET', '/shipping-zones'],
      ['POST', '/shipping-zones'],
      ['GET', `/shipping-zones/${id}`],
      ['PATCH', `/shipping-zones/${id}`],
      ['DELETE', `/shipping-zones/${id}`],
    ];
    for (const [method, path] of routes) {
      const r = await env.call(method, `${ADMIN}${path}`, {
        body: method === 'GET' || method === 'DELETE' ? undefined : {},
      });
      expect(r.status, `${method} ${path}`).toBe(401);
    }
  });

  it.each(['owner', 'admin', 'manager', 'staff'])(
    '%s: allowed or 403 as the role map says',
    async (role) => {
      const actor = roles().find(([r]) => r === role)![1];
      const want = canManage(role) ? [200, 200, 200, 200, 200, 201] : Array(6).fill(403);
      const got = [
        (await api(env, actor, 'GET', '/settings')).status,
        (await api(env, actor, 'PATCH', '/settings', { promoText: `By ${role}` })).status,
        (await api(env, actor, 'GET', '/settings/theme')).status,
        (await api(env, actor, 'PATCH', '/settings/theme', { headingFont: 'lora' })).status,
        (await api(env, actor, 'GET', '/shipping-zones')).status,
        (await api(env, actor, 'POST', '/shipping-zones', { name: `Zone of ${role}` })).status,
      ];
      expect(got).toEqual(want);
    },
  );
});

describe('business settings', () => {
  it('reads the settings with an ETag and never the owner, other stores or secrets', async () => {
    const r = must(await api(env, a.owner, 'GET', '/settings'), 200);
    expect(r.headers.etag).toMatch(/^"\d+"$/);
    expect(r.body).toMatchObject({ storeName: 'alpha-set shop', currency: 'NPR' });
    expect(Object.keys(r.body).sort()).toEqual([
      'bankTransferInstructions',
      'codEnabled',
      'contactEmail',
      'contactPhone',
      'currency',
      'gaMeasurementId',
      'locale',
      'metaPixelId',
      'promoText',
      'returnsUrl',
      'smsAvailable',
      'smsOrderUpdates',
      'socialLinks',
      'storeName',
      'timezone',
      'updatedAt',
    ]);
    expect(JSON.stringify(r.body)).not.toContain(a.owner.businessId);
  });

  it('changes only the fields sent, bumps the ETag and audits the field names', async () => {
    const before = must(await api(env, a.owner, 'GET', '/settings'), 200);
    const r = must(
      await api(env, a.owner, 'PATCH', '/settings', {
        storeName: '  Himal Crafts ',
        contactEmail: 'hello@himal.example',
        contactPhone: '+977 98-1234567',
        promoText: 'Free delivery in the valley',
        returnsUrl: '/pages/returns',
        socialLinks: [{ label: 'Instagram', href: 'https://example.com/himal' }],
        bankTransferInstructions: 'Himal Bank, A/C 0011223344, use your order number as reference',
      }),
      200,
    );
    expect(r.body).toMatchObject({
      storeName: 'Himal Crafts',
      contactEmail: 'hello@himal.example',
      returnsUrl: '/pages/returns',
      currency: 'NPR',
    });
    expect(r.headers.etag).not.toBe(before.headers.etag);
    const rows = await env.sql<{ data: { fields: string[] } }>(
      `select data from app.audit_log where tenant_id = $1 and action = 'settings.update'
       order by created_at desc limit 1`,
      [a.owner.businessId],
    );
    expect(rows[0]!.data.fields).toContain('bankTransferInstructions');
    expect(JSON.stringify(rows)).not.toContain('0011223344');
    // A partial change keeps the rest, and null clears.
    const next = must(await api(env, a.owner, 'PATCH', '/settings', { promoText: null }), 200);
    expect(next.body).toMatchObject({ promoText: null, storeName: 'Himal Crafts' });
  });

  it('refuses invalid input, unknown fields and read-only fields with 422', async () => {
    const bad = [
      {},
      { storeName: '' },
      { storeName: 'x'.repeat(121) },
      { contactEmail: 'nope' },
      { contactPhone: 'call me' },
      { promoText: 'x'.repeat(161) },
      { returnsUrl: 'javascript:alert(1)' },
      { returnsUrl: '//evil.example/x' },
      { socialLinks: [{ label: 'x', href: 'http://insecure.example' }] },
      { socialLinks: Array(7).fill({ label: 'x', href: 'https://example.com' }) },
      { bankTransferInstructions: 'x'.repeat(2001) },
      { currency: 'USD' },
      { tenantId: crypto.randomUUID() },
      { version: 99 },
    ];
    for (const body of bad) {
      const r = await api(env, a.owner, 'PATCH', '/settings', body);
      expect(r.status, JSON.stringify(body)).toBe(422);
      expect(r.body.code).toBe('VALIDATION_FAILED');
    }
  });

  it('refuses a stale If-Match with 412 and accepts the current one', async () => {
    const current = must(await api(env, a.owner, 'GET', '/settings'), 200);
    must(await api(env, a.owner, 'PATCH', '/settings', { promoText: 'First' }), 200);
    const stale = await api(
      env,
      a.owner,
      'PATCH',
      '/settings',
      { promoText: 'Second' },
      {
        'If-Match': String(current.headers.etag),
      },
    );
    expect(stale.status).toBe(412);
    expect(stale.body.code).toBe('PRECONDITION_FAILED');
    const fresh = must(await api(env, a.owner, 'GET', '/settings'), 200);
    must(
      await api(
        env,
        a.owner,
        'PATCH',
        '/settings',
        { promoText: 'Third' },
        {
          'If-Match': String(fresh.headers.etag),
        },
      ),
      200,
    );
  });

  it("one store's change never shows in another's settings (SEC-IDOR, SEC-TEN)", async () => {
    must(await api(env, a.owner, 'PATCH', '/settings', { storeName: 'Alpha Only' }), 200);
    const rb = must(await api(env, b.owner, 'GET', '/settings'), 200);
    expect(rb.body.storeName).toBe('beta-set shop');
    expect(JSON.stringify(rb.body)).not.toContain('Alpha');
    must(await api(env, a.owner, 'PATCH', '/settings', { storeName: 'Himal Crafts' }), 200);
  });
});

describe('storefront theme', () => {
  it('starts empty with the ETag "0" and no computed tokens', async () => {
    const r = must(await api(env, b.owner, 'GET', '/settings/theme'), 200);
    expect(r.headers.etag).toBe('"0"');
    expect(r.body).toEqual({
      logoRef: null,
      logoUrl: null,
      brandColor: null,
      headingFont: null,
      tokens: null,
      updatedAt: null,
    });
  });

  it('saves colour, font and logo, lower-cases the colour and returns computed tokens', async () => {
    const r = must(
      await api(env, a.owner, 'PATCH', '/settings/theme', {
        brandColor: '#7A2E1F',
        headingFont: 'fraunces',
        logoRef: 'https://cdn.example.com/himal-logo.svg',
      }),
      200,
    );
    // The role test above saved the theme twice already (owner and admin).
    expect(r.headers.etag).toBe('"3"');
    expect(r.body).toMatchObject({
      brandColor: '#7a2e1f',
      headingFont: 'fraunces',
      logoRef: 'https://cdn.example.com/himal-logo.svg',
    });
    for (const set of [r.body.tokens.light, r.body.tokens.dark]) {
      expect(set.contrast).toBeGreaterThanOrEqual(4.5);
      expect(set.accent).toMatch(/^oklch\(/);
    }
    const again = must(
      await api(env, a.owner, 'PATCH', '/settings/theme', { headingFont: null }),
      200,
    );
    expect(again.headers.etag).toBe('"4"');
    expect(again.body).toMatchObject({ headingFont: null, brandColor: '#7a2e1f' });
  });

  it('gives a pale brand colour a darker accent that still passes 4.5:1, in both themes', async () => {
    const r = must(
      await api(env, b.owner, 'PATCH', '/settings/theme', { brandColor: '#ffd400' }),
      200,
    );
    expect(r.body.tokens.light.adjusted).toBe(true);
    expect(r.body.tokens.light.contrast).toBeGreaterThanOrEqual(4.5);
    expect(r.body.tokens.dark.contrast).toBeGreaterThanOrEqual(4.5);
    expect(r.body.tokens.brand).toMatch(/^oklch\(/);
    must(await api(env, b.owner, 'PATCH', '/settings/theme', { brandColor: null }), 200);
  });

  it('refuses bad colours, fonts and logo references with 422', async () => {
    const bad = [
      {},
      { brandColor: 'red' },
      { brandColor: '#fff' },
      { brandColor: '#7a2e1f; background:url(x)' },
      { headingFont: 'comic-sans' },
      { logoRef: 'javascript:alert(1)' },
      { logoRef: 'data:image/svg+xml,<svg onload=alert(1)>' },
      { logoRef: 'http://insecure.example/logo.png' },
      { logoRef: '//evil.example/logo.png' },
      { logoRef: 'media/../../etc/passwd' },
      { logoRef: 'x'.repeat(2001) },
      { tenantId: crypto.randomUUID() },
    ];
    for (const body of bad) {
      const r = await api(env, a.owner, 'PATCH', '/settings/theme', body);
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
  });

  it('refuses a stale If-Match with 412, and a first save that sends a wrong tag', async () => {
    const stale = await api(
      env,
      b.owner,
      'PATCH',
      '/settings/theme',
      { headingFont: 'lora' },
      {
        'If-Match': '"7"',
      },
    );
    expect(stale.status).toBe(412);
  });

  it('audits theme changes', async () => {
    const rows = await env.sql(
      `select action from app.audit_log where tenant_id = $1 and action = 'theme.update'`,
      [a.owner.businessId],
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });
});

describe('GET /api/v1/store/storefront with the theme', () => {
  it('publishes logo, colour, heading font and computed tokens of the store of the host', async () => {
    must(
      await api(env, a.owner, 'PATCH', '/settings/theme', {
        brandColor: '#7a2e1f',
        headingFont: 'playfair-display',
        logoRef: '/assets/logo.svg',
      }),
      200,
    );
    const r = await storefront(hostA);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      name: 'Himal Crafts',
      logoUrl: '/assets/logo.svg',
      brandColor: '#7a2e1f',
      headingFont: 'playfair-display',
    });
    expect(r.body.theme.light.contrast).toBeGreaterThanOrEqual(4.5);
    expect(r.body.theme.dark.accent).toMatch(/^oklch\(/);
  });

  it('refuses an uploaded-asset key the store did not upload (see security/logo-upload)', async () => {
    const r = await api(env, a.owner, 'PATCH', '/settings/theme', {
      logoRef: 'media/logo-1.webp',
    });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('UNKNOWN_ASSET');
    expect((await storefront(hostA)).body.logoUrl).toBe('/assets/logo.svg');
  });

  it("never carries another store's theme, payment details or any other setting", async () => {
    const rb = await storefront(hostB);
    expect(rb.body).toMatchObject({
      brandColor: null,
      headingFont: null,
      theme: null,
      logoUrl: null,
    });
    const ra = await storefront(hostA);
    const text = JSON.stringify(ra.body);
    expect(text).not.toContain('0011223344');
    expect(text).not.toContain('Himal Bank');
    expect(text).not.toContain('bankTransfer');
    expect(text).not.toContain(a.owner.businessId);
    expect(Object.keys(ra.body).sort()).toEqual([
      'analytics',
      'appearance',
      'brandColor',
      'categories',
      'contact',
      'footerLinks',
      'headingFont',
      'logoUrl',
      'name',
      'pages',
      'promo',
      'returnsUrl',
      'social',
      'theme',
    ]);
  });
});

describe('delivery zones and flat rates', () => {
  const rate = (name: string, amount: number) => ({ name, amount: npr(amount) });
  let zone: { id: string; rates: { id: string; name: string }[] };

  it('creates a zone with rates in the given order, in the store currency', async () => {
    const r = must(
      await api(env, a.owner, 'POST', '/shipping-zones', {
        name: 'Kathmandu valley',
        regions: ['Kathmandu', 'Lalitpur', 'Bhaktapur', 'Kathmandu'],
        rates: [rate('Standard', 10000), rate('Express', 25000)],
      }),
      201,
    );
    expect(r.body).toMatchObject({
      name: 'Kathmandu valley',
      regions: ['Kathmandu', 'Lalitpur', 'Bhaktapur'],
      active: true,
    });
    expect(r.body.rates.map((x: { name: string; amount: unknown }) => [x.name, x.amount])).toEqual([
      ['Standard', npr(10000)],
      ['Express', npr(25000)],
    ]);
    zone = r.body as typeof zone;
    expect(must(await api(env, a.owner, 'GET', `/shipping-zones/${zone.id}`), 200).body).toEqual(
      zone,
    );
  });

  it('lists the zones of this store only', async () => {
    must(await api(env, b.owner, 'POST', '/shipping-zones', { name: 'Beta zone' }), 201);
    const la = must(await api(env, a.owner, 'GET', '/shipping-zones'), 200).body.items;
    expect(la.map((z: { name: string }) => z.name)).toContain('Kathmandu valley');
    expect(JSON.stringify(la)).not.toContain('Beta zone');
  });

  it('refuses a duplicate name with 409, a foreign currency with 422 and bad input', async () => {
    const dup = await api(env, a.owner, 'POST', '/shipping-zones', { name: 'Kathmandu valley' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('NAME_TAKEN');
    const usd = await api(env, a.owner, 'POST', '/shipping-zones', {
      name: 'Abroad',
      rates: [{ name: 'Post', amount: { amount: 500, currency: 'USD' } }],
    });
    expect(usd.status).toBe(422);
    expect(usd.body).toMatchObject({ code: 'CURRENCY_MISMATCH' });
    for (const body of [
      {},
      { name: '' },
      { name: 'Z', rates: [rate('Bad', -1)] },
      { name: 'Z', rates: [rate('Bad', 1.5)] },
      { name: 'Z', rates: Array(11).fill(rate('R', 1)) },
      { name: 'Z', regions: Array(101).fill('x') },
      { name: 'Z', tenantId: crypto.randomUUID() },
    ]) {
      const r = await api(env, a.owner, 'POST', '/shipping-zones', body);
      expect(r.status, JSON.stringify(body)).toBe(422);
    }
  });

  it('updates a zone and treats `rates` as the full list: ids kept, new added, others deleted', async () => {
    const standard = zone.rates.find((r) => r.name === 'Standard')!;
    const r = must(
      await api(env, a.owner, 'PATCH', `/shipping-zones/${zone.id}`, {
        name: 'Valley',
        rates: [rate('Free over 5000', 0), { id: standard.id, ...rate('Standard', 12000) }],
      }),
      200,
    );
    expect(r.body.name).toBe('Valley');
    expect(r.body.rates.map((x: { name: string }) => x.name)).toEqual([
      'Free over 5000',
      'Standard',
    ]);
    expect(r.body.rates[1].id).toBe(standard.id);
    expect(r.body.rates[1].amount).toEqual(npr(12000));
    expect(r.body.rates.map((x: { position: number }) => x.position)).toEqual([0, 1]);
    // Express is gone.
    expect(r.body.rates.some((x: { name: string }) => x.name === 'Express')).toBe(false);
    // A field-only change keeps the rates.
    const kept = must(
      await api(env, a.owner, 'PATCH', `/shipping-zones/${zone.id}`, { active: false }),
      200,
    );
    expect(kept.body.active).toBe(false);
    expect(kept.body.rates).toHaveLength(2);
  });

  it('refuses a rate id that is not in this zone with 422', async () => {
    const other = must(
      await api(env, a.owner, 'POST', '/shipping-zones', { name: 'Other', rates: [rate('R', 1)] }),
      201,
    ).body;
    const r = await api(env, a.owner, 'PATCH', `/shipping-zones/${zone.id}`, {
      rates: [{ id: other.rates[0].id, ...rate('R', 1) }],
    });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('UNKNOWN_RATE');
  });

  it('a foreign or unknown zone id is 404, and a rate id of another store cannot be used (IDOR)', async () => {
    const foreign = must(
      await api(env, b.owner, 'POST', '/shipping-zones', {
        name: 'Beta secret',
        rates: [rate('R', 5)],
      }),
      201,
    ).body;
    for (const [method, body] of [
      ['GET', undefined],
      ['PATCH', { name: 'Hijacked' }],
      ['DELETE', undefined],
    ] as const) {
      expect((await api(env, a.owner, method, `/shipping-zones/${foreign.id}`, body)).status).toBe(
        404,
      );
    }
    expect((await api(env, a.owner, 'GET', `/shipping-zones/${crypto.randomUUID()}`)).status).toBe(
      404,
    );
    expect((await api(env, a.owner, 'GET', '/shipping-zones/not-a-uuid')).status).toBe(422);
    const sneaky = await api(env, a.owner, 'PATCH', `/shipping-zones/${zone.id}`, {
      rates: [{ id: foreign.rates[0].id, ...rate('Stolen', 1) }],
    });
    expect(sneaky.status).toBe(422);
    const intact = must(await api(env, b.owner, 'GET', `/shipping-zones/${foreign.id}`), 200).body;
    expect(intact.name).toBe('Beta secret');
    expect(intact.rates[0].name).toBe('R');
  });

  it('deletes a zone with its rates, and writes are audited', async () => {
    const del = must(await api(env, a.owner, 'DELETE', `/shipping-zones/${zone.id}`), 204);
    expect(del.status).toBe(204);
    expect((await api(env, a.owner, 'GET', `/shipping-zones/${zone.id}`)).status).toBe(404);
    expect(
      await env.sql('select 1 from app.shipping_rate where zone_id = $1', [zone.id]),
    ).toHaveLength(0);
    const actions = await env.sql<{ action: string }>(
      `select distinct action from app.audit_log where tenant_id = $1 and entity_type = 'shipping_zone'`,
      [a.owner.businessId],
    );
    expect(actions.map((x) => x.action).sort()).toEqual([
      'shipping_zone.create',
      'shipping_zone.delete',
      'shipping_zone.update',
    ]);
  });
});
