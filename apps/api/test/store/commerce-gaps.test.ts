/**
 * The new-order mail to the store, switching cash on delivery off, recording a paid refund,
 * blocked phone numbers and emails, and the client address on order audit rows.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv, nextIp, type CallOptions, type CallResult } from '../support/auth.js';
import { api, must, npr, simpleProduct, type Owner } from '../support/catalog.js';

const env = new AuthTestEnv();
let owner: Owner;
let other: Owner;
const host = 'gaps.test.example';
let rate: string;
let variant: string;

beforeAll(async () => {
  await env.start('multi');
  owner = await env.createOwner('owner@gaps.test', 'Gaps Shop');
  other = await env.createOwner('other@gaps.test', 'Other Shop');
  await env.sql(
    'insert into app.tenant_domain (tenant_id, host, verified_at) values ($1, $2, now())',
    [owner.businessId, host],
  );
  rate = must(
    await api(env, owner, 'POST', '/shipping-zones', {
      name: 'Everywhere',
      regions: [],
      rates: [{ name: 'Standard', amount: npr(10_000) }],
    }),
    201,
  ).body.rates[0].id as string;
  const p = must(await api(env, owner, 'POST', '/products', simpleProduct()), 201).body;
  must(await api(env, owner, 'POST', `/products/${p.id}/publish`), 200);
  variant = p.variants[0].id as string;
  must(
    await api(env, owner, 'POST', `/inventory/variants/${variant}/adjustments`, {
      delta: 50,
      reason: 'received',
    }),
    201,
  );
}, 180_000);

afterAll(async () => {
  await env.stop();
});

let phone = 9_811_000_000;

/** A fresh browser that puts one item in its cart and checks out. */
async function checkout(over: Record<string, unknown> = {}): Promise<CallResult> {
  let cookie: string | undefined;
  const ip = nextIp();
  const call = async (method: string, path: string, o: CallOptions = {}) => {
    const r = await env.call(method, `/api/v1/store${path}`, {
      host,
      origin: `https://${host}`,
      ip,
      ...(cookie ? { cookie } : {}),
      ...o,
    });
    const set = r.setCookies.find((c) => c.startsWith('__Host-store_cart='));
    if (set) cookie = set.split(';')[0];
    return r;
  };
  must(await call('POST', '/cart/items', { body: { variantId: variant, quantity: 1 } }), 201);
  return call('POST', '/checkout', {
    headers: { 'idempotency-key': crypto.randomUUID() },
    body: {
      email: 'buyer@shop.test',
      name: 'Sita Sharma',
      phone: String(++phone),
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'Kathmandu',
      street: 'Ward 4',
      rateId: rate,
      paymentMethod: 'cod',
      ...over,
    },
  });
}

const settings = (body: Record<string, unknown>) => api(env, owner, 'PATCH', '/settings', body);
const storeMail = () =>
  env.sql<{ to: string }>(
    `select payload->>'to' as to from app.outbox where kind = 'order-new' and tenant_id = $1`,
    [owner.businessId],
  );

describe('new order mail to the store', () => {
  it('goes to the contact email, and nowhere without one', async () => {
    must(await checkout(), 201);
    expect(await storeMail()).toEqual([]);
    must(await settings({ contactEmail: 'orders@gaps.test' }), 200);
    must(await checkout(), 201);
    expect(await storeMail()).toEqual([{ to: 'orders@gaps.test' }]);
  });
});

describe('switching cash on delivery off', () => {
  it('needs bank transfer instead, and checkout then refuses cash', async () => {
    const refused = must(await settings({ codEnabled: false }), 422);
    expect(refused.body.code).toBe('NO_PAYMENT_METHOD');
    must(await settings({ codEnabled: false, bankTransferInstructions: 'Account 1' }), 200);
    must(await settings({ bankTransferInstructions: null }), 422);
    expect(must(await checkout(), 422).body.code).toBe('PAYMENT_UNAVAILABLE');
    must(await checkout({ paymentMethod: 'bank_transfer' }), 201);
    must(await settings({ codEnabled: true }), 200);
  });
});

describe('refunds', () => {
  it('SEC-AUDIT-01 records the payout once, and audit rows carry the client address', async () => {
    const id = must(await checkout(), 201).body.orderId as string;
    const post = (path: string, body: Record<string, unknown> = {}) =>
      api(env, owner, 'POST', `/orders/${id}${path}`, body);
    must(await post('/refund/paid'), 409);
    must(await post('/payment/confirm'), 200);
    must(await post('/cancel'), 200);
    const paid = must(await post('/refund/paid', { reference: 'R-1' }), 200).body;
    expect(paid.refund).toMatchObject({ reference: 'R-1' });
    expect(paid.refund.paidAt).toEqual(expect.any(String));
    expect(paid.events.at(-1).type).toBe('refunded');
    must(await post('/refund/paid'), 409);

    const rows = await env.sql<{ action: string; ip: string | null }>(
      'select action, ip from app.audit_log where entity_id = $1',
      [id],
    );
    expect(rows.map((r) => r.action).sort()).toEqual([
      'order.cancel',
      'order.place',
      'payment.confirm',
      'refund.paid',
    ]);
    expect(rows.filter((r) => !r.ip)).toEqual([]);
  });
});

describe('blocked contacts', () => {
  it('SEC-ABUSE-07 refuses the phone in any written form, and the email, until unblocked', async () => {
    const block = async (body: Record<string, unknown>) =>
      must(await api(env, owner, 'POST', '/blocked-contacts', body), 200).body;
    const byPhone = await block({ kind: 'phone', value: '+977 981-2345678' });
    expect(byPhone.value).toBe('9812345678');
    expect((await block({ kind: 'phone', value: '9812345678' })).id).toBe(byPhone.id);
    expect(must(await checkout({ phone: '9812345678' }), 422).body.code).toBe('ORDER_NOT_ACCEPTED');

    const byEmail = await block({ kind: 'email', value: 'Fake@Shop.test' });
    must(await checkout({ email: 'fake@shop.TEST' }), 422);

    // Another store neither sees nor removes it.
    expect(must(await api(env, other, 'GET', '/blocked-contacts'), 200).body.data).toEqual([]);
    must(await api(env, other, 'DELETE', `/blocked-contacts/${byEmail.id}`), 404);

    must(await api(env, owner, 'DELETE', `/blocked-contacts/${byPhone.id}`), 204);
    must(await checkout({ phone: '9812345678' }), 201);
  });
});
