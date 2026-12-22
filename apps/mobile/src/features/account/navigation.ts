/** Navigation helpers shared by the account area. */

/**
 * A `next` route param is only followed when it is an in-app path (`/orders/…`), never a full
 * URL or a protocol-relative `//host` that could leave the app.
 */
export function safeNext(next: string | string[] | undefined): string | null {
  const value = Array.isArray(next) ? next[0] : next;
  if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
  if (/[\s\\]/.test(value) || value.includes('://')) return null;
  return value;
}
