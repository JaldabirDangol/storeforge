import {
  account,
  invitation,
  isUuid,
  member,
  organization as organizationTable,
  rateLimit,
  session,
  user,
  uuidv7,
  verification,
  type Db,
} from '@storeforge/db';
import { STAFF_PASSWORD_MAX_LENGTH, STAFF_PASSWORD_MIN_LENGTH } from '@storeforge/contracts';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { bearer } from 'better-auth/plugins/bearer';
import { organization } from 'better-auth/plugins/organization';
import type { AppConfig } from '../config/index.js';
import { accessControl, betterAuthRoles } from './access-control.js';
import type { AuthMailer } from './mailer.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  checkInvitation,
  checkRemoval,
  checkRoleChange,
  type RoleRuleResult,
} from './role-rules.js';
import type { StaffStore } from './staff-store.js';

/** Better Auth's handler is mounted here (API conventions, section 5). */
export const AUTH_BASE_PATH = '/api/v1/auth';

/** The staff session cookie (authentication.md, browser sessions; Issue 3). */
export const STAFF_SESSION_COOKIE = '__Host-staff_session';

const DAY = 24 * 60 * 60;

/**
 * Rate limits on /api/v1/auth/*, per client IP, counted in PostgreSQL so every api instance
 * shares them (SEC-ABUSE-01). Windows in seconds. The per-account sign-in limit is ours, below.
 */
export const AUTH_RATE_LIMITS = {
  default: { window: 60, max: 100 },
  '/sign-in/email': { window: 15 * 60, max: 30 },
  '/sign-up/email': { window: 60 * 60, max: 10 },
  '/request-password-reset': { window: 60 * 60, max: 5 },
  '/reset-password': { window: 15 * 60, max: 10 },
  '/send-verification-email': { window: 15 * 60, max: 5 },
  '/change-password': { window: 15 * 60, max: 10 },
} as const;

/** Sign-in attempts per account (any IP) before 429, in a fixed window. */
export const ACCOUNT_SIGN_IN_LIMIT = { windowSeconds: 15 * 60, max: 10 } as const;

/** Body and query fields that name a row by id. Anything that is not a UUID is refused early. */
const ID_FIELDS = ['organizationId', 'invitationId', 'memberId', 'userId', 'id', 'teamId'];

export interface StaffAuthDeps {
  config: AppConfig;
  db: Db;
  store: StaffStore;
  mailer: AuthMailer;
}

function forbidden(code: string, message: string): APIError {
  return new APIError('FORBIDDEN', { code, message });
}

const REFUSAL_MESSAGES: Record<Exclude<RoleRuleResult, { allowed: true }>['reason'], string> = {
  UNKNOWN_ROLE: 'The role must be one of owner, admin, manager or staff.',
  OWNER_ROLE_NOT_GRANTABLE: 'The owner role can only be handed over by an ownership transfer.',
  ROLE_ABOVE_ACTOR: 'You cannot grant a role above your own.',
  TARGET_NOT_OUTRANKED: 'You can only change or remove members below your own role.',
  CANNOT_CHANGE_OWN_ROLE: 'You cannot change your own role.',
};

function stringField(source: unknown, key: string): string | undefined {
  if (typeof source !== 'object' || source === null) return undefined;
  const value = (source as Record<string, unknown>)[key];
  return typeof value === 'string' ? value : undefined;
}

/**
 * Better Auth for staff, behind our own layer (authentication.md):
 * - Argon2id passwords, verification required, database sessions in a `__Host-` cookie;
 * - organizations are businesses, with our built-in roles over our permission statement;
 * - the rank rules for invitations, role changes and removals, and an audit row for each;
 * - business creation only through the first-owner setup, never over HTTP;
 * - in a single-store install, sign-up only for an address with a pending invitation.
 */
