import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  STAFF_ROLES,
  STAFF_ROLE_RANK,
  type Permission,
  type StaffRole,
} from '@storeforge/contracts';
import { createAccessControl } from 'better-auth/plugins/access';

/**
 * Better Auth's access-control statement: its own organization resources (which its
 * organization endpoints check) plus ours, built from the permission list in
 * @storeforge/contracts. `team:manage` maps to Better Auth's member and invitation rights.
 */
function ourStatement(): Record<string, string[]> {
  const statement: Record<string, string[]> = {};
  for (const permission of PERMISSIONS) {
    const [resource, action] = permission.split(':') as [string, string];
    (statement[resource] ??= []).push(action);
  }
  return statement;
}

const betterAuthResources = {
  organization: ['update', 'delete'],
  member: ['create', 'update', 'delete'],
  invitation: ['create', 'cancel'],
} as const;

export const accessControl = createAccessControl({ ...betterAuthResources, ...ourStatement() });

function roleStatements(role: StaffRole): Record<string, string[]> {
  const statements: Record<string, string[]> = {};
  for (const permission of ROLE_PERMISSIONS[role]) {
    const [resource, action] = permission.split(':') as [string, string];
    (statements[resource] ??= []).push(action);
  }
  if (ROLE_PERMISSIONS[role].includes('team:manage')) {
    // Organization deletion is switched off (disableOrganizationDeletion), so nobody gets it.
    statements.organization = ['update'];
    statements.member = ['create', 'update', 'delete'];
    statements.invitation = ['create', 'cancel'];
  } else if (role === 'manager') {
    // Managers may invite, but only at or below their own role (see role-rules.ts).
    statements.invitation = ['create'];
  }
  return statements;
}

/** Better Auth organization roles, one per built-in role. */
export const betterAuthRoles = Object.fromEntries(
  STAFF_ROLES.map((role) => [role, accessControl.newRole(roleStatements(role))]),
);

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (STAFF_ROLES as readonly string[]).includes(value);
}

/** The one permission check for our own routes. Unknown roles have no permissions. */
export function roleHasPermissions(role: string, required: readonly Permission[]): boolean {
  if (!isStaffRole(role)) return false;
  const granted = ROLE_PERMISSIONS[role];
  return required.every((p) => granted.includes(p));
}

export function permissionsOf(role: string): Permission[] {
  return isStaffRole(role) ? [...ROLE_PERMISSIONS[role]] : [];
}

export function rankOf(role: string): number {
  return isStaffRole(role) ? STAFF_ROLE_RANK[role] : 0;
}
