import type {
  ReorderResult,
  SavedAddress,
  SavedAddressCreate,
  SavedAddressList,
  SavedAddressUpdate,
  ShopperCodeAccepted,
  ShopperDeviceList,
  ShopperOrderPage,
  ShopperProfile,
  ShopperProfileUpdate,
  ShopperSignInMethods,
  ShopperSignInResult,
  StoreLoyalty,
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
      // 202 and 204 have no body.
      const text = await res.text();
      const data = text ? (JSON.parse(text) as unknown) : undefined;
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

export const fetchSignInMethods = () => send<ShopperSignInMethods>('auth/methods');

export const requestPhoneCode = (phone: string) =>
  send<ShopperCodeAccepted>('auth/phone/code', json('POST', { phone }));

export const verifyPhoneCode = (phone: string, code: string) =>
  send<ShopperSignInResult>('auth/phone/verify', json('POST', { phone, code }));

export const requestAddPhoneCode = (phone: string) =>
  send<void>('me/phone/code', json('POST', { phone }));

export const addPhone = (phone: string, code: string) =>
  send<ShopperProfile>('me/phone', json('POST', { phone, code }));

export const removePhone = () => send<ShopperProfile>('me/phone', { method: 'DELETE' });

export const requestAddEmailCode = (email: string) =>
  send<void>('me/email/code', json('POST', { email }));

export const addEmail = (email: string, code: string) =>
  send<ShopperProfile>('me/email', json('POST', { email, code }));

export const signOut = () => send<void>('auth/logout', { method: 'POST' });

export const fetchProfile = () => send<ShopperProfile>('me');

export const updateProfile = (input: ShopperProfileUpdate) =>
  send<ShopperProfile>('me', json('PATCH', input));

export const fetchMyOrders = (cursor?: string) =>
  send<ShopperOrderPage>(`me/orders${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);

export const fetchMyOrder = (id: string) => send<StoreOrder>(`me/orders/${encodeURIComponent(id)}`);

export const fetchAddresses = () => send<SavedAddressList>('me/addresses');

export const createAddress = (input: SavedAddressCreate) =>
  send<SavedAddress>('me/addresses', json('POST', input));

export const updateAddress = (id: string, input: SavedAddressUpdate) =>
  send<SavedAddress>(`me/addresses/${encodeURIComponent(id)}`, json('PATCH', input));

export const deleteAddress = (id: string) =>
  send<void>(`me/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const cancelMyOrder = (id: string) =>
  send<StoreOrder>(`me/orders/${encodeURIComponent(id)}/cancel`, { method: 'POST' });

export const reorder = (id: string) =>
  send<ReorderResult>(`me/orders/${encodeURIComponent(id)}/reorder`, { method: 'POST' });

export const fetchMyPoints = () => send<StoreLoyalty>('me/loyalty');

export const fetchDevices = () => send<ShopperDeviceList>('me/sessions');

export const signOutDevice = (id: string) =>
  send<void>(`me/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const signOutOtherDevices = () =>
  send<void>('me/sessions/sign-out-others', { method: 'POST' });

export const requestDeletionCode = () => send<void>('me/deletion/code', { method: 'POST' });

export const deleteAccount = (code: string) => send<void>('me/deletion', json('POST', { code }));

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
