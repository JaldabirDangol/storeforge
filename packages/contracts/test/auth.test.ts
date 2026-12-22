import { describe, expect, it } from 'vitest';
import {
  InviteStaffRequest,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  STAFF_ROLES,
  STAFF_ROLE_RANK,
  StaffMe,
  StaffSignUpRequest,
} from '../src/index.js';

describe('role to permission map', () => {
  it('gives the owner everything and the admin all but billing', () => {
    expect([...ROLE_PERMISSIONS.owner].sort()).toEqual([...PERMISSIONS].sort());
    expect(ROLE_PERMISSIONS.admin).not.toContain('billing:manage');
    expect(ROLE_PERMISSIONS.admin).toHaveLength(PERMISSIONS.length - 1);
  });

  it('keeps team, settings and billing away from managers and staff', () => {
    for (const role of ['manager', 'staff'] as const) {
      for (const p of ['team:manage', 'settings:manage', 'billing:manage'] as const) {
        expect(ROLE_PERMISSIONS[role]).not.toContain(p);
      }
    }
    expect([...ROLE_PERMISSIONS.staff].sort()).toEqual([
      'inventory:adjust',
      'orders:fulfil',
      'orders:read',
      'support:handle',
    ]);
  });

  it('never gives a lower role a permission a higher role lacks', () => {
    for (const lower of STAFF_ROLES) {
      for (const higher of STAFF_ROLES) {
        if (STAFF_ROLE_RANK[higher] <= STAFF_ROLE_RANK[lower]) continue;
        for (const p of ROLE_PERMISSIONS[lower]) expect(ROLE_PERMISSIONS[higher]).toContain(p);
      }
    }
  });
});

describe('auth request contracts', () => {
  it('requires a 10 character password on sign-up and rejects unknown fields', () => {
    const ok = { name: 'Asha', email: 'asha@example.com', password: 'long enough 1' };
    expect(StaffSignUpRequest.safeParse(ok).success).toBe(true);
    expect(StaffSignUpRequest.safeParse({ ...ok, password: 'short' }).success).toBe(false);
    expect(StaffSignUpRequest.safeParse({ ...ok, role: 'owner' }).success).toBe(false);
  });

  it('never lets an invitation name the owner role', () => {
    expect(InviteStaffRequest.safeParse({ email: 'a@b.co', role: 'staff' }).success).toBe(true);
    expect(InviteStaffRequest.safeParse({ email: 'a@b.co', role: 'owner' }).success).toBe(false);
  });

  it('describes /admin/me with or without an active business', () => {
    const user = {
      id: '0193f9a0-0000-7000-8000-000000000001',
      email: 'a@b.co',
      name: 'A',
      emailVerified: true,
    };
    expect(
      StaffMe.safeParse({
        user,
        business: null,
        role: null,
        permissions: [],
        twoFactor: { enabled: false, required: false },
      }).success,
    ).toBe(true);
    expect(
      StaffMe.safeParse({
        user,
        business: { id: user.id, name: 'Shop', slug: 'shop', currency: 'NPR' },
        role: 'staff',
        permissions: ['orders:read'],
        twoFactor: { enabled: true, required: true },
      }).success,
    ).toBe(true);
  });
});
