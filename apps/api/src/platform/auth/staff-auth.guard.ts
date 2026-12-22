import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Permission } from '@storeforge/contracts';
import { fromNodeHeaders } from 'better-auth/node';
import { ProblemException } from '../http/problem.exception.js';
import { setRequestTenant } from '../http/request-context.js';
import { isStaffRole, roleHasPermissions } from './access-control.js';
import type { StaffAuth } from './better-auth.js';
import { PUBLIC_ROUTE, REQUIRED_PERMISSIONS, type StaffRequest } from './decorators.js';
import { STAFF_AUTH, STAFF_STORE } from './tokens.js';
import type { StaffStore } from './staff-store.js';

const unauthenticated = () =>
  new ProblemException({
    status: 401,
    code: 'UNAUTHENTICATED',
    title: 'Sign-in required',
    detail: 'This request needs a staff session.',
  });

const forbidden = (code: string, detail: string) =>
  new ProblemException({ status: 403, code, title: 'Forbidden', detail });

/**
 * Global, deny by default (security-tests.md: a route with no permission and no `@Public()`
 * must not be reachable anonymously).
 *
 * 1. `@Public()` routes pass without touching the database.
 * 2. Everything else needs a Better Auth session: the `__Host-staff_session` cookie or a signed
 *    bearer token. No session: 401.
 * 3. `@RequirePermission(...)` routes also need an active business the user is still a member of
 *    (403 otherwise, also right after removal) and a role that holds every listed permission
 *    (403). The membership is read on every request, so a removal takes effect at once.
 *
 * Object-level checks are not here: a lookup by id runs inside TenantDb, where RLS hides other
 * businesses' rows and the handler answers 404.
 */
@Injectable()
export class StaffAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(STAFF_AUTH) private readonly auth: StaffAuth,
    @Inject(STAFF_STORE) private readonly store: StaffStore,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;

    const req = context.switchToHttp().getRequest<StaffRequest>();
    const current = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!current) throw unauthenticated();
    req.staff = {
      userId: current.user.id,
      email: current.user.email,
      name: current.user.name,
      emailVerified: current.user.emailVerified,
      twoFactorEnabled:
        (current.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled === true,
      sessionId: current.session.id,
      activeBusinessId: current.session.activeOrganizationId ?? null,
    };

    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    if (!required) return true;

    const businessId = req.staff.activeBusinessId;
    if (!businessId) {
      throw forbidden('NO_ACTIVE_BUSINESS', 'Choose a business first.');
    }
    const membership = await this.store.membership(req.staff.userId, businessId);
    if (!membership || !isStaffRole(membership.role)) {
      throw forbidden('NOT_A_MEMBER', 'You are not a member of this business.');
    }
    if (!roleHasPermissions(membership.role, required)) {
      throw forbidden('PERMISSION_DENIED', 'Your role does not allow this action.');
    }
    // A business that requires two-factor lets a member without it do nothing but set it up
    // (the sign-in security calls are Better Auth's, and /admin/me has no permission).
    if (!req.staff.twoFactorEnabled && (await this.store.requiresTwoFactor(businessId))) {
      throw forbidden(
        'TWO_FACTOR_REQUIRED',
        'This business requires two-factor sign-in. Set it up under Sign-in security.',
      );
    }
    req.tenant = {
      tenantId: businessId,
      userId: req.staff.userId,
      memberId: membership.memberId,
      role: membership.role,
    };
    // Logs, and @Idempotent() routes (which store keys per tenant), read the tenant from here.
    setRequestTenant(req, businessId, req.staff.userId);
    return true;
  }
}
