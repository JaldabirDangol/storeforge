import { Button } from '@storeforge/ui';
import { Link, useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { forgetWishlist } from '../store/wishlist-client';
import { fetchMyPoints, signOut } from './account-client';

const tab =
  'press inline-flex h-11 items-center px-1 text-text-secondary hover:text-text-primary data-[status=active]:text-text-primary';

/** Heading and links shared by the account pages. */
export function AccountNav() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Shown only by a store that has a points program.
  const [hasPoints, setHasPoints] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchMyPoints().then((reply) => {
      if (live && reply.ok) setHasPoints(reply.data?.enabled === true);
    });
    return () => {
      live = false;
    };
  }, []);

  async function onSignOut() {
    setBusy(true);
    setFailed(false);
    const reply = await signOut();
    setBusy(false);
    // A session that already ended is signed out too.
    if (reply.ok || reply.status === 401) {
      forgetWishlist();
      router.history.push('/');
    } else setFailed(true);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Your account</h1>
        <Button variant="quiet" loading={busy} onClick={() => void onSignOut()}>
          Sign out
        </Button>
      </div>
      {failed ? (
        <p role="alert" className="animate-enter text-danger">
          Signing out did not work. Check your connection and try again.
        </p>
      ) : null}
      <nav aria-label="Account" className="store-nav flex gap-6 border-b border-border">
        <Link to="/account" activeOptions={{ exact: true }} className={tab}>
          Orders
        </Link>
        <Link to="/account/addresses" className={tab}>
          Addresses
        </Link>
        {hasPoints ? (
          <Link to="/account/points" className={tab}>
            Points
          </Link>
        ) : null}
        <Link to="/account/support" className={tab}>
          Messages
        </Link>
        <Link to="/account/profile" className={tab}>
          Profile
        </Link>
      </nav>
    </div>
  );
}

/** Sends a shopper without a session to sign in, and back here afterwards. */
export function useSignInRedirect() {
  const router = useRouter();
  return () => {
    const here = router.state.location.pathname;
    void router.navigate({ to: '/account/sign-in', search: { redirect: here }, replace: true });
  };
}