export function createStaffAuth({ config, db, store, mailer }: StaffAuthDeps) {
  const adminOrigin = config.adminOrigin;
  const cookieAttributes = { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } as const;

  async function refuse(
    tenantId: string,
    actorUserId: string,
    result: Exclude<RoleRuleResult, { allowed: true }>,
    data: Record<string, unknown>,
  ): Promise<never> {
    await store.audit({
      tenantId,
      actorUserId,
      action: 'staff.privilege_refused',
      entityType: 'member',
      data: { reason: result.reason, ...data },
    });
    throw forbidden(result.reason, REFUSAL_MESSAGES[result.reason]);
  }

  const beforeHook = createAuthMiddleware(async (ctx) => {
    // Ids are UUIDs in our schema; refuse anything else before it reaches a query (a 400, not
    // a database error turned into a 500).
    for (const source of [ctx.body, ctx.query]) {
      for (const key of ID_FIELDS) {
        const value = stringField(source, key);
        if (value !== undefined && value !== '' && !isUuid(value)) {
          throw new APIError('BAD_REQUEST', {
            code: 'INVALID_ID',
            message: `${key} is not valid.`,
          });
        }
      }
    }
    const memberIdOrEmail = stringField(ctx.body, 'memberIdOrEmail');
    if (
      memberIdOrEmail !== undefined &&
      !memberIdOrEmail.includes('@') &&
      !isUuid(memberIdOrEmail)
    ) {
      throw new APIError('BAD_REQUEST', {
        code: 'INVALID_ID',
        message: 'memberIdOrEmail is not valid.',
      });
    }

    switch (ctx.path) {
      case '/sign-up/email': {
        // Single-store installs have no public sign-up: staff join by invitation.
        const email = stringField(ctx.body, 'email');
        if (
          config.deploymentMode === 'single' &&
          !(email && (await store.hasPendingInvitation(email)))
        ) {
          throw forbidden('SIGN_UP_REQUIRES_INVITATION', 'Sign-up is by invitation only.');
        }
        return;
      }
      case '/sign-in/email': {
        const email = stringField(ctx.body, 'email');
        if (!email) return;
        const result = await store.consumeAccountAttempt(email, ACCOUNT_SIGN_IN_LIMIT);
        if (!result.allowed) {
          throw new APIError(
            'TOO_MANY_REQUESTS',
            { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
            { 'Retry-After': String(result.retryAfterSeconds) },
          );
        }
        return;
      }
      case '/change-password':
        // A password change always signs out every other session (authentication.md).
        return { context: { body: { ...(ctx.body as object), revokeOtherSessions: true } } };
      case '/organization/update-member-role':
      case '/organization/remove-member': {
        const current = await getSessionFromCtx(ctx);
        if (!current) return; // Better Auth answers 401.
        const tenantId =
          stringField(ctx.body, 'organizationId') || current.session.activeOrganizationId;
        if (!tenantId) return;
        const actor = await store.membership(current.user.id, tenantId);
        if (!actor) return; // Better Auth answers "member not found".
        const memberId = stringField(ctx.body, 'memberId');
        const target =
          ctx.path === '/organization/update-member-role'
            ? memberId && (await store.memberById(memberId))
            : memberIdOrEmail?.includes('@')
              ? await store.memberByEmail(memberIdOrEmail, tenantId)
              : memberIdOrEmail && (await store.memberById(memberIdOrEmail));
        if (!target || target.organizationId !== tenantId) return;
        const newRole = (ctx.body as Record<string, unknown> | undefined)?.role;
        const result =
          ctx.path === '/organization/update-member-role'
            ? checkRoleChange(actor, target, newRole)
            : checkRemoval(actor, target);
        if (!result.allowed) {
          await refuse(tenantId, current.user.id, result, {
            operation: ctx.path === '/organization/update-member-role' ? 'role_change' : 'remove',
            targetMemberId: target.memberId,
            targetRole: target.role,
            ...(typeof newRole === 'string' ? { requestedRole: newRole } : {}),
          });
        }
        return;
      }
      default:
        return;
    }
  });

  return betterAuth({
    appName: 'Storeforge',
    baseURL: adminOrigin,
    basePath: AUTH_BASE_PATH,
    secret: config.authSecret,
    trustedOrigins: [adminOrigin],
    telemetry: { enabled: false },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user,
        session,
        account,
        verification,
        organization: organizationTable,
        member,
        invitation,
        rateLimit,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      autoSignIn: false,
      minPasswordLength: STAFF_PASSWORD_MIN_LENGTH,
      maxPasswordLength: STAFF_PASSWORD_MAX_LENGTH,
      password: { hash: hashPassword, verify: verifyPassword },
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user: u, url }) =>
        mailer.send({ kind: 'reset-password', to: u.email, url }),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: DAY,
      sendVerificationEmail: ({ user: u, url }) =>
        mailer.send({ kind: 'verify-email', to: u.email, url }),
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
    },
    account: { accountLinking: { enabled: false } },
    session: {
      expiresIn: 7 * DAY,
      updateAge: DAY,
      // Off: every request reads the session row, so sign-out and removal take effect at once.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: AUTH_RATE_LIMITS.default.window,
      max: AUTH_RATE_LIMITS.default.max,
      customRules: Object.fromEntries(
        Object.entries(AUTH_RATE_LIMITS)
          .filter(([path]) => path !== 'default')
          .map(([path, rule]) => [path, { window: rule.window, max: rule.max }]),
      ),
    },
    advanced: {
      // Better Auth only knows the "__Secure-" prefix. "__Host-" (Secure, Path=/, no Domain)
      // comes from explicit names with secure set ourselves (Phase 0 Issue 4, finding 5).
      useSecureCookies: false,
      // Explicit: Better Auth switches both checks off by itself when it detects a test run,
      // which would let the test suite pass without the protection production relies on.
      disableOriginCheck: false,
      disableCSRFCheck: false,
      defaultCookieAttributes: cookieAttributes,
      cookies: {
        session_token: { name: STAFF_SESSION_COOKIE, attributes: cookieAttributes },
        session_data: { name: '__Host-staff_session_data', attributes: cookieAttributes },
        dont_remember: { name: '__Host-staff_dont_remember', attributes: cookieAttributes },
      },
      database: { generateId: () => uuidv7() },
      // Caddy replaces X-Forwarded-For with the client address it saw.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    hooks: { before: beforeHook },
    plugins: [
      organization({
        ac: accessControl,
        roles: betterAuthRoles,
        creatorRole: 'owner',
        // Businesses are created by the first-owner setup only (create-admin).
        allowUserToCreateOrganization: false,
        disableOrganizationDeletion: true,
        invitationExpiresIn: 2 * DAY,
        cancelPendingInvitationsOnReInvite: true,
        requireEmailVerificationOnInvitation: true,
        sendInvitationEmail: (data) =>
          mailer.send({
            kind: 'invitation',
            to: data.email,
            url: `${adminOrigin}/accept-invitation/${data.id}`,
            businessName: data.organization.name,
            tenantId: data.organization.id,
          }),
        organizationHooks: {
          beforeCreateInvitation: async ({ invitation: inv }) => {
            const inviter = await store.membership(inv.inviterId, inv.organizationId);
            const result = checkInvitation(inviter?.role ?? '', inv.role);
            if (!result.allowed) {
              await refuse(inv.organizationId, inv.inviterId, result, {
                operation: 'invite',
                requestedRole: inv.role,
              });
            }
          },
          afterCreateInvitation: async ({ invitation: inv }) =>
            store.audit({
              tenantId: inv.organizationId,
              actorUserId: inv.inviterId,
              action: 'staff.invitation_created',
              entityType: 'invitation',
              entityId: inv.id,
              data: { email: inv.email, role: inv.role },
            }),
          afterCancelInvitation: async ({ invitation: inv, cancelledBy }) =>
            store.audit({
              tenantId: inv.organizationId,
              actorUserId: cancelledBy.id,
              action: 'staff.invitation_canceled',
              entityType: 'invitation',
              entityId: inv.id,
            }),
          afterAcceptInvitation: async ({ invitation: inv, member: m, user: u }) =>
            store.audit({
              tenantId: inv.organizationId,
              actorUserId: u.id,
              action: 'staff.invitation_accepted',
              entityType: 'member',
              entityId: m.id,
              data: { invitationId: inv.id, role: m.role },
            }),
          afterRemoveMember: async ({ member: m }) =>
            store.audit({
              tenantId: m.organizationId,
              action: 'staff.member_removed',
              entityType: 'member',
              entityId: m.id,
              data: { userId: m.userId, role: m.role },
            }),
          afterUpdateMemberRole: async ({ member: m, previousRole }) =>
            store.audit({
              tenantId: m.organizationId,
              action: 'staff.member_role_changed',
              entityType: 'member',
              entityId: m.id,
              data: { userId: m.userId, from: previousRole, to: m.role },
            }),
        },
      }),
      // Bearer tokens for the staff mobile app on the cookie-less api host; signed tokens only.
      bearer({ requireSignature: true }),
    ],
  });
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
