import {
  Badge,
  Banner,
  Button,
  ConfirmDialog,
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableState,
  useToast,
} from '@storeforge/ui';
import { useMemo, useState } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { shortDate } from '../catalog/status';
import { useResource } from '../catalog/use-resource';
import { browserTeamApi, type Member, type TeamApi, type TeamInvitation } from './api';
import { ROLE_LABEL, grantableRoles, outranks } from './roles';
import { InviteDialog, RoleDialog } from './team-dialogs';

type Open =
  | { kind: 'invite' }
  | { kind: 'role'; member: Member }
  | { kind: 'remove'; member: Member }
  | { kind: 'cancel'; invitation: TeamInvitation }
  | null;

/** Who works in the dashboard: members, pending invitations, and what you may do to each. */
export function TeamPage({ api: injected }: { api?: TeamApi }) {
  const api = useMemo(() => injected ?? browserTeamApi(), [injected]);
  const toast = useToast();
  const me = useResource(() => api.me(), 'me');
  const members = useResource(() => api.members(), 'members');
  const invitations = useResource(() => api.invitations(), 'invitations');
  const [open, setOpen] = useState<Open>(null);
  const [resending, setResending] = useState<string | null>(null);

  const myRole = me.state.status === 'ready' ? me.state.data.role : null;
  const myId = me.state.status === 'ready' ? me.state.data.user?.id : undefined;
  const allowed = me.state.status === 'ready' && me.state.data.permissions.includes('team:manage');
  const roles = myRole ? grantableRoles(myRole) : [];

  const header = (
    <PageHeader
      title="Team"
      description="The people who can sign in to this dashboard, and what each may do."
      actions={
        allowed ? (
          <Button variant="primary" onClick={() => setOpen({ kind: 'invite' })}>
            Invite
          </Button>
        ) : null
      }
    />
  );

  if (me.state.status === 'ready' && !allowed) {
    return (
      <>
        {header}
        <Banner tone="info" title="Team is not available to your role">
          Ask the store owner for the Admin role if you need to manage who works here.
        </Banner>
      </>
    );
  }

  const done = (title: string) => {
    setOpen(null);
    toast.show({ tone: 'success', title });
    void members.reload();
    void invitations.reload();
  };

  /** Runs a confirmed action; throwing keeps the confirmation open with the error. */
  async function confirmed(
    run: () => ReturnType<TeamApi['remove']>,
    success: string,
    problem: string,
  ) {
    const result = await run();
    if (!result.ok) {
      toast.show({ tone: 'error', title: problem, description: result.message });
      void members.reload();
      void invitations.reload();
      throw new Error(result.code);
    }
    done(success);
  }

  async function resend(invitation: TeamInvitation) {
    if (invitation.role === 'owner') return;
    setResending(invitation.id);
    const result = await api.invite(invitation.email, invitation.role, true);
    setResending(null);
    if (result.ok) return done(`Invitation sent again to ${invitation.email}`);
    toast.show({ tone: 'error', title: 'Could not resend', description: result.message });
  }

  const pending =
    invitations.state.status === 'ready'
      ? invitations.state.data.filter((i) => i.status === 'pending')
      : [];

  return (
    <>
      {header}
      <Table caption="Members" busy={members.state.status === 'loading'}>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Name</TableHeaderCell>
            <TableHeaderCell>Email</TableHeaderCell>
            <TableHeaderCell>Role</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {members.state.status === 'loading' ? <TableState columns={4} state="loading" /> : null}
          {members.state.status === 'error' ? (
            <TableState columns={4} state="error">
              <ErrorMessage error={members.state.error} what="the team" />
              <Button onClick={members.retry}>Try again</Button>
            </TableState>
          ) : null}
          {members.state.status === 'ready'
            ? members.state.data.map((m) => (
                <TableRow key={m.id} className="h-12">
                  <TableCell className="font-medium">
                    {m.user.name}
                    {m.userId === myId ? (
                      <span className="font-normal text-text-muted"> (you)</span>
                    ) : null}
                  </TableCell>
                  <TableCell>{m.user.email}</TableCell>
                  <TableCell>
                    <Badge tone={m.role === 'owner' ? 'accent' : 'neutral'}>
                      {ROLE_LABEL[m.role]}
                    </Badge>
                  </TableCell>
                  <TableCell align="right">
                    {allowed && myRole && m.userId !== myId && outranks(myRole, m.role) ? (
                      <span className="inline-flex flex-wrap justify-end gap-1">
                        <Button
                          variant="quiet"
                          onClick={() => setOpen({ kind: 'role', member: m })}
                        >
                          Change role<span className="sr-only"> of {m.user.name}</span>
                        </Button>
                        <Button
                          variant="quiet"
                          onClick={() => setOpen({ kind: 'remove', member: m })}
                        >
                          Remove<span className="sr-only"> {m.user.name}</span>
                        </Button>
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))
            : null}
        </TableBody>
      </Table>

      <h2 className="mb-2 mt-6 text-lg font-semibold">Pending invitations</h2>
      <Table caption="Pending invitations" busy={invitations.state.status === 'loading'}>
        <TableHead>
          <TableRow>
            <TableHeaderCell>Email</TableHeaderCell>
            <TableHeaderCell>Role</TableHeaderCell>
            <TableHeaderCell>Expires</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">Actions</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {invitations.state.status === 'loading' ? (
            <TableState columns={4} state="loading" />
          ) : null}
          {invitations.state.status === 'error' ? (
            <TableState columns={4} state="error">
              <ErrorMessage error={invitations.state.error} what="invitations" />
              <Button onClick={invitations.retry}>Try again</Button>
            </TableState>
          ) : null}
          {invitations.state.status === 'ready' && pending.length === 0 ? (
            <TableState columns={4} state="empty">
              No invitations are waiting.
            </TableState>
          ) : null}
          {pending.map((i) => (
            <TableRow key={i.id} className="h-12">
              <TableCell className="font-medium">{i.email}</TableCell>
              <TableCell>{ROLE_LABEL[i.role]}</TableCell>
              <TableCell className="text-text-secondary">
                {new Date(i.expiresAt) <= new Date() ? (
                  <Badge tone="neutral">Expired</Badge>
                ) : (
                  shortDate(i.expiresAt)
                )}
              </TableCell>
              <TableCell align="right">
                {allowed && i.role !== 'owner' && roles.includes(i.role) ? (
                  <span className="inline-flex flex-wrap justify-end gap-1">
                    <Button
                      variant="quiet"
                      loading={resending === i.id}
                      onClick={() => void resend(i)}
                    >
                      Resend<span className="sr-only"> invitation to {i.email}</span>
                    </Button>
                    <Button
                      variant="quiet"
                      onClick={() => setOpen({ kind: 'cancel', invitation: i })}
                    >
                      Cancel<span className="sr-only"> invitation to {i.email}</span>
                    </Button>
                  </span>
                ) : null}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {open?.kind === 'invite' ? (
        <InviteDialog
          api={api}
          roles={roles}
          onClose={() => setOpen(null)}
          onDone={(email) => done(`Invitation sent to ${email}`)}
        />
      ) : null}
      {open?.kind === 'role' ? (
        <RoleDialog
          api={api}
          member={open.member}
          roles={roles}
          onClose={() => setOpen(null)}
          onDone={() => done(`Role of ${open.member.user.name} changed`)}
        />
      ) : null}
      <ConfirmDialog
        open={open?.kind === 'remove'}
        onOpenChange={(next) => !next && setOpen(null)}
        title={open?.kind === 'remove' ? `Remove ${open.member.user.name}?` : ''}
        description="They can no longer use this dashboard, from their next action. Invitations they sent are cancelled."
        confirmLabel="Remove member"
        cancelLabel="Keep member"
        onConfirm={async () => {
          if (open?.kind !== 'remove') return;
          const { member } = open;
          await confirmed(
            () => api.remove(member.id),
            `${member.user.name} was removed`,
            `Could not remove ${member.user.name}`,
          );
        }}
      />
      <ConfirmDialog
        open={open?.kind === 'cancel'}
        onOpenChange={(next) => !next && setOpen(null)}
        title={open?.kind === 'cancel' ? `Cancel the invitation to ${open.invitation.email}?` : ''}
        description="The link in their email stops working. You can invite them again."
        confirmLabel="Cancel invitation"
        cancelLabel="Keep invitation"
        onConfirm={async () => {
          if (open?.kind !== 'cancel') return;
          const { invitation } = open;
          await confirmed(
            () => api.cancelInvitation(invitation.id),
            'Invitation cancelled',
            'Could not cancel the invitation',
          );
        }}
      />
    </>
  );
}
