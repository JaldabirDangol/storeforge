import {
  addVerifiedStoreHost,
  auditLog,
  member,
  organization,
  tenantSettings,
  user,
  uuidv7,
  type Db,
} from '@storeforge/db';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AppConfig } from '../config/index.js';
import { withoutPort } from '../tenancy/store-host.js';
import type { StaffAuth } from './better-auth.js';
import type { InMemoryAuthMailer } from './mailer.js';

/** Any fixed number: only one first-owner setup may run at a time. */
const SETUP_LOCK_KEY = 7_302_118_443;

export const FirstOwnerInput = z.strictObject({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(100),
  businessName: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/, 'lower-case letters, digits and dashes')
    .optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default('NPR'),
  timezone: z.string().min(1).max(64).default('Asia/Kathmandu'),
});
export type FirstOwnerInput = z.input<typeof FirstOwnerInput>;

export class FirstOwnerError extends Error {
  override readonly name = 'FirstOwnerError';
  constructor(
    readonly code: 'ALREADY_SET_UP' | 'EMAIL_IN_USE' | 'SLUG_IN_USE',
    message: string,
  ) {
    super(message);
  }
}

export interface FirstOwnerResult {
  userId: string;
  businessId: string;
  /** One-time link (1 hour) where the owner sets a password. Show it to the operator only. */
  setPasswordUrl: string;
}

export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '');
  return slug || 'store';
}

/**
 * Creates a business and its owner in one transaction: the user, the organization, the owner
 * membership, the business's tenant_settings row, in single mode the verified `tenant_domain`
 * row for `STORE_HOST` (so the storefront answers on it), and an audit row. Then asks Better Auth for a
 * password-reset link, which the operator hands to the owner (create-admin prints it).
 *
 * The operator running this on the server vouches for the address, so the user is created
 * verified. In a single-store install it runs once: a second run is refused, so it cannot be used
 * to take over an existing install. In multi mode each run adds a business.
 */
export async function createFirstOwner(
  deps: {
    db: Db;
    auth: StaffAuth;
    mailer: InMemoryAuthMailer;
    config: Pick<AppConfig, 'deploymentMode' | 'adminOrigin' | 'storeHost'>;
  },
  rawInput: FirstOwnerInput,
): Promise<FirstOwnerResult> {
  const input = FirstOwnerInput.parse(rawInput);
  const email = input.email.toLowerCase();
  const slug = input.slug ?? slugify(input.businessName);
  const userId = uuidv7();
  const businessId = uuidv7();

  await deps.db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${SETUP_LOCK_KEY})`);
    if (deps.config.deploymentMode === 'single') {
      const existing = await tx.select({ id: organization.id }).from(organization).limit(1);
      if (existing.length > 0) {
        throw new FirstOwnerError('ALREADY_SET_UP', 'This install already has its business.');
      }
    }
    const taken = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
    if (taken.length > 0) {
      throw new FirstOwnerError('EMAIL_IN_USE', 'A staff account with this email already exists.');
    }
    const slugTaken = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, slug));
    if (slugTaken.length > 0) {
      throw new FirstOwnerError('SLUG_IN_USE', 'A business with this slug already exists.');
    }

    await tx.insert(user).values({ id: userId, name: input.name, email, emailVerified: true });
    await tx.insert(organization).values({ id: businessId, name: input.businessName, slug });
    await tx
      .insert(member)
      .values({ id: uuidv7(), organizationId: businessId, userId, role: 'owner' });
    // Tenant rows from here on: RLS applies, so set the tenant for this transaction only.
    await tx.execute(
      sql`select set_config('app.tenant_id', ${businessId}, true), set_config('app.user_id', ${userId}, true)`,
    );
    await tx.insert(tenantSettings).values({
      tenantId: businessId,
      storeName: input.businessName,
      currency: input.currency,
      timezone: input.timezone,
    });
    if (deps.config.deploymentMode === 'single') {
      // The one store answers on STORE_HOST. The operator configured that host for this server,
      // which is the proof of control a hosted custom domain will need to give.
      await addVerifiedStoreHost(tx, {
        tenantId: businessId,
        host: withoutPort(deps.config.storeHost),
      });
    }
    await tx.insert(auditLog).values({
      tenantId: businessId,
      actorUserId: null,
      action: 'business.created',
      entityType: 'organization',
      entityId: businessId,
      data: { ownerUserId: userId, via: 'first-owner-setup' },
    });
  });

  await deps.auth.api.requestPasswordReset({
    body: { email, redirectTo: `${deps.config.adminOrigin}/admin/reset-password` },
  });
  const mail = deps.mailer.last('reset-password', email);
  if (!mail) throw new Error('Better Auth did not issue a password link');
  return { userId, businessId, setPasswordUrl: mail.url };
}
