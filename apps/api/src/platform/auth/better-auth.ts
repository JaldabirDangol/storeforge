import {
  account,
  invitation,
  isUuid,
  member,
  organization as organizationTable,
  rateLimit,
  session,
  twoFactor as twoFactorTable,
  user,
  uuidv7,
  verification,
  type Db,
} from '@storeforge/db';
import { STAFF_PASSWORD_MAX_LENGTH, STAFF_PASSWORD_MIN_LENGTH } from '@storeforge/contracts';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { bearer } from 'better-auth/plugins/bearer';
import { organization } from 'better-auth/plugins/organization';
import { twoFactor } from 'better-auth/plugins/two-factor';
import type { AppConfig } from '../config/index.js';
import { containsNul } from '../http/nul.js';
import { currentRequestContext } from '../http/request-context.js';
import { accessControl, betterAuthRoles } from './access-control.js';
import type { AuthMailer } from './mailer.js';
import { hashPassword, verifyPassword } from './password.js';
import {
  checkInvitation,
  checkRemoval,
  checkRoleChange,
  type RoleRuleResult,
} from './role-rules.js';
import {
  STAFF_DEVICE_COOKIE,
  STAFF_DEVICE_SECONDS,
  consumeSignInAttempt,
  deviceOf,
  newDeviceValue,
} from './sign-in-throttle.js';
import type { StaffStore } from './staff-store.js';

/** Better Auth's handler is mounted here (API conventions, section 5). */
export const AUTH_BASE_PATH = '/api/v1/auth';

/** The staff session cookie (authentication.md, browser sessions; Issue 3). */
export const STAFF_SESSION_COOKIE = '__Host-staff_session';
/** Names a sign-in waiting for its second step. Ten minutes, and not a session. */
export const STAFF_TWO_FACTOR_COOKIE = '__Host-staff_two_factor';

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
  // Second step. On top of these, a sign-in challenge takes 5 wrong codes and the account's
  // second step locks after TWO_FACTOR_LOCKOUT.maxFailedAttempts in a row.
  '/two-factor/verify-totp': { window: 15 * 60, max: 20 },
  '/two-factor/verify-backup-code': { window: 15 * 60, max: 10 },
  // These take the account password, so they are guessing targets for a stolen session.
  '/two-factor/enable': { window: 15 * 60, max: 10 },
  '/two-factor/disable': { window: 15 * 60, max: 10 },
  '/two-factor/generate-backup-codes': { window: 15 * 60, max: 10 },
} as const;

export const TWO_FACTOR_LOCKOUT = { maxFailedAttempts: 10, durationSeconds: 15 * 60 } as const;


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

/** What a before hook notes for the after hook of the same request. */
interface Noted {
  /** Invitations to the invited address that were pending before invite-member ran. */
  sfPrior?: { tenantId: string; actorUserId: string; ids: string[]; resend: boolean };
  /** The account whose password a reset-password request is about to change. */
  sfResetEmail?: string;
  /** Who a two-factor request acts for, and whether it is turning two-factor on. */
  sfTwoFactor?: { userId: string; enrolling: boolean };
}

