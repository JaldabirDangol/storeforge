export { roleHasPermissions, permissionsOf } from './access-control.js';
export { StaffAuthCoreModule, StaffAuthModule, dashboardHostOnly } from './auth.module.js';
export { ACCOUNT_SIGN_IN_LIMIT, STAFF_DEVICE_COOKIE } from './sign-in-throttle.js';
export {
  AUTH_BASE_PATH,
  AUTH_RATE_LIMITS,
  STAFF_SESSION_COOKIE,
  STAFF_TWO_FACTOR_COOKIE,
  TWO_FACTOR_LOCKOUT,
  createStaffAuth,
  type StaffAuth,
} from './better-auth.js';
export {
  CurrentStaff,
  CurrentTenant,
  Public,
  RequirePermission,
  type StaffPrincipal,
  type TenantContextOf,
} from './decorators.js';
export {
  AUTH_MAILER,
  InMemoryAuthMailer,
  OutboxAuthMailer,
  type AuthMail,
  type AuthMailer,
} from './mailer.js';
export { FirstOwnerError, createFirstOwner, type FirstOwnerResult } from './first-owner.js';
export { StaffStore } from './staff-store.js';
export { resetTwoFactor } from './two-factor-reset.js';
export { STAFF_AUTH, STAFF_STORE } from './tokens.js';
