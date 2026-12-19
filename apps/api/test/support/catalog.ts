import { AuthTestEnv, type Actor, type CallResult } from './auth.js';

export const ADMIN = '/api/v1/admin';

export type Owner = Actor & { businessId: string };

export interface Team {
  owner: Owner;
  admin: Actor;
  manager: Actor;
  staff: Actor;
}

/** One store with one member of every role. */
export async function createTeam(env: AuthTestEnv, label: string): Promise<Team> {
  const owner = await env.createOwner(`owner@${label}.test`, `${label} shop`);
  const org = owner.businessId;
  return {
    owner,
    admin: await env.join(owner, `admin@${label}.test`, 'admin', org),
    manager: await env.join(owner, `manager@${label}.test`, 'manager', org),
    staff: await env.join(owner, `staff@${label}.test`, 'staff', org),
  };
}

export const npr = (amount: number) => ({ amount, currency: 'NPR' });

/** Calls the admin api as `actor`. */
export function api(
  env: AuthTestEnv,
  actor: Actor,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<CallResult> {
  return env.call(method, `${ADMIN}${path}`, {
    cookie: actor.cookie,
    ...(body === undefined ? {} : { body }),
    headers,
  });
}

export function must(r: CallResult, status: number): CallResult {
  if (r.status !== status) {
    throw new Error(`expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`);
  }
  return r;
}

let counter = 0;
/** A simple product body with a unique title. */
export function simpleProduct(overrides: Record<string, unknown> = {}) {
  counter += 1;
  return {
    title: `Product ${counter}`,
    variants: [{ price: npr(125000), sku: `SKU-${counter}-${Date.now().toString(36)}` }],
    ...overrides,
  };
}

/** A product with Size and Colour options and all four combinations as variants. */
export function optionProduct(overrides: Record<string, unknown> = {}) {
  counter += 1;
  const tag = `${counter}-${Date.now().toString(36)}`;
  return {
    title: `Tee ${counter}`,
    options: [
      { name: 'Size', values: ['S', 'M'] },
      { name: 'Colour', values: ['Red', 'Blue'] },
    ],
    variants: [
      { price: npr(2000), sku: `T-${tag}-SR`, optionValues: { Size: 'S', Colour: 'Red' } },
      { price: npr(2000), sku: `T-${tag}-SB`, optionValues: { Size: 'S', Colour: 'Blue' } },
      { price: npr(2500), sku: `T-${tag}-MR`, optionValues: { Size: 'M', Colour: 'Red' } },
      {
        price: npr(2500),
        compareAtPrice: npr(3000),
        sku: `T-${tag}-MB`,
        optionValues: { Size: 'M', Colour: 'Blue' },
      },
    ],
    ...overrides,
  };
}