/** May this role send invitations at all (access-control.ts)? */
function mayInvite(role: string): boolean {
  return betterAuthRoles[role]?.authorize({ invitation: ['create'] }).success === true;
}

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
 * - invitations that die with the authority of whoever sent them;
 * - sign-in limits that a stranger cannot turn into a lockout (sign-in-throttle.ts);
 * - business creation only through the first-owner setup, never over HTTP;
 * - in a single-store install, sign-up only with the id of a pending invitation to the address.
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

  /** Cancels what a member had sent once they are removed, leave or change role. */
  async function withdrawInvitations(tenantId: string, inviterId: string): Promise<void> {
    for (const id of await store.cancelInvitationsSentBy(inviterId, tenantId)) {
      await store.audit({
        tenantId,
        actorUserId: currentRequestContext()?.userId,
        action: 'staff.invitation_canceled',
        entityType: 'invitation',
        entityId: id,
        data: { reason: 'INVITER_CHANGED' },
      });
    }
  }

  const beforeHook = createAuthMiddleware(async (ctx) => {
    if (containsNul(ctx.body) || containsNul(ctx.query)) {
      throw new APIError('BAD_REQUEST', {
        code: 'INVALID_INPUT',
        message: 'The request holds a character that is not allowed.',
      });
    }

    // Single-store installs have no public sign-up: staff join through the link they were
    // mailed. Knowing an invited address is not enough, and every refusal reads the same.
    if (ctx.path === '/sign-up/email' && config.deploymentMode === 'single') {
      const email = stringField(ctx.body, 'email');
      const invitationId = stringField(ctx.body, 'invitationId');
      if (!email || !invitationId || !(await store.isInvitationFor(invitationId, email))) {
        throw forbidden('SIGN_UP_REQUIRES_INVITATION', 'Sign-up is by invitation only.');
      }
      return;
    }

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
      case '/two-factor/verify-totp':
      case '/two-factor/verify-backup-code':
      case '/two-factor/disable':
      case '/two-factor/generate-backup-codes': {
        const current = await getSessionFromCtx(ctx);
        let userId = current?.user.id;
        if (!userId) {
          // The sign-in challenge: the signed cookie names a pending verification row.
          const cookie = ctx.context.createAuthCookie('two_factor');
          const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
          if (identifier) {
            userId = (await ctx.context.internalAdapter.findVerificationValue(identifier))?.value;
          }
        }
        const enrolling =
          current !== null &&
          (current?.user as { twoFactorEnabled?: boolean } | undefined)?.twoFactorEnabled !== true;
        return {
          context: {
            // No "trust this device" (the code is asked at every sign-in), and a recovery code
            // is never spent without finishing the sign-in.
            body: { ...(ctx.body as object), trustDevice: false, disableSession: false },
            context: {
              ...(userId ? { sfTwoFactor: { userId, enrolling } } : {}),
            } satisfies Noted,
          },
        };
      }
      case '/organization/list-user-invitations':
        // The invitation id is the proof that someone holds the mail. This would hand it to
        // anyone who registered the invited address (hosted installs have open sign-up).
        throw forbidden('NOT_ALLOWED', 'Open the link in your invitation email.');
      case '/sign-in/email': {
        const email = stringField(ctx.body, 'email');
        if (!email) return;
        const cookie = await ctx.getSignedCookie(STAFF_DEVICE_COOKIE, ctx.context.secret);
        const result = await consumeSignInAttempt(store, {
          email,
          ip: currentRequestContext()?.ip ?? 'unknown',
          device: deviceOf(cookie, email),
        });
        if (!result.allowed) {
          // Not awaited: the time taken must not tell a known account from an unknown one.
          if (result.firstRefusal) void store.auditAccount(email, 'staff.sign_in_locked');
          throw new APIError(
            'TOO_MANY_REQUESTS',
            { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
            { 'Retry-After': String(result.retryAfterSeconds) },
          );
        }
        return;
      }
      case '/reset-password': {
        const token = stringField(ctx.body, 'token') || stringField(ctx.query, 'token');
        const email = token ? await store.emailOfResetToken(token) : undefined;
        if (!email) return;
        return { context: { context: { sfResetEmail: email } satisfies Noted } };
      }
      case '/organization/invite-member': {
        // Better Auth resends or replaces a pending invitation before our hooks run, without
        // checking its role: only someone who could have created it may touch it.
        const current = await getSessionFromCtx(ctx);
        if (!current) return; // Better Auth answers 401.
        const tenantId =
          stringField(ctx.body, 'organizationId') || current.session.activeOrganizationId;
        const email = stringField(ctx.body, 'email');
        if (!tenantId || !email) return;
        const actor = await store.membership(current.user.id, tenantId);
        if (!actor || !mayInvite(actor.role)) return; // Better Auth refuses.
        const pending = await store.pendingInvitations(email, tenantId);
        if (pending.length === 0) return;
        const requestedRole = (ctx.body as Record<string, unknown>).role;
        for (const role of [...pending.map((p) => p.role), requestedRole]) {
          const result = checkInvitation(actor.role, role);
          if (!result.allowed) {
            await refuse(tenantId, current.user.id, result, {
              operation: 'reinvite',
              invitationIds: pending.map((p) => p.id),
            });
          }
        }
        const sfPrior = {
          tenantId,
          actorUserId: current.user.id,
          ids: pending.map((p) => p.id),
          resend: (ctx.body as Record<string, unknown>).resend === true,
        };
        return { context: { context: { sfPrior } satisfies Noted } };
      }
      case '/change-password':
        // A password change always signs out every other session (authentication.md).
        return { context: { body: { ...(ctx.body as object), revokeOtherSessions: true } } };
      case '/organization/update-member-role':
      case '/organization/remove-member': {
        const current = await getSessionFromCtx(ctx);
        if (!current) return; // Better Auth answers 401.
        // The organization hooks below have no request: they read the actor from here.
        const request = currentRequestContext();
        if (request) request.userId = current.user.id;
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

  const afterHook = createAuthMiddleware(async (ctx) => {
    const { returned } = ctx.context;
    const failed = isAPIError(returned);
    const noted = ctx.context as Noted;

    const rememberDevice = (email: string) =>
      ctx.setSignedCookie(STAFF_DEVICE_COOKIE, newDeviceValue(email), ctx.context.secret, {
        ...cookieAttributes,
        maxAge: STAFF_DEVICE_SECONDS,
      });

    const second = noted.sfTwoFactor;
    if (second && ctx.path.startsWith('/two-factor/')) {
      await auditTwoFactor(ctx.path, second, failed ? (returned.body?.code ?? 'FAILED') : null);
      if (!failed && second.enrolling && ctx.path === '/two-factor/verify-totp') {
        // Sessions opened with the password alone end here.
        const keep = ctx.context.newSession?.session.token;
        for (const other of await ctx.context.internalAdapter.listSessions(second.userId)) {
          if (keep && other.token !== keep) {
            await ctx.context.internalAdapter.deleteSession(other.token);
          }
        }
      }
      return;
    }

    switch (ctx.path) {
      case '/sign-in/email': {
        const email = stringField(ctx.body, 'email');
        if (!email) return;
        if (!failed) await rememberDevice(email);
        // Not awaited, for the same reason as the lockout above.
        else void store.auditAccount(email, 'staff.sign_in_failed', { code: returned.body?.code });
        return;
      }
      case '/reset-password':
        if (!failed && noted.sfResetEmail) await rememberDevice(noted.sfResetEmail);
        return;
      case '/organization/invite-member': {
        const prior = noted.sfPrior;
        if (!prior) return;
        const resent = prior.resend && !failed;
        // A refused request may still have canceled the old invitation: look, do not assume.
        const ids = resent ? prior.ids.slice(0, 1) : await store.canceledAmong(prior.ids);
        for (const id of ids) {
          await store.audit({
            tenantId: prior.tenantId,
            actorUserId: prior.actorUserId,
            action: resent ? 'staff.invitation_resent' : 'staff.invitation_canceled',
            entityType: 'invitation',
            entityId: id,
          });
        }
        return;
      }
      case '/organization/leave': {
        // Leaving runs none of the organization hooks.
        if (failed || !returned) return;
        const left = returned as {
          id: string;
          organizationId: string;
          userId: string;
          role: string;
        };
        const request = currentRequestContext();
        if (request) request.userId = left.userId;
        await store.audit({
          tenantId: left.organizationId,
          actorUserId: left.userId,
          action: 'staff.member_left',
          entityType: 'member',
          entityId: left.id,
          data: { userId: left.userId, role: left.role },
        });
        await withdrawInvitations(left.organizationId, left.userId);
        return;
      }
      default:
        return;
    }
  });

  /** One audit row per business for what happened to the account's second step. */
  async function auditTwoFactor(
    path: string,
    { userId, enrolling }: { userId: string; enrolling: boolean },
    errorCode: string | null,
  ): Promise<void> {
    let action: string | undefined;
    if (errorCode !== null) {
      action =
        errorCode === 'ACCOUNT_TEMPORARILY_LOCKED'
          ? 'staff.two_factor_locked'
          : 'staff.two_factor_failed';
    } else if (path === '/two-factor/verify-totp') {
      // A correct code at sign-in is a normal sign-in; only turning it on is recorded.
      if (enrolling) action = 'staff.two_factor_enabled';
    } else if (path === '/two-factor/verify-backup-code') {
      action = 'staff.two_factor_recovery_code_used';
    } else if (path === '/two-factor/disable') {
      action = 'staff.two_factor_disabled';
    } else if (path === '/two-factor/generate-backup-codes') {
      action = 'staff.two_factor_recovery_codes_regenerated';
    }
    if (!action) return;
    await store.auditUser(userId, action, errorCode !== null ? { code: errorCode } : {});
  }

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
        twoFactor: twoFactorTable,
      },
    }),
    // Parts of the two-factor plugin we do not offer: no codes by mail or SMS, and the secret
    // is shown once, at setup.
    disabledPaths: ['/two-factor/get-totp-uri', '/two-factor/send-otp', '/two-factor/verify-otp'],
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
        two_factor: { name: STAFF_TWO_FACTOR_COOKIE, attributes: cookieAttributes },
        trust_device: { name: '__Host-staff_trust_device', attributes: cookieAttributes },
      },
      database: { generateId: () => uuidv7() },
      // Caddy replaces X-Forwarded-For with the client address it saw.
      ipAddress: { ipAddressHeaders: ['x-forwarded-for'] },
    },
    hooks: { before: beforeHook, after: afterHook },
    databaseHooks: {
      session: {
        create: {
          // A new session opens in the user's business when they belong to exactly one, so the
          // dashboard works straight after sign-in. Several businesses: they pick one with
          // organization/set-active. None: the session has no business, as before.
          before: async (newSession) => {
            if (newSession.activeOrganizationId) return;
            const businessId = await store.onlyBusinessOf(newSession.userId);
            if (!businessId) return;
            return { data: { ...newSession, activeOrganizationId: businessId } };
          },
        },
      },
    },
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
            url: `${adminOrigin}/admin/accept-invitation/${data.id}`,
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
          beforeAcceptInvitation: async ({ invitation: inv, user: u }) => {
            // The hooks that cancel invitations are the first line; this holds however the
            // inviter lost their authority.
            const inviter = await store.membership(inv.inviterId, inv.organizationId);
            const valid =
              inviter && mayInvite(inviter.role) && checkInvitation(inviter.role, inv.role).allowed;
            if (!valid) {
              await store.audit({
                tenantId: inv.organizationId,
                actorUserId: u.id,
                action: 'staff.privilege_refused',
                entityType: 'invitation',
                entityId: inv.id,
                data: { operation: 'accept', reason: 'INVITATION_NO_LONGER_VALID' },
              });
              throw forbidden(
                'INVITATION_NO_LONGER_VALID',
                'This invitation is no longer valid. Ask the business for a new one.',
              );
            }
          },
          afterAcceptInvitation: async ({ invitation: inv, member: m, user: u }) =>
            store.audit({
              tenantId: inv.organizationId,
              actorUserId: u.id,
              action: 'staff.invitation_accepted',
              entityType: 'member',
              entityId: m.id,
              data: { invitationId: inv.id, role: m.role },
            }),
          afterRemoveMember: async ({ member: m }) => {
            await store.audit({
              tenantId: m.organizationId,
              actorUserId: currentRequestContext()?.userId,
              action: 'staff.member_removed',
              entityType: 'member',
              entityId: m.id,
              data: { userId: m.userId, role: m.role },
            });
            await withdrawInvitations(m.organizationId, m.userId);
          },
          afterUpdateMemberRole: async ({ member: m, previousRole }) => {
            await store.audit({
              tenantId: m.organizationId,
              actorUserId: currentRequestContext()?.userId,
              action: 'staff.member_role_changed',
              entityType: 'member',
              entityId: m.id,
              data: { userId: m.userId, from: previousRole, to: m.role },
            });
            if (m.role !== previousRole) await withdrawInvitations(m.organizationId, m.userId);
          },
          afterUpdateOrganization: async ({ organization: org, member: m, user: u }) => {
            if (!org) return;
            await store.audit({
              tenantId: m.organizationId,
              actorUserId: u.id,
              action: 'business.updated',
              entityType: 'organization',
              entityId: m.organizationId,
              data: { name: org.name, slug: org.slug },
            });
          },
        },
      }),
      // Optional authenticator-app codes with single-use recovery codes. Secrets and recovery
      // codes are encrypted with BETTER_AUTH_SECRET.
      twoFactor({
        issuer: 'Storeforge',
        accountLockout: { enabled: true, ...TWO_FACTOR_LOCKOUT },
      }),
      // Bearer tokens for the staff mobile app on the cookie-less api host; signed tokens only.
      bearer({ requireSignature: true }),
    ],
  });
}

export type StaffAuth = ReturnType<typeof createStaffAuth>;
