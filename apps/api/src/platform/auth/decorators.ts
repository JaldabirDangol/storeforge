import {
  type ExecutionContext,
  SetMetadata,
  applyDecorators,
  createParamDecorator,
} from '@nestjs/common';
import { ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Permission, StaffRole } from '@storeforge/contracts';
import type { Request } from 'express';

export const PUBLIC_ROUTE = 'storeforge:public';
export const REQUIRED_PERMISSIONS = 'storeforge:permissions';

/**
 * Marks a route that needs no staff session (health checks, later the storefront). Every other
 * route requires one: the guard is global and denies by default.
 */
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);

/**
 * The member must hold every listed permission in the session's active business. Puts the
 * tenant on the request for `@CurrentTenant()`. Removed members get 403, never 500.
 */
export const RequirePermission = (...permissions: [Permission, ...Permission[]]) =>
  applyDecorators(
    SetMetadata(REQUIRED_PERMISSIONS, permissions),
    ApiUnauthorizedResponse({ description: 'No staff session' }),
    ApiForbiddenResponse({ description: 'Missing permission or no active business' }),
  );

/** The signed-in staff user, as the guard resolved it. */
export interface StaffPrincipal {
  userId: string;
  email: string;
  name: string;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  sessionId: string;
  activeBusinessId: string | null;
}

/** The business a permission-checked request acts in. Feed it to TenantDb.run. */
export interface TenantContextOf {
  tenantId: string;
  userId: string;
  memberId: string;
  role: StaffRole;
}

export interface StaffRequest extends Request {
  staff?: StaffPrincipal;
  tenant?: TenantContextOf;
}

export const CurrentStaff = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): StaffPrincipal => {
    const staff = ctx.switchToHttp().getRequest<StaffRequest>().staff;
    if (!staff) throw new Error('CurrentStaff used on a route without a staff session');
    return staff;
  },
);

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContextOf => {
    const tenant = ctx.switchToHttp().getRequest<StaffRequest>().tenant;
    if (!tenant) throw new Error('CurrentTenant used on a route without @RequirePermission');
    return tenant;
  },
);
