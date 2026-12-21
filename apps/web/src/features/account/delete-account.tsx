import { Banner, Button, Input } from '@storeforge/ui';
import { useRouter } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { forgetWishlist } from '../store/wishlist-client';
import { deleteAccount, requestDeletionCode } from './account-client';
import { useSignInRedirect } from './account-nav';

const ERRORS: Record<string, string> = {
  ACCOUNT_HAS_OPEN_ORDERS:
    'An order is not yet delivered or paid for, or a refund is owed. Delete the account after that is settled.',
  INVALID_OR_EXPIRED_CODE: 'That code is wrong, already used or expired.',
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
  NETWORK: 'No connection. Check your internet and try again.',
};

/** Account deletion, in two steps: ask for a code, then enter it. */
export function DeleteAccount({ byText = false }: { byText?: boolean }) {
  const router = useRouter();
  const toSignIn = useSignInRedirect();
  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(call: () => ReturnType<typeof requestDeletionCode>, done: () => void) {
    setBusy(true);
    setError('');
    const reply = await call();
    setBusy(false);
    if (reply.ok) done();
    else if (reply.status === 401) toSignIn();
    else setError(ERRORS[reply.code] ?? 'Something went wrong. Try again.');
  }

  function onDelete(event: FormEvent) {
    event.preventDefault();
    void run(
      () => deleteAccount(code),
      () => {
        forgetWishlist();
        router.history.push('/');
      },
    );
  }

  return (
    <section className="flex max-w-xl flex-col gap-3">
      <h2 className="text-lg font-semibold">Delete account</h2>
      <p className="text-text-secondary">
        Your profile, addresses, wishlist, reviews, questions and messages to the store are deleted,
        and your name, contact details and street address are removed from past orders. The shop
        keeps the order amounts and items for its accounts. This cannot be undone. Any points you
        have are lost.
      </p>
      {error ? <Banner tone="danger" title={error} live /> : null}
      {asked ? (
        <form onSubmit={onDelete} className="flex max-w-sm flex-col gap-3">
          <p>We {byText ? 'texted' : 'emailed'} you a 6-digit code. It works for 10 minutes.</p>
          <Input
            label="Code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" loading={busy}>
              Delete my account
            </Button>
            <Button type="button" variant="quiet" disabled={busy} onClick={() => setAsked(false)}>
              Keep account
            </Button>
          </div>
        </form>
      ) : (
        <Button
          className="self-start"
          loading={busy}
          onClick={() => void run(requestDeletionCode, () => setAsked(true))}
        >
          {byText ? 'Text' : 'Email'} me a code to delete my account
        </Button>
      )}
    </section>
  );
}
