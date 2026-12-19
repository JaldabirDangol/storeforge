import { ToastProvider, TooltipProvider } from '@storeforge/ui';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { fail, me, ok } from '../catalog/test-utils';
import { callOrganization, type Member, type TeamApi, type TeamInvitation } from './api';
import { TeamPage } from './team-page';

afterEach(cleanup);

const member = (name: string, role: Member['role'], userId: string): Member => ({
  id: `member-${userId}`,
  userId,
  role,
  user: { name, email: `${name.toLowerCase()}@shop.test` },
});

const invitation: TeamInvitation = {
  id: 'inv-1',
  email: 'new@shop.test',
  role: 'staff',
  status: 'pending',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

function fakeApi(role: Member['role'] = 'admin') {
  const mine = me(role === 'manager' || role === 'staff' ? [] : ['team:manage']);
  const user = { id: 'u-me', email: 'me@shop.test', name: 'Me', emailVerified: true };
  const session = { ...mine, role, user };
  return {
    me: vi.fn(async () => ok(session)),
    members: vi.fn(async () =>
      ok([
        member('Owner', 'owner', 'u-owner'),
        member('Me', role, user.id),
        member('Sam', 'staff', 'u-sam'),
      ]),
    ),
    invitations: vi.fn(async () => ok([invitation])),
    invite: vi.fn(async () => ok(null)),
    cancelInvitation: vi.fn(async () => ok(null)),
    changeRole: vi.fn(async () => ok(null)),
    remove: vi.fn(async () => ok(null)),
  } satisfies TeamApi;
}

const show = (api: TeamApi) =>
  render(
    <TestRouter
      path="/admin/team"
      ui={
        <TooltipProvider>
          <ToastProvider>
            <TeamPage api={api} />
          </ToastProvider>
        </TooltipProvider>
      }
    />,
  );

describe('TeamPage', () => {
  it('offers actions only on members below your own role', async () => {
    show(fakeApi());
    expect(await screen.findByRole('button', { name: /Remove ?Sam/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Remove ?Owner/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove ?Me$/ })).toBeNull();
  });

  it('invites with a role at or below your own, never owner', async () => {
    const api = fakeApi();
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite' }));
    const select = screen.getByRole('combobox', { name: /Role/ });
    expect([...select.querySelectorAll('option')].map((o) => o.value)).toEqual([
      'staff',
      'manager',
      'admin',
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(api.invite).not.toHaveBeenCalled();
    await userEvent.type(screen.getByRole('textbox', { name: /Email/ }), 'a@b.test');
    await userEvent.selectOptions(select, 'manager');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(api.invite).toHaveBeenCalledWith('a@b.test', 'manager');
  });

  it('shows why the api refused an invitation', async () => {
    const api = fakeApi();
    api.invite.mockResolvedValue(fail(400, 'ALREADY', 'Already a member.', {}) as never);
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite' }));
    await userEvent.type(screen.getByRole('textbox', { name: /Email/ }), 'sam@shop.test');
    await userEvent.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByText('Already a member.')).toBeTruthy();
  });

  it('changes a role, removes a member, resends and cancels an invitation', async () => {
    const api = fakeApi();
    show(api);
    await userEvent.click(await screen.findByRole('button', { name: /Change role ?of Sam/ }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Role/ }), 'manager');
    await userEvent.click(screen.getByRole('button', { name: 'Save role' }));
    expect(api.changeRole).toHaveBeenCalledWith('member-u-sam', 'manager');

    await userEvent.click(await screen.findByRole('button', { name: /Remove ?Sam/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove member' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledWith('member-u-sam'));

    await userEvent.click(
      await screen.findByRole('button', { name: /Resend ?invitation to new@shop.test/ }),
    );
    expect(api.invite).toHaveBeenCalledWith('new@shop.test', 'staff', true);

    await userEvent.click(
      screen.getByRole('button', { name: /Cancel ?invitation to new@shop.test/ }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel invitation' }));
    await waitFor(() => expect(api.cancelInvitation).toHaveBeenCalledWith('inv-1'));
  });

  it('tells a manager the screen is not theirs', async () => {
    show(fakeApi('manager'));
    expect(await screen.findByText('Team is not available to your role')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Invite' })).toBeNull();
  });
});

describe('callOrganization', () => {
  it("keeps the api's message for a refusal but not for a server error", async () => {
    const answer = (status: number) =>
      (async () =>
        new Response(JSON.stringify({ code: 'X', message: 'detail' }), { status })) as typeof fetch;
    const refused = await callOrganization('invite-member', {}, answer(403));
    expect(refused).toMatchObject({ ok: false, code: 'X', message: 'detail' });
    const broken = await callOrganization('invite-member', {}, answer(500));
    expect(broken.ok ? '' : broken.message).not.toContain('detail');
  });
});
