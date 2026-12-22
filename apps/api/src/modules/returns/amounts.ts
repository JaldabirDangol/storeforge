/** What returned units are worth, in integer minor units. */
export interface AmountLine {
  id: string;
  lineTotal: number;
  quantity: number;
  /** This line's recorded share of the discount; null or absent on older orders. */
  discountAmount?: number | null;
}

/**
 * What the shopper paid for each line: its total less its share of the order's discount. The
 * share is the one recorded on the line; older orders have none, and there the shares are in
 * proportion, taken cumulatively so they add up to the discount exactly.
 */
export function paidPerLine(lines: readonly AmountLine[], discount: number): Map<string, number> {
  if (lines.every((l) => l.discountAmount !== null && l.discountAmount !== undefined)) {
    return new Map(lines.map((l) => [l.id, l.lineTotal - l.discountAmount!]));
  }
  const subtotal = BigInt(lines.reduce((sum, l) => sum + l.lineTotal, 0));
  const upTo = (amount: bigint) => (subtotal === 0n ? 0n : (BigInt(discount) * amount) / subtotal);
  let seen = 0n;
  const paid = new Map<string, number>();
  for (const line of lines) {
    const next = seen + BigInt(line.lineTotal);
    paid.set(line.id, line.lineTotal - Number(upTo(next) - upTo(seen)));
    seen = next;
  }
  return paid;
}

/**
 * The value of `quantity` units of a line of which `before` units were already returned. Over all
 * the returns of a line the values add up to what was paid for it.
 */
export function unitsValue(
  linePaid: number,
  lineQuantity: number,
  before: number,
  quantity: number,
): number {
  const upTo = (units: number) => (BigInt(linePaid) * BigInt(units)) / BigInt(lineQuantity);
  return Number(upTo(before + quantity) - upTo(before));
}

/**
 * The most that can be refunded for one return: the value of its items plus the delivery charge
 * not given back by earlier refunds, and never more than is left of what was paid.
 */
export function refundCap(input: {
  paid: number;
  delivery: number;
  itemsAmount: number;
  earlier: readonly { amount: number; itemsAmount: number }[];
}): number {
  const refunded = input.earlier.reduce((sum, r) => sum + r.amount, 0);
  const deliveryUsed = input.earlier.reduce(
    (sum, r) => sum + Math.max(0, r.amount - r.itemsAmount),
    0,
  );
  const own = input.itemsAmount + Math.max(0, input.delivery - deliveryUsed);
  return Math.max(0, Math.min(own, input.paid - refunded));
}
