/** Variant and option endpoints under a product. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthTestEnv } from '../support/auth.js';
import {
  api,
  createTeam,
  must,
  npr,
  optionProduct,
  simpleProduct,
  type Team,
} from '../support/catalog.js';

const env = new AuthTestEnv();
let team: Team;
const as = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  api(env, team.owner, method, path, body, headers);

beforeAll(async () => {
  await env.start('single');
  team = await createTeam(env, 'var');
}, 120_000);

afterAll(async () => {
  await env.stop();
});

/** Size S/M only: two variants. */
const sizes = (extra: Record<string, unknown> = {}) =>
  simpleProduct({
    options: [{ name: 'Size', values: ['S', 'M', 'L'] }],
    variants: [
      {
        price: npr(1000),
        sku: `V-S-${Math.random().toString(36).slice(2, 8)}`,
        optionValues: { Size: 'S' },
      },
      {
        price: npr(1100),
        sku: `V-M-${Math.random().toString(36).slice(2, 8)}`,
        optionValues: { Size: 'M' },
      },
    ],
    ...extra,
  });

describe('variants', () => {
  it('lists the variants of a product', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const r = must(await as('GET', `/products/${p.id}/variants`), 200);
    expect(
      r.body.data.map((v: { optionValues: { value: string }[] }) => v.optionValues[0]!.value),
    ).toEqual(['S', 'M']);
  });

  it('adds a variant for an unused combination, and bumps the product version', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const r = must(
      await as('POST', `/products/${p.id}/variants`, {
        price: npr(1200),
        sku: `V-L-${p.id}`,
        optionValues: { Size: 'L' },
      }),
      201,
    );
    expect(r.body).toMatchObject({
      price: npr(1200),
      position: 2,
      optionValues: [{ option: 'Size', value: 'L' }],
    });
    expect(r.headers.etag).toBe('"2"');
    expect(must(await as('GET', `/products/${p.id}`), 200).body.variants).toHaveLength(3);
  });

  it('refuses a duplicate combination, a missing or unknown option value, and a repeated SKU', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const dup = await as('POST', `/products/${p.id}/variants`, {
      price: npr(1),
      optionValues: { Size: 'S' },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('VARIANT_EXISTS');
    const missing = await as('POST', `/products/${p.id}/variants`, { price: npr(1) });
    expect(missing.status).toBe(422);
    expect(missing.body.errors).toEqual([
      { path: 'optionValues.Size', code: 'invalid_option_value' },
    ]);
    const unknown = await as('POST', `/products/${p.id}/variants`, {
      price: npr(1),
      optionValues: { Size: 'XXL' },
    });
    expect(unknown.status).toBe(422);
    const sku = (await as('GET', `/products/${p.id}/variants`)).body.data[0].sku as string;
    const taken = await as('POST', `/products/${p.id}/variants`, {
      price: npr(1),
      sku,
      optionValues: { Size: 'L' },
    });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('SKU_TAKEN');
    // The failed adds left the product as it was.
    const after = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(after.variants).toHaveLength(2);
    expect(after.version).toBe(1);
  });

  it('a simple product takes no further variants', async () => {
    const p = must(await as('POST', '/products', simpleProduct()), 201).body;
    const r = await as('POST', `/products/${p.id}/variants`, { price: npr(1) });
    expect(r.status).toBe(422);
    expect(r.body.code).toBe('NO_OPTIONS');
  });

  it('updates price, compare-at price and SKU, keeping money as integers', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const v = p.variants[0];
    const r = must(
      await as('PATCH', `/products/${p.id}/variants/${v.id}`, {
        price: npr(900),
        compareAtPrice: npr(1500),
        sku: null,
      }),
      200,
    );
    expect(r.body).toMatchObject({ price: npr(900), compareAtPrice: npr(1500), sku: null });
    expect(r.headers.etag).toBe('"2"');
    // Only the compare-at price changes.
    const cleared = must(
      await as('PATCH', `/products/${p.id}/variants/${v.id}`, { compareAtPrice: null }),
      200,
    );
    expect(cleared.body).toMatchObject({ price: npr(900), compareAtPrice: null });
  });

  it('keeps the compare-at price above the price when only one of them changes', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const v = p.variants[0];
    must(
      await as('PATCH', `/products/${p.id}/variants/${v.id}`, { compareAtPrice: npr(2000) }),
      200,
    );
    const raise = await as('PATCH', `/products/${p.id}/variants/${v.id}`, { price: npr(2500) });
    expect(raise.status).toBe(422);
    expect(raise.body.code).toBe('INVALID_COMPARE_AT_PRICE');
    const wrongCurrency = await as('PATCH', `/products/${p.id}/variants/${v.id}`, {
      price: { amount: 1, currency: 'USD' },
    });
    expect(wrongCurrency.status).toBe(422);
    const noStock = await as('PATCH', `/products/${p.id}/variants/${v.id}`, { stock: 4 });
    expect(noStock.status).toBe(422);
  });

  it('moves a variant to other option values, but not onto another variant’s combination', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const [s, m] = p.variants;
    const clash = await as('PATCH', `/products/${p.id}/variants/${s.id}`, {
      optionValues: { Size: 'M' },
    });
    expect(clash.status).toBe(409);
    const moved = must(
      await as('PATCH', `/products/${p.id}/variants/${s.id}`, { optionValues: { Size: 'L' } }),
      200,
    );
    expect(moved.body.optionValues).toEqual([
      expect.objectContaining({ option: 'Size', value: 'L' }),
    ]);
    expect(m.optionValues[0].value).toBe('M');
  });

  it('deletes a variant but never the last one', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const [s, m] = p.variants;
    must(await as('DELETE', `/products/${p.id}/variants/${s.id}`), 204);
    expect(must(await as('GET', `/products/${p.id}`), 200).body.variants).toHaveLength(1);
    const last = await as('DELETE', `/products/${p.id}/variants/${m.id}`);
    expect(last.status).toBe(409);
    expect(last.body.code).toBe('LAST_VARIANT');
    expect((await as('DELETE', `/products/${p.id}/variants/${s.id}`)).status).toBe(404);
  });

  it('SEC-IDOR-04: a variant of product X is not reachable through product Y', async () => {
    const x = must(await as('POST', '/products', sizes()), 201).body;
    const y = must(await as('POST', '/products', sizes()), 201).body;
    const v = x.variants[0];
    for (const [method, body] of [
      ['PATCH', { price: npr(5) }],
      ['DELETE', undefined],
    ] as const) {
      const r = await as(method, `/products/${y.id}/variants/${v.id}`, body);
      expect(r.status, method).toBe(404);
    }
    const stillThere = must(await as('GET', `/products/${x.id}`), 200).body.variants[0];
    expect(stillThere.price).toEqual(v.price);
  });

  it('honours If-Match on variant changes', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const v = p.variants[0];
    must(
      await as(
        'PATCH',
        `/products/${p.id}/variants/${v.id}`,
        { price: npr(10) },
        { 'If-Match': '"1"' },
      ),
      200,
    );
    const stale = await as(
      'PATCH',
      `/products/${p.id}/variants/${v.id}`,
      { price: npr(11) },
      { 'If-Match': '"1"' },
    );
    expect(stale.status).toBe(412);
  });
});

