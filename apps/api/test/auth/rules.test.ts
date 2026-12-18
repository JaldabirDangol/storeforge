/** Unit tests: rank rules, the permission map as the guard sees it, and the password helper. */
import { describe, expect, it } from 'vitest';
import { permissionsOf, roleHasPermissions } from '../../src/platform/auth/index.js';
import { hashPassword, verifyPassword } from '../../src/platform/auth/password.js';
import {
  checkInvitation,
  checkRemoval,
  checkRoleChange,
} from '../../src/platform/auth/role-rules.js';
import { slugify } from '../../src/platform/auth/first-owner.js';

const m = (memberId: string, role: string) => ({ memberId, role });

describe('checkInvitation', () => {
  it('allows roles at or below the inviter and never the owner role', () => {
    expect(checkInvitation('manager', 'staff')).toEqual({ allowed: true });
    expect(checkInvitation('manager', 'manager')).toEqual({ allowed: true });
    expect(checkInvitation('manager', 'admin')).toEqual({
      allowed: false,
      reason: 'ROLE_ABOVE_ACTOR',
    });
    expect(checkInvitation('owner', 'owner')).toMatchObject({ reason: 'OWNER_ROLE_NOT_GRANTABLE' });
    expect(checkInvitation('owner', 'staff,admin')).toMatchObject({ reason: 'UNKNOWN_ROLE' });
    expect(checkInvitation('', 'staff')).toMatchObject({ reason: 'ROLE_ABOVE_ACTOR' });
  });
});

describe('checkRoleChange', () => {
  it('needs the actor to outrank the target and the new role', () => {
    expect(checkRoleChange(m('a', 'admin'), m('s', 'staff'), 'admin')).toEqual({ allowed: true });
    expect(checkRoleChange(m('a', 'admin'), m('b', 'admin'), 'staff')).toMatchObject({
      reason: 'TARGET_NOT_OUTRANKED',
    });
    expect(checkRoleChange(m('m', 'manager'), m('s', 'staff'), 'admin')).toMatchObject({
      reason: 'ROLE_ABOVE_ACTOR',
    });
    expect(checkRoleChange(m('a', 'admin'), m('a', 'admin'), 'staff')).toMatchObject({
      reason: 'CANNOT_CHANGE_OWN_ROLE',
    });
    expect(checkRoleChange(m('o', 'owner'), m('a', 'admin'), 'owner')).toMatchObject({
      reason: 'OWNER_ROLE_NOT_GRANTABLE',
    });
    expect(checkRoleChange(m('o', 'owner'), m('a', 'admin'), ['staff'])).toMatchObject({
      reason: 'UNKNOWN_ROLE',
    });
  });
});

describe('checkRemoval', () => {
  it('needs the actor to outrank the target', () => {
    expect(checkRemoval(m('o', 'owner'), m('a', 'admin'))).toEqual({ allowed: true });
    expect(checkRemoval(m('a', 'admin'), m('o', 'owner'))).toMatchObject({ allowed: false });
    expect(checkRemoval(m('a', 'admin'), m('b', 'admin'))).toMatchObject({ allowed: false });
  });
});

describe('roleHasPermissions', () => {
  it('follows the contracts map and gives unknown roles nothing', () => {
    expect(roleHasPermissions('staff', ['orders:read', 'orders:fulfil'])).toBe(true);
    expect(roleHasPermissions('staff', ['orders:refund'])).toBe(false);
    expect(roleHasPermissions('manager', ['orders:refund', 'payments:confirm'])).toBe(true);
    expect(roleHasPermissions('manager', ['team:manage'])).toBe(false);
    expect(roleHasPermissions('admin', ['billing:manage'])).toBe(false);
    expect(roleHasPermissions('owner', ['billing:manage'])).toBe(true);
    expect(roleHasPermissions('superuser', ['orders:read'])).toBe(false);
    expect(permissionsOf('owner,admin')).toEqual([]);
  });
});

describe('SEC-AUTH-01 password hashing', () => {
  it('stores Argon2id at the OWASP floor and refuses a wrong password', async () => {
    const hash = await hashPassword('correct horse battery 9');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword({ hash, password: 'correct horse battery 9' })).toBe(true);
    expect(await verifyPassword({ hash, password: 'correct horse battery 8' })).toBe(false);
    expect(await verifyPassword({ hash: 'not-a-hash', password: 'x' })).toBe(false);
  });
});

describe('slugify', () => {
  it('makes a URL-safe slug', () => {
    expect(slugify('  Ram & Sita Kirana  ')).toBe('ram-sita-kirana');
    expect(slugify('नमस्ते')).toBe('store');
  });
});
