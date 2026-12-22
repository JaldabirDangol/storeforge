/**
 * The pay screen's address for an order. For a guest order pass its access token (from
 * `guestOrders`); a signed-in shopper's order needs none.
 *
 * @example
 * router.push(payOrderHref(order.id, token));
 */
export function payOrderHref(
  orderId: string,
  token?: string | null,
  options: { from?: 'checkout' } = {},
): string {
  const query = [
    token ? `token=${encodeURIComponent(token)}` : null,
    options.from ? `from=${options.from}` : null,
  ].filter(Boolean);
  return `/pay/${encodeURIComponent(orderId)}${query.length > 0 ? `?${query.join('&')}` : ''}`;
}

/** The confirmation screen for an order, with the payment result when there is one. */
export function confirmationHref(orderId: string, payment?: string | null): string {
  const query = [`orderId=${encodeURIComponent(orderId)}`];
  if (payment) query.push(`payment=${encodeURIComponent(payment)}`);
  return `/checkout/confirmation?${query.join('&')}`;
}
