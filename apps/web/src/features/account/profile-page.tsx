import type { ShopperProfile } from '@storeforge/contracts';
import { Banner, Button, Input } from '@storeforge/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { fetchProfile, updateProfile } from './account-client';
import { SuggestionsChoice } from '../store/suggestions-choice';
import { FormSkeleton } from '../store/loading';
import { AccountNav, useSignInRedirect } from './account-nav';
import { DeleteAccount } from './delete-account';
import { Devices } from './devices';
import { SignInMethods } from './sign-in-methods';

/** Name and contact phone, which checkout can use, and how the shopper signs in. */
export function ProfilePage() {
  const toSignIn = useSignInRedirect();
  const [profile, setProfile] = useState<ShopperProfile | 'failed' | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'saved' | 'invalid' | 'failed' | null>(null);

  useEffect(() => {
    let live = true;
    void fetchProfile().then((reply) => {
      if (!live) return;
      if (reply.ok) {
        setProfile(reply.data);
        setName(reply.data.name ?? '');
        setPhone(reply.data.phone ?? '');
      } else if (reply.status === 401) toSignIn();
      else setProfile('failed');
    });
    return () => {
      live = false;
    };
  }, []);

  async function onSave(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    const reply = await updateProfile({
      name: name.trim() ? name.trim() : null,
      phone: phone.trim() ? phone.trim() : null,
    });
    setBusy(false);
    if (reply.ok) {
      setProfile(reply.data);
      setResult('saved');
    } else if (reply.status === 401) toSignIn();
    else setResult(reply.code === 'VALIDATION_FAILED' ? 'invalid' : 'failed');
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <AccountNav />
      {profile === null ? <FormSkeleton label="Loading your details…" /> : null}
      {profile === 'failed' ? (
        <Banner tone="danger" title="Your details could not be loaded.">
          Check your connection and reload the page.
        </Banner>
      ) : null}
      {profile && profile !== 'failed' ? (
        <form onSubmit={onSave} className="flex max-w-sm flex-col gap-4">
          {result === 'saved' ? (
            <Banner tone="success" title="Your details are saved." live />
          ) : null}
          {result === 'invalid' ? (
            <Banner tone="danger" title="Check the phone number. Use digits, spaces or +." live />
          ) : null}
          {result === 'failed' ? (
            <Banner tone="danger" title="Your details could not be saved. Try again." live />
          ) : null}
          {profile.email ? (
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">Email</span>
              <span className="break-all">{profile.email}</span>
            </div>
          ) : null}
          <Input
            label="Name"
            autoComplete="name"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Input
            label="Contact phone"
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
          <Button type="submit" variant="primary" loading={busy}>
            Save
          </Button>
        </form>
      ) : null}
      <SuggestionsChoice />
      {profile && profile !== 'failed' ? (
        <>
          <SignInMethods profile={profile} onChange={setProfile} />
          <Devices />
          <DeleteAccount byText={!profile.email} />
        </>
      ) : null}
    </div>
  );
}
