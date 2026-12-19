/** Money maths of an order, in integer minor units. No floating point, no unsafe integers. */
export interface PricedLine {
  unitPrice: number;
  quantity: number;
}

/** Null when a line or the sum leaves the safe integers. */
export function subtotalOf(lines: readonly PricedLine[]): number | null {
  let sum = 0;
  for (const line of lines) {
    const total = line.unitPrice * line.quantity;
    sum += total;
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(sum)) return null;
  }
  return sum;
}

/** The discount applies to the items only, never to delivery. */
export function totalOf(subtotal: number, discount: number, delivery: number): number | null {
  const total = subtotal - discount + delivery;
  return discount >= 0 && discount <= subtotal && Number.isSafeInteger(total) ? total : null;
}
