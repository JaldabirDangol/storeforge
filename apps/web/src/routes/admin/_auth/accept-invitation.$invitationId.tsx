import { createFileRoute } from '@tanstack/react-router';
import { AcceptInvitation, type InvitationView } from '../../../features/auth/accept-invitation';
import { loadStaffSession } from '../../../features/auth/session';
import { getInvitation } from '../../../server/staff-auth';

export const Route = createFileRoute('/admin/_auth/accept-invitation/$invitationId')({
  loader: async ({ params }): Promise<InvitationView> => {
    const session = await loadStaffSession();
    if (!session.ok) throw new Error(`session check failed: ${session.code}`);
    if (!session.data) return { kind: 'signed-out' };
    const invitation = await getInvitation({ data: { id: params.invitationId } });
    return invitation.ok
      ? { kind: 'loaded', session: session.data, invitation: invitation.data }
      : { kind: 'failed', session: session.data, failure: invitation };
  },
  head: () => ({ meta: [{ title: 'Accept invitation · StoreForge' }] }),
  component: AcceptInvitationPage,
});

function AcceptInvitationPage() {
  const view = Route.useLoaderData();
  const { invitationId } = Route.useParams();
  return (
    <AcceptInvitation
      view={view}
      invitationId={invitationId}
      returnTo={`/admin/accept-invitation/${encodeURIComponent(invitationId)}`}
    />
  );
}