describe('options', () => {
  it('renames an option and adds, removes and reorders unused values', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const option = p.options[0];
    const r = must(
      await as('PATCH', `/products/${p.id}/options/${option.id}`, {
        name: 'Fit',
        values: ['L', 'S', 'M', 'XL'],
      }),
      200,
    );
    expect(r.body.name).toBe('Fit');
    expect(r.body.values.map((v: { value: string }) => v.value)).toEqual(['L', 'S', 'M', 'XL']);
    const kept = option.values.find((v: { value: string }) => v.value === 'S');
    expect(r.body.values.find((v: { value: string }) => v.value === 'S').id).toBe(kept.id);
    const removed = must(
      await as('PATCH', `/products/${p.id}/options/${option.id}`, { values: ['S', 'M'] }),
      200,
    );
    expect(removed.body.values.map((v: { value: string }) => v.value)).toEqual(['S', 'M']);
    const product = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(product.version).toBe(3);
    expect(product.variants[0].optionValues[0].option).toBe('Fit');
  });

  it('refuses to remove a value a variant uses, and to rename onto another option', async () => {
    const p = must(await as('POST', '/products', optionProduct()), 201).body;
    const [size, colour] = p.options;
    const inUse = await as('PATCH', `/products/${p.id}/options/${size.id}`, { values: ['S'] });
    expect(inUse.status).toBe(409);
    expect(inUse.body).toMatchObject({ code: 'OPTION_VALUE_IN_USE', detail: 'In use: M.' });
    const taken = await as('PATCH', `/products/${p.id}/options/${colour.id}`, { name: 'Size' });
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('OPTION_NAME_TAKEN');
    const dup = await as('PATCH', `/products/${p.id}/options/${size.id}`, { values: ['S', 's'] });
    expect(dup.status).toBe(422);
    const unchanged = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(unchanged.version).toBe(1);
    expect(unchanged.options[0].values.map((v: { value: string }) => v.value)).toEqual(['S', 'M']);
  });

  it('a new value can then be used by a new variant', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    must(
      await as('PATCH', `/products/${p.id}/options/${p.options[0].id}`, {
        values: ['S', 'M', 'L', 'XL'],
      }),
      200,
    );
    const v = must(
      await as('POST', `/products/${p.id}/variants`, {
        price: npr(1),
        optionValues: { Size: 'XL' },
      }),
      201,
    );
    expect(v.body.optionValues[0].value).toBe('XL');
  });

  it('adds an option: existing variants get the first value and stay distinct', async () => {
    const p = must(await as('POST', '/products', sizes()), 201).body;
    const r = must(
      await as('POST', `/products/${p.id}/options`, {
        name: 'Colour',
        values: ['Natural', 'Black'],
      }),
      201,
    );
    expect(r.body).toMatchObject({ name: 'Colour', position: 1 });
    expect(r.headers.etag).toBe('"2"');
    const product = must(await as('GET', `/products/${p.id}`), 200).body;
    expect(
      product.variants.map((v: { optionValues: { value: string }[] }) =>
        v.optionValues.map((o) => o.value),
      ),
    ).toEqual([
      ['S', 'Natural'],
      ['M', 'Natural'],
    ]);
    const taken = await as('POST', `/products/${p.id}/options`, { name: 'Size', values: ['x'] });
    expect(taken.body.code).toBe('OPTION_NAME_TAKEN');
  });

  it('gives a simple product its first option, and stops at three', async () => {
    const p = must(await as('POST', '/products', simpleProduct()), 201).body;
    for (const name of ['A', 'B', 'C']) {
      must(await as('POST', `/products/${p.id}/options`, { name, values: ['one'] }), 201);
    }
    const fourth = await as('POST', `/products/${p.id}/options`, { name: 'D', values: ['one'] });
    expect(fourth.status).toBe(409);
    expect(fourth.body.code).toBe('TOO_MANY_OPTIONS');
  });
});
