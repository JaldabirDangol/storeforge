import { Controller, Get, Inject } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { StaffMe } from '@storeforge/contracts';
import { isStaffRole, permissionsOf } from './access-control.js';
import { CurrentStaff, type StaffPrincipal } from './decorators.js';
import type { StaffStore } from './staff-store.js';
import { STAFF_STORE } from './tokens.js';

@ApiTags('staff')
@Controller('admin/me')
export class StaffMeController {
  constructor(@Inject(STAFF_STORE) private readonly store: StaffStore) {}

  @Get()
  @ApiOperation({
    summary: 'The signed-in staff member, their active business, role and permissions',
  })
  @ApiResponse({ status: 200, description: 'Signed in', standardSchema: StaffMe })
  @ApiUnauthorizedResponse({ description: 'No staff session' })
  async me(@CurrentStaff() staff: StaffPrincipal): Promise<StaffMe> {
    const user = {
      id: staff.userId,
      email: staff.email,
      name: staff.name,
      emailVerified: staff.emailVerified,
    };
    const businessId = staff.activeBusinessId;
    const membership = businessId
      ? await this.store.membership(staff.userId, businessId)
      : undefined;
    const business = membership && businessId ? await this.store.business(businessId) : undefined;
    if (!membership || !business || !isStaffRole(membership.role)) {
      // No active business, or the user was removed from it: the dashboard shows the picker.
      return {
        user,
        business: null,
        role: null,
        permissions: [],
        twoFactor: { enabled: staff.twoFactorEnabled, required: false },
      };
    }
    // The currency is here, not behind settings:manage: everyone who sees or types a price needs it.
    const currency = await this.store.currency(business.id);
    const required = await this.store.requiresTwoFactor(business.id);
    return {
      user,
      business: { ...business, currency },
      role: membership.role,
      permissions: permissionsOf(membership.role),
      twoFactor: { enabled: staff.twoFactorEnabled, required },
    };
  }
}
