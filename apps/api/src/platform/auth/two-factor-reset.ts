import { session, twoFactor, user, verification, type Db } from '@storeforge/db';
import { eq } from 'drizzle-orm';
import type { StaffStore } from './staff-store.js';

/**
 * The operator's way back in for a staff member who lost their authenticator and recovery codes
 * (`node dist/cli.js reset-two-factor --email ...`). Turns two-factor off, ends every session and
 * pending sign-in, and records it in each business the account belongs to. The password stays, so
 * the person still has to know it (or use "Forgot password").
 *
 * Returns false when no staff account has this address.
 */
export async function resetTwoFactor(db: Db, store: StaffStore, email: string): Promise<boolean> {
  const [found] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.trim().toLowerCase()))
    .limit(1);
  if (!found) return false;
  await db.transaction(async (tx) => {
    await tx.delete(twoFactor).where(eq(twoFactor.userId, found.id));
    await tx.update(user).set({ twoFactorEnabled: false }).where(eq(user.id, found.id));
    await tx.delete(session).where(eq(session.userId, found.id));
    // Sign-ins waiting for a code, trusted devices and unused password links of this account.
    await tx.delete(verification).where(eq(verification.value, found.id));
  });
  await store.auditUser(found.id, 'staff.two_factor_reset', { via: 'operator' });
  return true;
}
