/** The store's rules for loyalty points and referrals. */
import type { LoyaltySettings } from '@storeforge/contracts';
import { createApiClient } from '@storeforge/api-client';
import { Banner, Button, Checkbox, Input, useToast } from '@storeforge/ui';
import { useEffect, useState, type FormEvent } from 'react';
import { toResult } from '../catalog/api';
import { DEFAULT_CURRENCY, formatPriceInput, parsePrice } from '../catalog/money-input';

const client = () =>
  createApiClient({
    baseUrl: globalThis.window?.location.origin ?? '',
    fetch: (request) => globalThis.fetch(request),
  });

const money = (amount: number) => formatPriceInput(amount, DEFAULT_CURRENCY);

const toFields = (s: LoyaltySettings) => ({
  spendPerPoint: money(s.spendPerPoint),
  pointValue: money(s.pointValue),
  minRedeemPoints: String(s.minRedeemPoints),
  maxRedeemPercent: String(s.maxRedeemPercent),
  expiryDays: s.expiryDays === null ? '' : String(s.expiryDays),
  referrerPoints: String(s.referrerPoints),
  friendPoints: String(s.friendPoints),
  referralMinSubtotal: money(s.referralMinSubtotal),
  referralLimit: String(s.referralLimit),
});

export function LoyaltySettingsForm() {
  const toast = useToast();
  const [state, setState] = useState<'loading' | 'ready' | string>('loading');
  const [enabled, setEnabled] = useState(false);
  const [referrals, setReferrals] = useState(false);
  const [fields, setFields] = useState<ReturnType<typeof toFields> | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void toResult(() => client().GET('/api/v1/admin/loyalty')).then((r) => {
      if (!r.ok) return setState(r.message);
      const settings = r.data as LoyaltySettings;
      setEnabled(settings.enabled);
      setReferrals(settings.referralsEnabled);
      setFields(toFields(settings));
      setState('ready');
    });
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!fields) return;
    setSaving(true);
    // A value that is not a number is sent as -1, which the api refuses.
    const price = (text: string) => parsePrice(text, DEFAULT_CURRENCY) ?? -1;
    const whole = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : -1);
    const r = await toResult(() =>
      client().PUT('/api/v1/admin/loyalty', {
        body: {
          enabled,
          referralsEnabled: referrals,
          spendPerPoint: price(fields.spendPerPoint),
          pointValue: price(fields.pointValue),
          minRedeemPoints: whole(fields.minRedeemPoints),
          maxRedeemPercent: whole(fields.maxRedeemPercent),
          expiryDays: fields.expiryDays.trim() ? whole(fields.expiryDays) : null,
          referrerPoints: whole(fields.referrerPoints),
          friendPoints: whole(fields.friendPoints),
          referralMinSubtotal: price(fields.referralMinSubtotal),
          referralLimit: whole(fields.referralLimit),
        },
      }),
    );
    setSaving(false);
    toast.show(
      r.ok
        ? { tone: 'success', title: 'Loyalty settings saved' }
        : { tone: 'error', title: r.message },
    );
  }

  if (state === 'loading') return <p role="status">Loading…</p>;
  if (!fields) return <Banner tone="danger" title={state} />;

  const input = (name: keyof typeof fields, label: string, required = true) => (
    <Input
      label={label}
      inputMode="decimal"
      required={required}
      value={fields[name]}
      onChange={(e) => setFields({ ...fields, [name]: e.target.value })}
    />
  );

  return (
    <form onSubmit={(e) => void save(e)} className="flex max-w-md flex-col gap-4">
      <h1 className="text-2xl font-semibold">Loyalty and referrals</h1>
      <Checkbox
        label="Give points to signed-in customers"
        checked={enabled}
        onChange={(e) => setEnabled(e.target.checked)}
      />
      {input('spendPerPoint', `Spend this much (${DEFAULT_CURRENCY}) to earn 1 point`)}
      {input('pointValue', `1 point is worth (${DEFAULT_CURRENCY})`)}
      {input('minRedeemPoints', 'Fewest points that can be used at once')}
      {input('maxRedeemPercent', 'Most of an order, delivery aside, payable with points (%)')}
      {input('expiryDays', 'Days until points expire (empty: never)', false)}
      <p className="text-text-secondary">
        Points arrive after delivery and payment, once the return window has passed.
      </p>
      <Checkbox
        label="Reward referrals"
        checked={referrals}
        onChange={(e) => setReferrals(e.target.checked)}
      />
      {input('referrerPoints', 'Points for the customer who shared the code')}
      {input('friendPoints', 'Points for the new customer')}
      {input('referralMinSubtotal', `Smallest first order that counts (${DEFAULT_CURRENCY})`)}
      {input('referralLimit', 'Most referrals rewarded per customer')}
      <div>
        <Button type="submit" variant="primary" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
