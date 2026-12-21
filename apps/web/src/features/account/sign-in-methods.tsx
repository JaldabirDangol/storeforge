import type { ShopperProfile } from '@storeforge/contracts';
import { Banner, Button, Checkbox, Input } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useState, type FormEvent } from 'react';
import {
  addEmail,
  addPhone,
  fetchSignInMethods,
  removePhone,
  requestAddEmailCode,
  requestAddPhoneCode,
  updateProfile,
  type Reply,
} from './account-client';
import { useSignInRedirect } from './account-nav';

const ERRORS: Record<string, string> = {
  INVALID_OR_EXPIRED_CODE: 'That code is wrong, already used or expired.',
  IDENTIFIER_IN_USE:
    'Another account at this store uses it. Sign in with it instead, or delete that account first.',
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
  VALIDATION_FAILED: 'Check what you typed.',
  LAST_SIGN_IN_METHOD: 'This number is your only way to sign in.',
  NETWORK: 'No connection. Check your internet and try again.',
};

interface Props {
  profile: ShopperProfile;
  onChange: (profile: ShopperProfile) => void;
}

/** The number and address the account signs in with, and the choice about order texts. */
export function SignInMethods({ profile, onChange }: Props) {
  const toSignIn = useSignInRedirect();
  const [texts, setTexts] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchSignInMethods().then((reply) => {
      if (live && reply.ok) setTexts(reply.data?.phone === true);
    });
    return () => {
      live = false;
    };
  }, []);

  /** Runs one call; shows its error and returns whether it worked. */
  async function run<T>(call: Promise<Reply<T>>, done: (data: T) => void) {
    setBusy(true);
    setError('');
    const reply = await call;
    setBusy(false);
    if (reply.ok) done(reply.data);
    else if (reply.status === 401) toSignIn();
    else if (reply.code === 'SIGN_IN_AGAIN') setError('again');
    else setError(ERRORS[reply.code] ?? 'Something went wrong. Try again.');
  }

  if (!texts && !profile.signInPhone && profile.email) return null;

  return (
    <section className="flex max-w-sm flex-col gap-4">
      <h2 className="text-lg font-semibold">How you sign in</h2>
      {error === 'again' ? (
        <Banner tone="danger" title="For your safety, sign in again to make this change." live>
          <Link to="/account/sign-in" search={{ redirect: '/account/profile' }}>
            Sign in again
          </Link>
        </Banner>
      ) : error ? (
        <Banner tone="danger" title={error} live />
      ) : null}
      {profile.signInPhone ? (
        <div className="flex flex-col gap-1">
          <span className="text-sm font-medium">Sign-in number</span>
          <span>{profile.signInPhone}</span>
          {profile.email ? (
            <Button
              variant="quiet"
              className="self-start"
              disabled={busy}
              onClick={() => void run(removePhone(), onChange)}
            >
              Stop signing in with this number
            </Button>
          ) : null}
        </div>
      ) : null}
      {texts ? (
        <AddIdentifier
          label={profile.signInPhone ? 'New sign-in number' : 'Add a mobile number'}
          type="tel"
          busy={busy}
          send={(value, sent) => void run(requestAddPhoneCode(value), sent)}
          confirm={(value, code, done) =>
            void run(addPhone(value, code), (next) => {
              onChange(next);
              done();
            })
          }
        />
      ) : null}
      {profile.email ? null : (
        <AddIdentifier
          label="Add an email address"
          type="email"
          busy={busy}
          send={(value, sent) => void run(requestAddEmailCode(value), sent)}
          confirm={(value, code, done) =>
            void run(addEmail(value, code), (next) => {
              onChange(next);
              done();
            })
          }
        />
      )}
      {texts ? (
        <Checkbox
          label="Text me about my orders"
          checked={profile.smsOrderUpdates}
          disabled={busy}
          onChange={(e) => void run(updateProfile({ smsOrderUpdates: e.target.checked }), onChange)}
        />
      ) : null}
    </section>
  );
}

function AddIdentifier({
  label,
  type,
  busy,
  send,
  confirm,
}: {
  label: string;
  type: 'tel' | 'email';
  busy: boolean;
  send: (value: string, sent: () => void) => void;
  confirm: (value: string, code: string, done: () => void) => void;
}) {
  const [value, setValue] = useState('');
  const [code, setCode] = useState('');
  const [asked, setAsked] = useState(false);
  const reset = () => {
    setAsked(false);
    setValue('');
    setCode('');
  };

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (asked) confirm(value.trim(), code, reset);
    else send(value.trim(), () => setAsked(true));
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Input
        label={label}
        type={type}
        autoComplete={type}
        maxLength={type === 'tel' ? 24 : 254}
        required
        readOnly={asked}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {asked ? (
        <Input
          label="Code we sent"
          autoComplete="one-time-code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" loading={busy}>
          {asked ? 'Confirm' : 'Send code'}
        </Button>
        {asked ? (
          <Button type="button" variant="quiet" disabled={busy} onClick={reset}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
