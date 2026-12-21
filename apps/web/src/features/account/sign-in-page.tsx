import { Banner, Button, Input } from '@storeforge/ui';
import { useRouter } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { fetchCart } from '../store/cart-client';
import { mergeWishlist } from '../store/wishlist-client';
import { requestCode, safeRedirect, verifyCode } from './account-client';

const ERRORS: Record<string, string> = {
  INVALID_OR_EXPIRED_CODE:
    'That code is wrong, already used or expired. Check the newest email, or send a new code.',
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
  VALIDATION_FAILED: 'Check the email address.',
  NETWORK: 'No connection. Check your internet and try again.',
};

function waitText(seconds: number | null) {
  if (!seconds) return '';
  const minutes = Math.ceil(seconds / 60);
  return minutes > 1 ? ` Try again in ${minutes} minutes.` : ' Try again in a minute.';
}

/**
 * One flow for signing in and creating an account (screens.md, "Sign in"): an email, then the
 * 6-digit code it receives. The message after the first step is the same whether or not the
 * address has an account.
 */
export function SignInPage({
  redirect,
  email: initialEmail = '',
}: {
  redirect?: string;
  email?: string;
}) {
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  /** A step was taken, so the next form slides in; the first one is just there. */
  const [moved, setMoved] = useState(false);

  async function sendCode(again: boolean) {
    setBusy(true);
    setError('');
    setNotice('');
    const reply = await requestCode(email.trim());
    setBusy(false);
    if (!reply.ok) {
      setError(
        (ERRORS[reply.code] ?? 'Something went wrong. Try again.') + waitText(reply.retryAfter),
      );
      return;
    }
    setCode('');
    setStep('code');
    setMoved(true);
    if (again) setNotice('We sent a new code. Only the newest code works.');
  }

  async function onEmail(event: FormEvent) {
    event.preventDefault();
    await sendCode(false);
  }

  async function onCode(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    const reply = await verifyCode(email.trim(), code.trim());
    if (!reply.ok) {
      setBusy(false);
      setError(
        (ERRORS[reply.code] ?? 'Something went wrong. Try again.') + waitText(reply.retryAfter),
      );
      return;
    }
    // Signing in may have moved a guest bag into the account; refresh the header count.
    void fetchCart();
    void mergeWishlist();
    router.history.push(safeRedirect(redirect));
  }

  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-5 py-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="text-text-secondary">
          New here? The same steps create your account. We email you a code, so there is no password
          to remember.
        </p>
      </div>
      {error ? <Banner tone="danger" title={error} live /> : null}
      {notice ? <Banner tone="success" title={notice} live /> : null}
      {step === 'email' ? (
        <form
          key="email"
          onSubmit={onEmail}
          className={`flex flex-col gap-4 ${moved ? 'animate-enter' : ''}`}
        >
          <Input
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Button type="submit" variant="primary" size="lg" loading={busy}>
            Email me a code
          </Button>
        </form>
      ) : (
        <form key="code" onSubmit={onCode} className="flex animate-enter flex-col gap-4">
          <p>
            If <strong className="break-all">{email.trim()}</strong> can receive email, a 6-digit
            code is on its way. It works for 10 minutes.
          </p>
          <Input
            label="Code"
            name="code"
            autoComplete="one-time-code"
            inputMode="numeric"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <Button type="submit" variant="primary" size="lg" loading={busy}>
            Sign in
          </Button>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="quiet"
              disabled={busy}
              onClick={() => void sendCode(true)}
            >
              Send a new code
            </Button>
            <Button
              type="button"
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setStep('email');
                setError('');
                setNotice('');
              }}
            >
              Use another email
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
