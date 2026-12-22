import type { LoyaltyEntryType, StoreLoyalty } from '@storeforge/contracts';
import { Banner, Button, Money, formatMoney } from '@storeforge/ui';
import { useEffect, useState } from 'react';
import { AccountNav, useSignInRedirect } from '../account/account-nav';
import { FormSkeleton } from '../store/loading';
import { fetchMyPoints } from '../account/account-client';

const LABELS: Record<LoyaltyEntryType, string> = {
  earn: 'Earned',
  redeem: 'Spent',
  restore: 'Given back',
  reverse: 'Taken back',
  referral: 'Referral',
  expire: 'Expired',
  adjust: 'Adjusted by the store',
};

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { dateStyle: 'medium' });

/** The shopper's points, their history and their referral link. */
export function PointsPage() {
  const toSignIn = useSignInRedirect();
  const [points, setPoints] = useState<StoreLoyalty | 'failed' | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchMyPoints().then((reply) => {
      if (!live) return;
      if (reply.ok) setPoints(reply.data);
      else if (reply.status === 401) toSignIn();
      else setPoints('failed');
    });
    return () => {
      live = false;
    };
  }, []);

  const loaded = points && points !== 'failed' ? points : null;
  const referral = loaded?.referral;
  const link = referral?.code ? `${window.location.origin}/?ref=${referral.code}` : '';

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5">
      <AccountNav />
      {points === null ? <FormSkeleton label="Loading your points…" /> : null}
      {points === 'failed' ? (
        <Banner tone="danger" title="Your points could not be loaded.">
          Check your connection and reload the page.
        </Banner>
      ) : null}
      {loaded && !loaded.enabled ? <p>This store does not offer points.</p> : null}
      {loaded?.enabled ? (
        <>
          <section className="flex flex-col gap-1">
            <p className="text-2xl font-semibold">{loaded.balance} points</p>
            {loaded.value ? <p>Worth {formatMoney(loaded.value)} at checkout.</p> : null}
            {loaded.pendingPoints > 0 ? (
              <p>
                {loaded.pendingPoints} more are on the way. They arrive after delivery, once the
                return window has passed.
              </p>
            ) : null}
            {loaded.nextExpiry ? (
              <p>
                {loaded.nextExpiry.points} points expire on {day(loaded.nextExpiry.at)}.
              </p>
            ) : null}
          </section>
          {referral ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">Invite a friend</h2>
              <p>
                A new customer who orders with your code for at least{' '}
                <Money value={referral.minSubtotal} /> gets {referral.friendPoints} points, and you
                get {referral.referrerPoints}, after their order is delivered.
              </p>
              {referral.code ? (
                <>
                  <p>
                    Your code: <strong>{referral.code}</strong>
                  </p>
                  <p className="break-all">{link}</p>
                  <div>
                    <Button
                      onClick={() =>
                        void navigator.clipboard.writeText(link).then(() => setCopied(true))
                      }
                    >
                      {copied ? 'Copied' : 'Copy link'}
                    </Button>
                  </div>
                  <p className="text-text-secondary">
                    Rewarded: {referral.rewarded}. Waiting for delivery: {referral.pending}.
                  </p>
                </>
              ) : (
                <p>You get your code after your first order is delivered.</p>
              )}
            </section>
          ) : null}
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">History</h2>
            {loaded.entries.length === 0 ? <p>Nothing yet.</p> : null}
            <ul className="flex flex-col gap-2">
              {loaded.entries.map((entry, i) => (
                <li key={i} className="flex justify-between gap-4">
                  <span>
                    {LABELS[entry.type]}
                    {entry.orderNumber ? ` (order #${entry.orderNumber})` : ''}
                    <span className="block text-sm text-text-muted">
                      {day(entry.createdAt)}
                      {entry.expiresAt ? `, expires ${day(entry.expiresAt)}` : ''}
                    </span>
                  </span>
                  <span>{entry.points > 0 ? `+${entry.points}` : entry.points}</span>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : null}
    </div>
  );
}
