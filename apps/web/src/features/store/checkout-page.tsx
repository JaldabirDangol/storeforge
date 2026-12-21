import { OfferLines } from './offers';
import type { CheckoutQuote, CheckoutRequest, SavedAddress } from '@storeforge/contracts';
import {
  Button,
  Checkbox,
  Input,
  Money,
  RadioGroup,
  Select,
  Skeleton,
  Swap,
  buttonVariants,
  formatMoney,
} from '@storeforge/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { createAddress, fetchAddresses } from '../account/account-client';
import { addressInput } from '../account/address-fields';
import { forgetReferralCode, keptReferralCode } from '../loyalty/referral-code';
import { analyticsLoaded } from './analytics';
import { fetchCart } from './cart-client';
import { NEPAL_PROVINCES } from './checkout-constants';
import { fetchQuote, payOrder, placeOrder } from './checkout-client';
import { FormSkeleton } from './loading';
import { PROVIDER_NAMES, goToProvider, isOnline, keepOrderToken } from './pay';

const EMPTY = {
  email: '',
  name: '',
  phone: '',
  province: '',
  district: '',
  municipality: '',
  street: '',
  landmark: '',
};

/** The form's fields as a saved address fills them. */
const fieldsOf = (a: SavedAddress) => ({
  name: a.name,
  phone: a.phone,
  province: a.province,
  district: a.district,
  municipality: a.municipality,
  street: a.street,
  landmark: a.landmark ?? '',
});

const DISCOUNT_REASONS: Record<string, string> = {
  unknown_code: 'That code does not exist.',
  disabled: 'That code is no longer offered.',
  not_started: 'That code is not active yet.',
  expired: 'That code has expired.',
  used_up: 'That code has been used up.',
  below_minimum: 'Your order is below the minimum for that code.',
  already_used: 'You have already used that code.',
  not_first_order: 'That code is only for a first order.',
  nothing_to_discount: 'That code takes nothing off this order.',
};

const REFERRAL_REASONS: Record<string, string> = {
  disabled: 'This store has no referral program.',
  sign_in: 'Sign in to use a referral code.',
  unknown_code: 'That referral code does not exist.',
  own_code: 'You cannot use your own code.',
  not_first_order: 'Referral codes are for a first order only.',
  below_minimum: 'Your order is below the minimum for a referral.',
};

const ERRORS: Record<string, string> = {
  POINTS_NOT_REDEEMABLE: 'Your points changed. Check the summary and place the order again.',
  CART_EMPTY: 'Your bag is empty. The order may already have been placed.',
  ITEM_UNAVAILABLE: 'An item is no longer available. Check your bag.',
  INSUFFICIENT_STOCK: 'An item has less stock than you ordered. Check your bag.',
  PRICE_CHANGED: 'The total changed. Check it and place the order again.',
  DISCOUNT_NOT_APPLICABLE: 'The discount code cannot be used. Remove it or try another.',
  DELIVERY_UNAVAILABLE: 'Choose a delivery option again.',
  VALIDATION_FAILED: 'Check the details you entered.',
  RATE_LIMITED: 'Too many attempts. Wait a while and try again.',
  IDEMPOTENCY_KEY_IN_PROGRESS: 'Your order is still being placed. Try again in a moment.',
  NETWORK: 'No connection. Press the button again; you will not be charged twice.',
};

