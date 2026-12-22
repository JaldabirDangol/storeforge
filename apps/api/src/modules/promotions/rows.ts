import { PromotionInput, type Promotion, type PromotionStatus } from '@storeforge/contracts';
import type { promotion } from '@storeforge/db';

export type PromotionRow = typeof promotion.$inferSelect;

/** The row as the contract describes it; `rules` holds what the columns do not. */
export function toSettings(row: PromotionRow): PromotionInput {
  return PromotionInput.parse({
    ...row.rules,
    kind: row.kind,
    name: row.name,
    active: row.active,
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    perCustomerLimit: row.perCustomerLimit,
    stockLimit: row.stockLimit,
  });
}

export function toColumns(input: PromotionInput) {
  const { kind, name, active, startsAt, endsAt, perCustomerLimit, ...rest } = input;
  const { stockLimit = null, ...rules } = rest as Record<string, unknown> & {
    stockLimit?: number | null;
  };
  return {
    kind,
    name,
    active,
    startsAt: startsAt ? new Date(startsAt) : null,
    endsAt: endsAt ? new Date(endsAt) : null,
    perCustomerLimit,
    stockLimit,
    rules,
  };
}

/** Units left at the sale price, or null without a limit. */
export const remainingUnits = (row: PromotionRow) =>
  row.stockLimit === null ? null : Math.max(0, row.stockLimit - row.unitsSold);

function status(row: PromotionRow, now: Date): PromotionStatus {
  if (!row.active) return 'disabled';
  if (row.endsAt && now >= row.endsAt) return 'expired';
  if (remainingUnits(row) === 0) return 'sold_out';
  if (row.startsAt && now < row.startsAt) return 'scheduled';
  return 'active';
}

export function toPromotion(row: PromotionRow, now = new Date()): Promotion {
  return {
    id: row.id,
    status: status(row, now),
    unitsSold: row.unitsSold,
    settings: toSettings(row),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
