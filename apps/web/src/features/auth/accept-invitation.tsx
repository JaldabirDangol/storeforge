import { Badge, Banner, Button } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import {
  invitationState,
  type AuthFailure,
  type Invitation,
  type StaffSession,
} from '../../server/auth-response';
import { acceptInvitation, signOut } from '../../server/staff-auth';
import { AuthHeading } from './auth-layout';
import { FailureBanner } from './failure-banner';
import { authErrorMessage } from './messages';
import { forgetStaffSession } from './session';
import { SignInForm } from './sign-in-form';
import { SignUpForm } from './sign-up-form';

export type InvitationView =
  | { kind: 'signed-out' }
  | { kind: 'loaded'; session: StaffSession; invitation: Invitation }
  | { kind: 'failed'; session: StaffSession; failure: AuthFailure };

const roleLabel: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  staff: 'Staff',
};

/** Accept invitation: sign in or create an account first, then accept. */
export function AcceptInvitation({
  view,
  returnTo,
  invitationId,
}: {
  view: InvitationView;
  returnTo: string;
  invitationId: string;
}) {
  if (view.kind === 'signed-out') {
    return <SignedOut returnTo={returnTo} invitationId={invitationId} />;
  }
  if (view.kind === 'failed') {
    return (
      <>
        <AuthHeading title="This invitation cannot be opened" />
        <div className="flex flex-col gap-4">
          <Banner
            tone="warning"
            title={authErrorMessage(view.failure)}
            requestId={view.failure.requestId}
          >
            You are signed in as {view.session.user.email}.
          </Banner>
          <SignOutButton />
        </div>
      </>
    );
  }
  return <Invite session={view.session} invitation={view.invitation} />;
}

function SignedOut({ returnTo, invitationId }: { returnTo: string; invitationId: string }) {
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  return (
    <>
      <AuthHeading title="Join your team on StoreForge">
        {mode === 'sign-in'
          ? 'Sign in with the email address the invitation was sent to.'
          : 'Create an account with the email address the invitation was sent to.'}
      </AuthHeading>
      {mode === 'sign-in' ? (
        <SignInForm redirectTo={returnTo} />
      ) : (
        <SignUpForm returnTo={returnTo} invitationId={invitationId} />
      )}
      <p className="mt-6 text-text-secondary">
        {mode === 'sign-in' ? 'New to StoreForge? ' : 'Already have an account? '}
        <button
          type="button"
          className="font-medium text-accent hover:underline"
          onClick={() => setMode(mode === 'sign-in' ? 'sign-up' : 'sign-in')}
        >
          {mode === 'sign-in' ? 'Create an account' : 'Sign in'}
        </button>
      </p>
    </>
  );
}

function Invite({ session, invitation }: { session: StaffSession; invitation: Invitation }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const state = invitationState(invitation);
  const store = invitation.organizationName ?? 'a store';

  async function accept() {
    setPending(true);
    setFailure(null);
    const result = await acceptInvitation({ data: { invitationId: invitation.id } });
    setPending(false);
    if (!result.ok) return setFailure(result);
    forgetStaffSession();
    await router.navigate({ to: '/admin' });
  }

  if (state !== 'open') {
    const message = {
      expired: 'This invitation has expired. Invitations work for 48 hours; ask for a new one.',
      cancelled: 'This invitation was cancelled. Ask the store owner for a new one.',
      used: 'This invitation was already accepted.',
    }[state];
    return (
      <>
        <AuthHeading title={`Invitation to ${store}`} />
        <div className="flex flex-col gap-4">
          <Banner tone="warning" title={message} />
          <Link to="/admin" className="font-medium">
            Go to the dashboard
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <AuthHeading title={`Join ${store}`}>
        {invitation.inviterEmail ? `${invitation.inviterEmail} invited you` : 'You were invited'} as{' '}
        {roleLabel[invitation.role] ?? invitation.role}.
      </AuthHeading>
      <div className="flex flex-col gap-4">
        <FailureBanner failure={failure} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border border-border bg-surface p-4">
          <dt className="text-text-secondary">Store</dt>
          <dd className="font-medium">{store}</dd>
          <dt className="text-text-secondary">Role</dt>
          <dd>
            <Badge tone="accent">{roleLabel[invitation.role] ?? invitation.role}</Badge>
          </dd>
          <dt className="text-text-secondary">Signed in as</dt>
          <dd className="truncate">{session.user.email}</dd>
        </dl>
        <Button variant="primary" loading={pending} onClick={accept} className="w-full">
          Accept invitation
        </Button>
      </div>
    </>
  );
}

function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      loading={pending}
      onClick={async () => {
        setPending(true);
        await signOut();
        forgetStaffSession();
        setPending(false);
        await router.invalidate();
      }}
    >
      Sign out
    </Button>
  );
}
