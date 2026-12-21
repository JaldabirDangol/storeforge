import { order } from '@storeforge/db';
import { eq, or, sql, type SQL } from 'drizzle-orm';

/** Who is ordering, as far as it is known. */
export interface CustomerIdentity {
  customerId?: string | null | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
}

/**
 * The orders of this customer: the same account, email address or phone number (last 10 digits).
 * Undefined when nothing identifies them. A guest who gives a new address and number counts as new.
 */
export function identityMatch(who: CustomerIdentity | undefined): SQL | undefined {
  const phone = who?.phone?.replace(/\D/g, '').slice(-10);
  return or(
    who?.customerId ? eq(order.customerId, who.customerId) : undefined,
    who?.email ? sql`lower(${order.email}) = ${who.email.toLowerCase()}` : undefined,
    phone && phone.length >= 7
      ? sql`right(regexp_replace(${order.phone}, '[^0-9]', '', 'g'), 10) = ${phone}`
      : undefined,
  );
}
