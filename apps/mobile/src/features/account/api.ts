/**
 * Calls for sign-in and the account screens. Every answer is the API's; nothing is derived here.
 */
import { useQuery } from '@tanstack/react-query';
import { api, unwrap, type components } from '@/api';
import type { Channel } from './errors';

type Schemas = components['schemas'];
export type SignInMethods = Schemas['ShopperSignInMethods'];
export type SignInResult = Schemas['ShopperSignInResult'];
export type Profile = Schemas['ShopperProfile'];
export type ProfileUpdate = Schemas['ShopperProfileUpdate'];
export type Device = Schemas['ShopperDevice'];
export type StorePage = Schemas['PublicStorePage'];
export type StorePageSlug = Schemas['StorePageSlug'];

export const accountKeys = {
  methods: ['auth-methods'] as const,
  page: (slug: string) => ['store-page', slug] as const,
};

/** Which ways to sign in the store offers (`phone` is false without an SMS provider). */
export function useSignInMethods() {
  return useQuery<SignInMethods>({
    queryKey: accountKeys.methods,
    queryFn: () => unwrap(api.GET('/api/v1/store/auth/methods')),
    staleTime: 10 * 60_000,
  });
}

/** Always 202 when allowed, whether or not the address has an account. */
export async function requestSignInCode(channel: Channel, value: string): Promise<void> {
  if (channel === 'phone') {
    await unwrap(api.POST('/api/v1/store/auth/phone/code', { body: { phone: value.trim() } }));
  } else {
    await unwrap(api.POST('/api/v1/store/auth/code', { body: { email: value.trim() } }));
  }
}

/** The middleware adds `X-Client: native`, so the answer carries the session token. */
export async function verifySignInCode(
  channel: Channel,
  value: string,
  code: string,
): Promise<SignInResult> {
  if (channel === 'phone') {
    return unwrap(
      api.POST('/api/v1/store/auth/phone/verify', { body: { phone: value.trim(), code } }),
    );
  }
  return unwrap(api.POST('/api/v1/store/auth/verify', { body: { email: value.trim(), code } }));
}

export function updateProfile(body: ProfileUpdate): Promise<Profile> {
  return unwrap(api.PATCH('/api/v1/store/me', { body }));
}

/** Adding a sign-in email or number: a code to the new one, then the code back. */
export const identity = {
  requestEmailCode: (email: string) =>
    unwrap(api.POST('/api/v1/store/me/email/code', { body: { email: email.trim() } })),
  addEmail: (email: string, code: string) =>
    unwrap(api.POST('/api/v1/store/me/email', { body: { email: email.trim(), code } })),
  requestPhoneCode: (phone: string) =>
    unwrap(api.POST('/api/v1/store/me/phone/code', { body: { phone: phone.trim() } })),
  addPhone: (phone: string, code: string) =>
    unwrap(api.POST('/api/v1/store/me/phone', { body: { phone: phone.trim(), code } })),
  removePhone: () => unwrap(api.DELETE('/api/v1/store/me/phone')),
};

export const deletion = {
  requestCode: () => unwrap(api.POST('/api/v1/store/me/deletion/code')),
  confirm: (code: string) => unwrap(api.POST('/api/v1/store/me/deletion', { body: { code } })),
};

const PAGE_SLUGS: readonly StorePageSlug[] = ['privacy', 'terms', 'returns', 'about', 'contact'];

/** `/pages/privacy` (a storefront `pages` link) to its slug, or null for any other link. */
export function pageSlugOf(href: string): StorePageSlug | null {
  const match = /^\/pages\/([a-z]+)\/?$/.exec(href);
  const slug = match?.[1];
  return slug && (PAGE_SLUGS as readonly string[]).includes(slug) ? (slug as StorePageSlug) : null;
}

export function useStorePage(slug: StorePageSlug | null) {
  return useQuery<StorePage>({
    queryKey: accountKeys.page(slug ?? '-'),
    queryFn: () =>
      unwrap(api.GET('/api/v1/store/pages/{slug}', { params: { path: { slug: slug! } } })),
    enabled: slug !== null,
    staleTime: 10 * 60_000,
  });
}