export function CheckoutPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState(EMPTY);
  const [district, setDistrict] = useState('');
  const [rateId, setRateId] = useState('');
  const [chosen, setMethod] = useState<CheckoutRequest['paymentMethod']>('cod');
  const [typedCode, setTypedCode] = useState('');
  const [code, setCode] = useState('');
  /** Points the shopper chose to spend; 0 for none. */
  const [redeem, setRedeem] = useState(0);
  const [typedReferral, setTypedReferral] = useState('');
  const [referral, setReferral] = useState('');

  // After mounting: the server render knows nothing of what the browser kept.
  useEffect(() => {
    const kept = keptReferralCode();
    setTypedReferral(kept);
    setReferral(kept);
  }, []);
  /** A guest's contact details once typed, for codes that depend on who is ordering. */
  const [contact, setContact] = useState({ email: '', phone: '' });
  const [quote, setQuote] = useState<CheckoutQuote | null>();
  // The store may not offer the chosen method (cash on delivery can be switched off).
  const method = quote?.paymentMethods.includes(chosen)
    ? chosen
    : (quote?.paymentMethods[0] ?? chosen);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** A quote is on its way, so the total on screen may not be the one that would be charged. */
  const [quoting, setQuoting] = useState(false);
  /** The key of the last submit: the same order sent again reuses it. */
  const attempt = useRef({ body: '', key: '' });
  const latest = useRef(0);
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  /** The saved address the form was filled from; empty for a new one. */
  const [savedId, setSavedId] = useState('');
  const [save, setSave] = useState(false);
  const signedIn = quote?.signedIn === true;

  function choose(address: SavedAddress | undefined) {
    setSavedId(address?.id ?? '');
    setForm((f) => ({ ...EMPTY, email: f.email, ...(address ? fieldsOf(address) : {}) }));
    setDistrict(address?.district ?? '');
  }

  useEffect(() => {
    if (!signedIn) return;
    let stale = false;
    void fetchAddresses().then((reply) => {
      if (stale || !reply.ok) return;
      setSaved(reply.data.data);
      const first = reply.data.data.find((a) => a.isDefault);
      if (!first) return;
      // Nothing typed yet is overwritten.
      setForm((f) => (f.street || f.district ? f : { ...f, ...fieldsOf(first) }));
      setDistrict((d) => d || first.district);
      setSavedId(first.id);
    });
    return () => {
      stale = true;
    };
  }, [signedIn]);

  const refresh = useCallback(() => {
    const call = ++latest.current;
    setQuoting(true);
    void fetchQuote({
      ...(form.province && district.trim()
        ? { province: form.province as CheckoutRequest['province'], district }
        : {}),
      ...(rateId ? { rateId } : {}),
      ...(code ? { discountCode: code } : {}),
      ...(redeem ? { redeemPoints: redeem } : {}),
      ...(/^[A-Z0-9]{8}$/.test(referral) ? { referralCode: referral } : {}),
      ...(code && contact.email ? { email: contact.email } : {}),
      ...(code && contact.phone ? { phone: contact.phone } : {}),
    }).then((reply) => {
      if (call !== latest.current) return;
      setQuoting(false);
      if (!reply.ok) {
        setQuote((q) => q ?? null);
        setError(ERRORS[reply.code] ?? 'Could not load your order. Try again.');
        return;
      }
      setQuote(reply.data);
      // A discount or a smaller bag can lower what may be spent.
      const usable = reply.data.loyalty;
      if (redeem && usable && usable.points !== redeem) setRedeem(usable.maxPoints);
      const options = reply.data.deliveryOptions;
      if (!options.some((o) => o.rateId === rateId)) setRateId(options[0]?.rateId ?? '');
    });
  }, [form.province, district, rateId, code, contact, redeem, referral]);

  useEffect(refresh, [refresh]);

  const field = (name: keyof typeof EMPTY) => ({
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  const rememberContact = () => {
    if (contact.email !== form.email || contact.phone !== form.phone) {
      setContact({ email: form.email, phone: form.phone });
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!quote || busy) return;
    if (!rateId) {
      setError('Enter your province and district, then choose a delivery option.');
      return;
    }
    setBusy(true);
    setError('');
    const email = quote.accountEmail ?? form.email;
    const request: CheckoutRequest = {
      ...(email ? { email } : {}),
      name: form.name,
      phone: form.phone,
      province: form.province as CheckoutRequest['province'],
      district: form.district,
      municipality: form.municipality,
      street: form.street,
      ...(form.landmark.trim() ? { landmark: form.landmark } : {}),
      rateId,
      paymentMethod: method,
      ...(quote.discount ? { discountCode: quote.discount.code } : {}),
      ...(quote.loyalty?.points ? { redeemPoints: quote.loyalty.points } : {}),
      ...(quote.referral && !quote.referral.refused ? { referralCode: quote.referral.code } : {}),
      expectedTotal: quote.total.amount,
    };
    const body = JSON.stringify(request);
    if (attempt.current.body !== body) attempt.current = { body, key: crypto.randomUUID() };
    const reply = await placeOrder(request, attempt.current.key);
    if (reply.ok) {
      // The order is placed either way; a failure here only means the address is not kept.
      if (save && !savedId && signedIn) await createAddress(addressInput(form));
      void fetchCart();
      if (request.referralCode) forgetReferralCode();
      if (isOnline(method)) {
        const { orderId, accessToken } = reply.data;
        keepOrderToken(orderId, accessToken);
        const start = await payOrder(orderId, accessToken, crypto.randomUUID());
        // When it cannot be started, the order page below says so and offers to try again.
        if (start.ok && goToProvider(start.data)) return;
      }
      // The order's address holds its access token. A fresh document keeps it from any
      // analytics script already running in this one.
      if (analyticsLoaded()) {
        window.location.assign(
          `/orders/${encodeURIComponent(reply.data.orderId)}#${reply.data.accessToken}`,
        );
        return;
      }
      await navigate({
        to: '/orders/$orderId',
        params: { orderId: reply.data.orderId },
        hash: reply.data.accessToken,
      });
      return;
    }
    setError(ERRORS[reply.code] ?? reply.detail ?? 'Could not place the order. Try again.');
    setBusy(false);
    refresh();
  };

  // Full height while loading, so the footer does not jump when the form arrives.
  if (quote === undefined) {
    return (
      <div className="mx-auto min-h-screen max-w-2xl">
        <FormSkeleton label="Loading checkout…" fields={6} />
      </div>
    );
  }
  if (quote === null) {
    return (
      <div className="mx-auto flex max-w-2xl animate-enter flex-col items-start gap-3">
        <p role="alert">Checkout could not be loaded. {error}</p>
        <Button loading={quoting} onClick={refresh}>
          Try again
        </Button>
      </div>
    );
  }
  if (!quote.readyForCheckout) {
    return (
      <div className="mx-auto flex max-w-2xl animate-enter flex-col items-start gap-4">
        <p>
          {quote.lines.length === 0
            ? 'Your bag is empty.'
            : 'Some items in your bag need attention.'}
          {error ? <span className="block">{error}</span> : null}
        </p>
        <Link to="/cart" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
          Go to your bag
        </Link>
      </div>
    );
  }

  const addressKnown = Boolean(form.province && district.trim());
  const settling = `store-settling ${quoting ? 'is-waiting' : ''}`;
  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="mx-auto flex max-w-2xl flex-col gap-6 [&_h2]:text-lg [&_h2]:font-semibold"
    >
      <h1 className="text-2xl font-semibold">Checkout</h1>

      <section className="flex flex-col gap-3">
        <h2>Contact</h2>
        <Input label="Full name" autoComplete="name" required maxLength={120} {...field('name')} />
        <Input
          label="Phone"
          type="tel"
          autoComplete="tel"
          required
          {...field('phone')}
          onBlur={rememberContact}
        />
        {quote.accountEmail ? (
          <p>Order updates go to {quote.accountEmail}.</p>
        ) : (
          <Input
            label="Email"
            type="email"
            autoComplete="email"
            required
            {...field('email')}
            onBlur={rememberContact}
          />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2>Delivery address</h2>
        {saved.length > 0 ? (
          <Select
            label="Saved addresses"
            value={savedId}
            onChange={(e) => choose(saved.find((a) => a.id === e.target.value))}
            options={[
              ...saved.map((a) => ({
                value: a.id,
                label: `${a.name}, ${a.street}, ${a.district}`,
              })),
              { value: '', label: 'A new address' },
            ]}
          />
        ) : null}
        <Select
          label="Province"
          required
          placeholder="Choose a province"
          options={NEPAL_PROVINCES.map((p) => ({ value: p, label: p }))}
          {...field('province')}
        />
        <Input
          label="District"
          required
          maxLength={80}
          onBlur={() => setDistrict(form.district)}
          {...field('district')}
        />
        <Input label="Municipality" required maxLength={120} {...field('municipality')} />
        <Input
          label="Street, ward or area"
          autoComplete="street-address"
          required
          maxLength={200}
          {...field('street')}
        />
        <Input label="Landmark (optional)" maxLength={200} {...field('landmark')} />
        {signedIn && !savedId ? (
          <Checkbox
            label="Save this address to my account"
            checked={save}
            onChange={(e) => setSave(e.target.checked)}
          />
        ) : null}
      </section>

      {quote.deliveryOptions.length > 0 ? (
        <RadioGroup
          legend="Delivery method"
          className="animate-enter"
          name="rate"
          appearance="rows"
          value={rateId}
          onValueChange={setRateId}
          options={quote.deliveryOptions.map((o) => ({
            value: o.rateId,
            label: `${o.rateName}: ${formatMoney(o.price)}`,
            description: o.zoneName,
          }))}
        />
      ) : addressKnown && quoting ? (
        <div role="status" className="store-late flex flex-col gap-2">
          <span className="sr-only">Looking up delivery options…</span>
          <Skeleton className="w-32" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : (
        <p>
          {addressKnown
            ? 'This store does not deliver to that district yet.'
            : 'Enter your province and district to see delivery options.'}
        </p>
      )}

      <RadioGroup
        legend="Payment"
        name="payment"
        appearance="rows"
        value={method}
        onValueChange={(v) => setMethod(v as CheckoutRequest['paymentMethod'])}
        options={quote.paymentMethods.map((m) =>
          isOnline(m)
            ? {
                value: m,
                label: PROVIDER_NAMES[m],
                description: `You go to ${PROVIDER_NAMES[m]} to pay, then come back here.`,
              }
            : m === 'cod'
              ? { value: m, label: 'Cash on delivery' }
              : {
                  value: m,
                  label: 'Bank transfer',
                  description: quote.bankTransferInstructions,
                },
        )}
      />

      <section className="flex flex-col gap-2">
        <div className="flex items-end gap-2">
          <Input
            label="Discount code"
            maxLength={32}
            wrapperClassName="flex-1"
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value)}
          />
          <Button
            loading={quoting && code !== (quote.discount?.code ?? '') && !quote.discountError}
            onClick={() => setCode(typedCode.trim())}
          >
            Apply
          </Button>
        </div>
        {quote.discountError ? (
          <p role="status" className="animate-enter text-base text-danger">
            {DISCOUNT_REASONS[quote.discountError] ?? 'That code cannot be used.'}
          </p>
        ) : quote.discount ? (
          <p role="status" className="animate-enter text-base text-success">
            Code {quote.discount.code} is applied.
          </p>
        ) : null}
      </section>

      {quote.loyalty || quote.referral ? (
        <section className="flex flex-col gap-2">
          {quote.loyalty ? (
            <>
              <h2>Points</h2>
              {quote.loyalty.maxPoints > 0 ? (
                <Checkbox
                  label={`Use ${quote.loyalty.maxPoints} of your ${quote.loyalty.balance} points`}
                  checked={redeem > 0}
                  onChange={(e) => setRedeem(e.target.checked ? quote.loyalty!.maxPoints : 0)}
                />
              ) : (
                <p>You have {quote.loyalty.balance} points; none can be used on this order.</p>
              )}
              <p>This order earns {quote.loyalty.earnPoints} points once delivered.</p>
            </>
          ) : null}
          <div className="flex items-end gap-2">
            <Input
              label="Referral code (first order)"
              maxLength={8}
              wrapperClassName="flex-1"
              value={typedReferral}
              onChange={(e) => setTypedReferral(e.target.value.toUpperCase())}
            />
            <Button onClick={() => setReferral(typedReferral.trim())}>Use code</Button>
          </div>
          {quote.referral ? (
            <p role="status" className={quote.referral.refused ? 'text-danger' : 'text-success'}>
              {quote.referral.refused
                ? (REFERRAL_REASONS[quote.referral.refused] ?? 'That code cannot be used.')
                : 'Referral code noted.'}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="flex flex-col gap-1">
        <h2>Summary</h2>
        <ul>
          {quote.lines.map((line) => (
            <li key={line.id} className="flex justify-between gap-4">
              <span>
                {line.quantity} × {line.productTitle}
                {line.variantLabel ? ` (${line.variantLabel})` : ''}
              </span>
              {line.lineTotal ? <Money value={line.lineTotal} /> : null}
            </li>
          ))}
        </ul>
        <p className="flex justify-between">
          <span>Subtotal</span>
          <Money value={quote.subtotal} />
        </p>
        <OfferLines offers={quote.discounts} className="animate-enter" />
        {quote.delivery ? (
          <p className="flex justify-between">
            <span>Delivery</span>
            <Swap value={quote.delivery.amount} className={settling}>
              <Money value={quote.delivery} />
            </Swap>
          </p>
        ) : null}
        <p className="flex justify-between text-lg font-semibold">
          <span>Total</span>
          <Swap value={quote.total.amount} className={settling}>
            <Money value={quote.total} />
          </Swap>
        </p>
      </section>

      <p role="alert" className="text-danger empty:hidden">
        {error ? (
          <span key={error} className="block animate-enter">
            {error}
          </span>
        ) : null}
      </p>
      <Button type="submit" variant="primary" size="lg" loading={busy || quoting}>
        {isOnline(method) ? 'Place order and pay' : 'Place order'}
      </Button>
    </form>
  );
}
