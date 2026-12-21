import type { AppliedOffer } from '@storeforge/contracts';
import type { OrderDiscountSnapshot } from '@storeforge/db';

/** The discounts recorded on an order, as the api shows them. */
export function orderDiscounts(row: {
  appliedDiscounts: OrderDiscountSnapshot[];
  discountAmount: number;
  discountCode: string | null;
  currency: string;
}): {
  discount: { code: string; amount: AppliedOffer['amount'] } | null;
  discounts: AppliedOffer[];
} {
  const money = (amount: number) => ({ amount, currency: row.currency });
  // An order placed before the snapshot has only the code and its amount.
  const applied =
    row.appliedDiscounts.length === 0 && row.discountAmount > 0
      ? [
          {
            kind: 'code',
            id: null,
            name: row.discountCode ?? 'Discount',
            amount: row.discountAmount,
          },
        ]
      : row.appliedDiscounts;
  // A free delivery code is listed in `discounts` only: it is not part of the total.
  const code = applied.find((a) => a.kind === 'code' && a.name === row.discountCode);
  return {
    discount: code ? { code: code.name, amount: money(code.amount) } : null,
    discounts: applied.map((a) => ({ kind: a.kind, name: a.name, amount: money(a.amount) })),
  };
}
