import { z } from 'zod';

/**
 * Staff roles, lowest to highest. Built-in only in the MVP; custom roles come after launch
 * (docs/security/authentication.md, authorization model).
 */
export const STAFF_ROLES = ['staff', 'manager', 'admin', 'owner'] as const;
export const StaffRole = z.enum(STAFF_ROLES).meta({ id: 'StaffRole' });
export type StaffRole = z.infer<typeof StaffRole>;

/** Rank used by the "cannot grant above your own role" rule: higher outranks lower. */
export const STAFF_ROLE_RANK: Readonly<Record<StaffRole, number>> = {
  staff: 1,
  manager: 2,
  admin: 3,
  owner: 4,
};

/**
 * Every permission, as `resource:action`. Modules declare theirs here so that the api, the
 * dashboard (to hide buttons it cannot use) and the role map share one list.
 */
export const PERMISSIONS = [
  'products:read',
  'products:write',
  'orders:read',
  'orders:fulfil',
  'orders:refund',
  'payments:confirm',
  'inventory:adjust',
  'customers:read',
  'customers:export',
  'discounts:manage',
  'loyalty:adjust',
  'support:handle',
  'team:manage',
  'settings:manage',
  'billing:manage',
] as const;
export const Permission = z.enum(PERMISSIONS).meta({ id: 'Permission' });
export type Permission = z.infer<typeof Permission>;

const ALL: readonly Permission[] = PERMISSIONS;

/**
 * Built-in role to permission map (authorization model, point 2). The api enforces it; the
 * dashboard may read it only to hide what a role cannot use.
 */
export const ROLE_PERMISSIONS: Readonly<Record<StaffRole, readonly Permission[]>> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== 'billing:manage'),
  manager: [
    'products:read',
    'products:write',
    'orders:read',
    'orders:fulfil',
    'orders:refund',
    'payments:confirm',
    'inventory:adjust',
    'customers:read',
    'customers:export',
    'discounts:manage',
    'support:handle',
  ],
  staff: ['orders:read', 'orders:fulfil', 'inventory:adjust', 'support:handle'],
};

/** Staff passwords: at least 10 characters (authentication.md, passwords). */
export const STAFF_PASSWORD_MIN_LENGTH = 10;
export const STAFF_PASSWORD_MAX_LENGTH = 128;

const email = z.email().max(254);
const password = z.string().min(STAFF_PASSWORD_MIN_LENGTH).max(STAFF_PASSWORD_MAX_LENGTH);

/** Body of `POST /api/v1/auth/sign-in/email` (Better Auth). */
export const StaffSignInRequest = z.strictObject({
  email,
  password: z.string().min(1).max(STAFF_PASSWORD_MAX_LENGTH),
  rememberMe: z.boolean().optional(),
});
export type StaffSignInRequest = z.infer<typeof StaffSignInRequest>;

/**
 * Body of `POST /api/v1/auth/sign-up/email` (Better Auth). In a single-store install only an
 * address with a pending invitation can sign up.
 */
export const StaffSignUpRequest = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password,
  /** From the invitation link. A single-store install refuses a sign-up without it. */
  invitationId: z.uuid().optional(),
});
export type StaffSignUpRequest = z.infer<typeof StaffSignUpRequest>;

/** Body of `POST /api/v1/auth/organization/invite-member` (Better Auth). Owner is never invitable. */
export const InviteStaffRequest = z.strictObject({
  email,
  role: z.enum(['admin', 'manager', 'staff']),
  organizationId: z.uuid().optional(),
});
export type InviteStaffRequest = z.infer<typeof InviteStaffRequest>;

/** Response of `GET /api/v1/admin/me`: the signed-in staff member and their active business. */
export const StaffMe = z
  .object({
    user: z.object({
      id: z.uuid(),
      email: z.email(),
      name: z.string(),
      emailVerified: z.boolean(),
    }),
    /** The active business, or null: the dashboard then shows the business picker. */
    business: z
      .object({
        id: z.uuid(),
        name: z.string(),
        slug: z.string(),
        /** The store's ISO 4217 currency, which every price uses; null before the store is set up. */
        currency: z.string().nullable(),
      })
      .nullable(),
    /** The member's role in the active business, or null without one. */
    role: StaffRole.nullable(),
    /** What that role may do; empty without an active business. */
    permissions: z.array(Permission),
    /**
     * `required`: the business insists on two-factor. Without `enabled`, every call but this one
     * and the sign-in security calls is refused with 403 `TWO_FACTOR_REQUIRED`.
     */
    twoFactor: z.object({ enabled: z.boolean(), required: z.boolean() }),
  })
  .meta({ id: 'StaffMe' });
export type StaffMe = z.infer<typeof StaffMe>;

/** Business-wide sign-in rules, set by the owner. */
export const SecurityPolicy = z
  .object({ requireTwoFactor: z.boolean() })
  .meta({ id: 'SecurityPolicy' });
export type SecurityPolicy = z.infer<typeof SecurityPolicy>;
