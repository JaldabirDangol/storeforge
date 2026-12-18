import { isStaffRole, rankOf } from './access-control.js';

/**
 * Privilege rules Better Auth does not enforce on its own (Phase 0 Issue 4, finding 1;
 * SEC-PRIV-01 to SEC-PRIV-03). Pure functions: the auth hooks feed them the roles they read.
 *
 * - Nobody grants a role above their own.
 * - The owner role is never granted through an invitation or a role change; it comes only from
 *   the first-owner setup (and later an ownership transfer).
 * - To change or remove a member you must outrank them, so an admin cannot demote or remove
 *   another admin or the owner, and nobody changes their own role.
 */
export type RoleRuleRefusal =
  | 'UNKNOWN_ROLE'
  | 'OWNER_ROLE_NOT_GRANTABLE'
  | 'ROLE_ABOVE_ACTOR'
  | 'TARGET_NOT_OUTRANKED'
  | 'CANNOT_CHANGE_OWN_ROLE';

export type RoleRuleResult = { allowed: true } | { allowed: false; reason: RoleRuleRefusal };

const allow: RoleRuleResult = { allowed: true };
const refuse = (reason: RoleRuleRefusal): RoleRuleResult => ({ allowed: false, reason });

/** A role value from a request: exactly one built-in role, no lists. */
export function parseSingleRole(value: unknown): string | undefined {
  return isStaffRole(value) ? value : undefined;
}

export function checkInvitation(inviterRole: string, invitedRole: unknown): RoleRuleResult {
  const role = parseSingleRole(invitedRole);
  if (!role) return refuse('UNKNOWN_ROLE');
  if (role === 'owner') return refuse('OWNER_ROLE_NOT_GRANTABLE');
  if (rankOf(role) > rankOf(inviterRole)) return refuse('ROLE_ABOVE_ACTOR');
  return allow;
}

export interface MemberRef {
  memberId: string;
  role: string;
}

export function checkRoleChange(
  actor: MemberRef,
  target: MemberRef,
  newRole: unknown,
): RoleRuleResult {
  const role = parseSingleRole(newRole);
  if (!role) return refuse('UNKNOWN_ROLE');
  if (actor.memberId === target.memberId) return refuse('CANNOT_CHANGE_OWN_ROLE');
  if (role === 'owner') return refuse('OWNER_ROLE_NOT_GRANTABLE');
  if (rankOf(target.role) >= rankOf(actor.role)) return refuse('TARGET_NOT_OUTRANKED');
  if (rankOf(role) > rankOf(actor.role)) return refuse('ROLE_ABOVE_ACTOR');
  return allow;
}

export function checkRemoval(actor: MemberRef, target: MemberRef): RoleRuleResult {
  if (actor.memberId === target.memberId) return refuse('TARGET_NOT_OUTRANKED');
  if (rankOf(target.role) >= rankOf(actor.role)) return refuse('TARGET_NOT_OUTRANKED');
  return allow;
}
