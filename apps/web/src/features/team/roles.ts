import { STAFF_ROLE_RANK, type StaffRole } from '@storeforge/contracts';
import type { GrantableRole } from './api';

export const ROLE_LABEL: Record<StaffRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  staff: 'Staff',
};

/** What each role that can be given may do, in the words of the store-owner guide. */
export const ROLE_HELP: Record<GrantableRole, string> = {
  admin: 'Everything except billing, including team and settings.',
  manager: 'Products, orders, payments, stock, customers and discounts.',
  staff: 'Sees orders, confirms and ships them, and adjusts stock.',
};

/** The roles someone may give: at or below their own, never owner. The api checks again. */
export function grantableRoles(actor: StaffRole): GrantableRole[] {
  return (['staff', 'manager', 'admin'] as const).filter(
    (role) => STAFF_ROLE_RANK[role] <= STAFF_ROLE_RANK[actor],
  );
}

/** Only members below your own role can be changed or removed (so never yourself). */
export function outranks(actor: StaffRole, target: StaffRole): boolean {
  return STAFF_ROLE_RANK[actor] > STAFF_ROLE_RANK[target];
}
