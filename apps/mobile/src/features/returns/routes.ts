import type { OrderAccess } from '../orders/api';

/** Route params that carry a guest order's token on to the returns screens; none for accounts. */
function tokenParam(access: OrderAccess | undefined): Record<string, string> {
  return access?.kind === 'guest' ? { token: access.token } : {};
}

export function returnHref(returnId: string, orderId: string, access?: OrderAccess) {
  return {
    pathname: '/returns/[id]' as const,
    params: { id: returnId, orderId, ...tokenParam(access) },
  };
}

export function newReturnHref(orderId: string, access?: OrderAccess) {
  return { pathname: '/returns/new' as const, params: { orderId, ...tokenParam(access) } };
}

/** One string route param (expo-router may give an array for a repeated key). */
export function oneParam(value: string | string[] | undefined): string | null {
  const v = Array.isArray(value) ? value[0] : value;
  return v && v.length > 0 ? v : null;
}
