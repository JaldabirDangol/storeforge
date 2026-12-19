import type {
  ShopperCodeAccepted,
  ShopperOrderPage,
  ShopperProfile,
  ShopperProfileUpdate,
  ShopperSignInResult,
  StoreOrder,
} from '@storeforge/contracts';

/**
 * Shopper account calls, from the browser so the `__Host-store_session` cookie stays
 * same-origin with the store host (docs/security/authentication.md).
 */

export type Reply<T> =
  { ok: true; data: T } | { ok: false; status: number; code: string; retryAfter: number | null };

async function send<T>(path: string, init: RequestInit = {}): Promise<Reply<T>> {
  try {
    const res = await fetch(`/api/v1/store/${path}`, { credentials: 'same-origin', ...init });
    if (res.ok) {
      const data = res.status === 204 ? undefined : ((await res.json()) as unknown);
      return { ok: true, data: data as T };
    }
    let code = 'UNKNOWN';
    try {
      code = ((await res.json()) as { code?: string }).code ?? code;
    } catch {
      // Not a problem-details body.
    }
    const after = Number(res.headers.get('retry-after'));
    return {
      ok: false,
      status: res.status,
      code,
      retryAfter: Number.isFinite(after) && after > 0 ? after : null,
    };
  } catch {
    return { ok: false, status: 0, code: 'NETWORK', retryAfter: null };
  }
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const requestCode = (email: string) =>
  send<ShopperCodeAccepted>('auth/code', json('POST', { email }));

export const verifyCode = (email: string, code: string) =>
  send<ShopperSignInResult>('auth/verify', json('POST', { email, code }));

export const signOut = () => send<void>('auth/logout', { method: 'POST' });

export const fetchProfile = () => send<ShopperProfile>('me');

export const updateProfile = (input: ShopperProfileUpdate) =>
  send<ShopperProfile>('me', json('PATCH', input));

export const fetchMyOrders = (cursor?: string) =>
  send<ShopperOrderPage>(`me/orders${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);

export const fetchMyOrder = (id: string) => send<StoreOrder>(`me/orders/${encodeURIComponent(id)}`);

const hasControlCharacter = (value: string) =>
  [...value].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f);

/**
 * Where to go after signing in. Only a path on this store: anything that could leave the
 * site (`//host`, `/\host`, a scheme) falls back to the account page.
 */
export function safeRedirect(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/')) return '/account';
  if (value.startsWith('//') || value.startsWith('/\\') || hasControlCharacter(value)) {
    return '/account';
  }
  return value;
}
