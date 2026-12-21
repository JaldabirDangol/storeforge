import type { LoyaltySettings } from '@storeforge/contracts';
import { loyaltyProgram, type TenantTx } from '@storeforge/db';

/** What a store has before it saves anything: everything off. */
export const DEFAULT_PROGRAM: LoyaltySettings = {
  enabled: false,
  spendPerPoint: 10_000,
  pointValue: 100,
  minRedeemPoints: 10,
  maxRedeemPercent: 50,
  expiryDays: 365,
  referralsEnabled: false,
  referrerPoints: 100,
  friendPoints: 100,
  referralMinSubtotal: 0,
  referralLimit: 20,
};

export async function programOf(tx: TenantTx): Promise<LoyaltySettings> {
  const [row] = await tx.select().from(loyaltyProgram);
  if (!row) return DEFAULT_PROGRAM;
  const { tenantId: _tenantId, updatedAt: _updatedAt, ...settings } = row;
  return settings;
}

/** Referrals are paid in points, so they need the points program too. */
export const referralsOn = (program: LoyaltySettings) =>
  program.enabled && program.referralsEnabled;
