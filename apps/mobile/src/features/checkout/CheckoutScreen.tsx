/**
 * Checkout on one screen: contact, delivery address, delivery option, discount code, payment
 * method and the summary. Everything with a price comes from `POST /store/checkout/quote`,
 * fetched again whenever the province and district, the delivery option or the code change.
 * Placing the order sends `expectedTotal` (the quote's total) and an Idempotency-Key made once
 * per attempt (the same body keeps it, so a retry cannot order twice).
 */
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  View,
  type TextInput,
} from 'react-native';

type InputRef = ComponentRef<typeof TextInput>;
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatMoney, newIdempotencyKey, type CheckoutQuote, type SavedAddress } from '@/api';
import { useStorefront } from '@/data';
import { queryKeys } from '@/state/query-keys';
import { useSession } from '@/state/session';
import {
  BottomSheet,
  Button,
  EmptyState,
  ErrorState,
  Header,
  ListRow,
  ProgressSteps,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  TextField,
  useTheme,
} from '@/ui';
import { CartLineThumb } from '../cart/CartLineRow';
import { confirmationHref, payOrderHref } from '../payment/href';
import {
  checkoutKeys,
  createAddress,
  fetchAddresses,
  fetchQuote,
  invalidateOrder,
  placeOrder,
} from './api';
import {
  NEPAL_PROVINCES,
  PAYMENT_LABELS,
  PROVIDER_NAMES,
  isOnlineMethod,
  type PaymentMethod,
} from './constants';
import { describePlaceError, type PlaceFailure } from './errors';
import {
  EMPTY_FORM,
  STEPS,
  buildCheckoutRequest,
  buildQuoteRequest,
  checkForm,
  currentStep,
  discountReason,
  effectiveMethod,
  fieldsOfAddress,
  needsEmail,
  type CheckoutForm,
  type FieldErrors,
  type FormField,
} from './form';
import { guestOrders } from './guest-orders';
import { referralReason, splitOffers } from './offers';
import { Notice, RadioRow, Section, SelectField, SummaryRow } from './parts';

/** Waits this long after the last keystroke in District before asking for delivery options. */
const DISTRICT_SETTLE_MS = 700;

type SectionName = 'contact' | 'address' | 'delivery' | 'payment';
const SECTION_OF: Record<keyof FieldErrors, SectionName> = {
  email: 'contact',
  name: 'contact',
  phone: 'contact',
  province: 'address',
  district: 'address',
  municipality: 'address',
  street: 'address',
  landmark: 'address',
  rateId: 'delivery',
  paymentMethod: 'payment',
};
const SECTION_ORDER: SectionName[] = ['contact', 'address', 'delivery', 'payment'];

const METHOD_ICONS = {
  cod: 'cash-outline',
  bank_transfer: 'business-outline',
  khalti: 'wallet-outline',
  esewa: 'wallet-outline',
} as const;

function addressLine(a: Pick<SavedAddress, 'street' | 'municipality' | 'district' | 'province'>) {
  return `${a.street}, ${a.municipality}, ${a.district}, ${a.province}`;
}

function CheckoutSkeleton() {
  const { spacing } = useTheme();
  return (
    <SkeletonGroup label="Loading checkout" style={{ padding: spacing[4], gap: spacing[6] }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ gap: spacing[3] }}>
          <Skeleton width={140} height={22} />
          <Skeleton height={48} />
          <Skeleton height={48} />
        </View>
      ))}
    </SkeletonGroup>
  );
}

export function CheckoutScreen() {
  const { colors, spacing } = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const session = useSession();
  const storefront = useStorefront();
  const signedIn = session.isSignedIn;

  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  const [quoteDistrict, setQuoteDistrict] = useState('');
  const [rateId, setRateId] = useState<string | null>(null);
  const [chosenMethod, setChosenMethod] = useState<PaymentMethod | null>(null);
  const [typedCode, setTypedCode] = useState('');
  const [code, setCode] = useState('');
  const [typedReferral, setTypedReferral] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [redeemPoints, setRedeemPoints] = useState<number | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [saveAddress, setSaveAddress] = useState(false);
  const [sheet, setSheet] = useState<'province' | 'address' | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [placing, setPlacing] = useState(false);
  const [failure, setFailure] = useState<PlaceFailure | null>(null);
  const [priceNotice, setPriceNotice] = useState<string | null>(null);
  const attempt = useRef({ body: '', key: '' });
  const prefilled = useRef({ profile: false, address: false });
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const sectionY = useRef<Partial<Record<SectionName, number>>>({});
  const inputs = useRef<Partial<Record<FormField, InputRef | null>>>({});

  // ---- the quote -------------------------------------------------------------------------
  useEffect(() => {
    const next = form.district.trim();
    if (next === quoteDistrict) return;
    const timer = setTimeout(() => setQuoteDistrict(next), DISTRICT_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [form.district, quoteDistrict]);

  const quoteRequest = useMemo(
    () =>
      buildQuoteRequest({
        province: form.province,
        district: quoteDistrict,
        rateId,
        discountCode: code,
        redeemPoints,
        referralCode,
      }),
    [form.province, quoteDistrict, rateId, code, redeemPoints, referralCode],
  );
  const quoteQuery = useQuery<CheckoutQuote>({
    queryKey: checkoutKeys.quote(quoteRequest, signedIn),
    queryFn: () => fetchQuote(quoteRequest),
    placeholderData: keepPreviousData,
    enabled: session.status !== 'loading',
    staleTime: 0,
    gcTime: 60_000,
  });
  const quote = quoteQuery.data;
  const quoting = quoteQuery.isFetching;
  const settled = Boolean(quote) && !quoteQuery.isPlaceholderData;

  // The option on screen must be one the latest quote offers; else the first one is chosen.
  useEffect(() => {
    if (!quote || !settled) return;
    const options = quote.deliveryOptions;
    if (!options.some((o) => o.rateId === rateId)) setRateId(options[0]?.rateId ?? null);
  }, [quote, settled, rateId]);

  const method = effectiveMethod(quote, chosenMethod);
  const validRate =
    quote && rateId && quote.deliveryOptions.some((o) => o.rateId === rateId) ? rateId : null;

  // ---- saved addresses and the profile ---------------------------------------------------
  const addresses = useQuery({
    queryKey: checkoutKeys.addresses,
    queryFn: fetchAddresses,
    enabled: signedIn,
  });
  const saved = useMemo(
    () => (signedIn ? (addresses.data?.data ?? []) : []),
    [signedIn, addresses.data],
  );

  const choose = useCallback((address: SavedAddress | null) => {
    setSavedId(address?.id ?? null);
    setErrors({});
    setForm((f) =>
      address
        ? { ...f, ...fieldsOfAddress(address) }
        : { ...f, province: '', district: '', municipality: '', street: '', landmark: '' },
    );
    setQuoteDistrict(address?.district ?? '');
  }, []);

  useEffect(() => {
    if (prefilled.current.address || saved.length === 0) return;
    prefilled.current.address = true;
    const preferred = saved.find((a) => a.isDefault) ?? saved[0];
    // Nothing the shopper typed is overwritten.
    if (preferred && !form.street && !form.district) choose(preferred);
  }, [saved, form.street, form.district, choose]);

  useEffect(() => {
    const customer = session.customer;
    if (!customer || prefilled.current.profile) return;
    prefilled.current.profile = true;
    setForm((f) => ({
      ...f,
      name: f.name || customer.name || '',
      phone: f.phone || customer.phone || '',
    }));
  }, [session.customer]);

  // ---- editing ----------------------------------------------------------------------------
  const update = (field: FormField, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (errors[field]) setErrors(({ [field]: _gone, ...rest }) => rest);
    if (failure) setFailure(null);
  };

  const field = (name: FormField) => ({
    value: form[name],
    onChangeText: (value: string) => update(name, value),
    error: errors[name] ?? null,
    ref: (input: InputRef | null) => {
      inputs.current[name] = input;
    },
  });

  const focusNext = (name: FormField) => () => inputs.current[name]?.focus();

  const applyCode = () => {
    setCode(typedCode.trim());
    setFailure(null);
  };
  const applyReferral = () => {
    setReferralCode(typedReferral.trim());
    setFailure(null);
  };
  const removeReferral = () => {
    setReferralCode('');
    setTypedReferral('');
  };
  const removeCode = () => {
    setCode('');
    setTypedCode('');
  };

  /** Field errors on a saved address show its fields, so the shopper can fix them. */
  const showErrors = (fields: FieldErrors) => {
    setErrors(fields);
    const onAddress = (Object.keys(fields) as (keyof FieldErrors)[]).some(
      (f) => SECTION_OF[f] === 'address',
    );
    if (onAddress && savedId !== null) setSavedId(null);
  };

  const scrollToFirst = (fields: FieldErrors) => {
    const first = SECTION_ORDER.find((s) =>
      (Object.keys(fields) as (keyof FieldErrors)[]).some((f) => SECTION_OF[f] === s),
    );
    const y = first ? sectionY.current[first] : undefined;
    if (y !== undefined)
      scroll.current?.scrollTo({ y: Math.max(0, y - spacing[2]), animated: true });
  };

  // ---- placing the order -------------------------------------------------------------------
  const place = async () => {
    if (!quote || placing || quoting) return;
    const check = checkForm(form, needsEmail(quote));
    if (!validRate) check.rateId = 'Choose a delivery option for your address.';
    if (!method) check.paymentMethod = 'No payment method is offered right now.';
    if (Object.keys(check).length > 0) {
      showErrors(check);
      setFailure(null);
      scrollToFirst(check);
      AccessibilityInfo.announceForAccessibility(
        'Some details are missing. Check the marked fields.',
      );
      return;
    }
    const body = buildCheckoutRequest(form, quote, validRate!, method!);
    const serialized = JSON.stringify(body);
    // The same order sent again (a retry) keeps its key; a changed order gets a new one.
    if (attempt.current.body !== serialized) {
      attempt.current = { body: serialized, key: newIdempotencyKey() };
    }
    setPlacing(true);
    setFailure(null);
    setPriceNotice(null);
    try {
      const result = await placeOrder(body, attempt.current.key);
      if (!quote.signedIn) {
        await guestOrders.add({
          orderId: result.orderId,
          number: result.number,
          accessToken: result.accessToken,
          placedAt: new Date().toISOString(),
        });
      }
      if (saveAddress && signedIn && savedId === null) {
        try {
          await createAddress({
            name: body.name,
            phone: body.phone,
            province: body.province,
            district: body.district,
            municipality: body.municipality,
            street: body.street,
            landmark: body.landmark ?? null,
          });
          void queryClient.invalidateQueries({ queryKey: queryKeys.addresses });
        } catch {
          // The order is placed either way; only the address is not kept.
        }
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.cart });
      void invalidateOrder(queryClient, result.orderId);
      const guestToken = quote.signedIn ? null : result.accessToken;
      if (isOnlineMethod(body.paymentMethod)) {
        router.replace(payOrderHref(result.orderId, guestToken, { from: 'checkout' }));
      } else {
        router.replace(confirmationHref(result.orderId));
      }
    } catch (error) {
      const next = describePlaceError(error);
      setFailure(next);
      showErrors(next.fields);
      if (Object.keys(next.fields).length > 0) scrollToFirst(next.fields);
      if (next.reviewBag) void queryClient.invalidateQueries({ queryKey: queryKeys.cart });
      if (next.requote) {
        const before = quote.total;
        const fresh = await quoteQuery.refetch();
        const after = fresh.data?.total;
        if (after && (after.amount !== before.amount || after.currency !== before.currency)) {
          setPriceNotice(`The total is now ${formatMoney(after)} (it was ${formatMoney(before)}).`);
        }
      }
      setPlacing(false);
      AccessibilityInfo.announceForAccessibility(next.message);
    }
  };

  // ---- states before the form --------------------------------------------------------------
  const header = <Header title="Checkout" back />;

  if (!quote) {
    return (
      <Screen header={header}>
        {quoteQuery.isError ? (
          <ErrorState
            error={quoteQuery.error}
            title="Checkout could not be loaded"
            onRetry={() => void quoteQuery.refetch()}
          />
        ) : (
          <CheckoutSkeleton />
        )}
      </Screen>
    );
  }
  if (quote.lines.length === 0) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="bag-handle-outline"
          title="Your bag is empty"
          message="Add something to your bag to check out."
          action={{ label: 'Continue shopping', onPress: () => router.dismissTo('/') }}
        />
      </Screen>
    );
  }
  if (!quote.readyForCheckout) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="alert-circle-outline"
          title="Some items in your bag need attention"
          message="An item is out of stock, has less stock than you asked for, or is no longer sold."
          action={{ label: 'Review your bag', onPress: () => router.dismissTo('/cart') }}
        />
      </Screen>
    );
  }

  // ---- the form ------------------------------------------------------------------------------
  const withEmail = needsEmail(quote);
  const addressKnown = Boolean(form.province && quoteDistrict);
  const selected = saved.find((a) => a.id === savedId) ?? null;
  const step = currentStep(form, withEmail, validRate, method);
  const codeError =
    failure?.discountError ?? (settled && code ? discountReason(quote.discountError) : null);
  const applyingCode = quoting && code !== '' && code !== (quote.discount?.code ?? '');
  const offers = splitOffers(quote.discounts, quote.discount);
  const contact = storefront.data?.contact;
  const sectionLayout =
    (name: SectionName) => (event: { nativeEvent: { layout: { y: number } } }) => {
      sectionY.current[name] = event.nativeEvent.layout.y;
    };

  return (
    <Screen header={header}>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View
          style={{
            paddingVertical: spacing[3],
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border,
          }}
        >
          <ProgressSteps steps={STEPS} current={step} />
        </View>
        <ScrollView
          ref={scroll}
          style={styles.fill}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingBottom: spacing[6] }}
          testID="checkout-scroll"
        >
          {!signedIn ? (
            <View style={{ paddingHorizontal: spacing[4], paddingTop: spacing[4] }}>
              <View
                style={[
                  styles.signIn,
                  {
                    backgroundColor: colors.surfaceSunken,
                    borderRadius: 12,
                    padding: spacing[3],
                    gap: spacing[3],
                  },
                ]}
              >
                <View style={styles.fill}>
                  <Text variant="labelSm">Have an account?</Text>
                  <Text variant="footnote" tone="secondary">
                    Sign in for faster checkout with your saved addresses. Or continue as a guest.
                  </Text>
                </View>
                <Button
                  label="Sign in"
                  variant="secondary"
                  size="md"
                  onPress={() => router.push('/sign-in')}
                  accessibilityLabel="Sign in for faster checkout"
                />
              </View>
            </View>
          ) : null}

          <Section title="Contact" step={1} onLayout={sectionLayout('contact')}>
            {withEmail ? (
              <TextField
                label="Email"
                helper="For your order confirmation and updates."
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
                onSubmitEditing={focusNext('name')}
                maxLength={254}
                {...field('email')}
              />
            ) : (
              <Text variant="bodySm" tone="secondary">
                Order updates go to{' '}
                <Text variant="bodySm" tone="primary">
                  {quote.accountEmail}
                </Text>
                .
              </Text>
            )}
            <TextField
              label="Full name"
              autoComplete="name"
              textContentType="name"
              autoCapitalize="words"
              returnKeyType="next"
              onSubmitEditing={focusNext('phone')}
              maxLength={120}
              {...field('name')}
            />
            <TextField
              label="Phone"
              helper="The courier calls this number on delivery."
              keyboardType="phone-pad"
              autoComplete="tel"
              textContentType="telephoneNumber"
              returnKeyType="next"
              maxLength={20}
              {...field('phone')}
            />
          </Section>

          <Section
            title="Delivery address"
            step={2}
            onLayout={sectionLayout('address')}
            aside={
              saved.length > 0 ? (
                <Button
                  label="Change"
                  variant="ghost"
                  size="md"
                  onPress={() => setSheet('address')}
                  accessibilityLabel="Choose a saved address or enter a new one"
                />
              ) : undefined
            }
          >
            {selected ? (
              <View
                style={[
                  styles.addressCard,
                  {
                    borderColor: colors.borderStrong,
                    borderRadius: 8,
                    padding: spacing[3],
                    gap: 2,
                  },
                ]}
                accessible
                accessibilityLabel={`Delivering to ${selected.name}, ${addressLine(selected)}`}
                testID="checkout-selected-address"
              >
                <Text variant="label">{selected.name}</Text>
                <Text variant="bodySm" tone="secondary">
                  {addressLine(selected)}
                </Text>
                {selected.landmark ? (
                  <Text variant="bodySm" tone="secondary">
                    Near {selected.landmark}
                  </Text>
                ) : null}
                <Text variant="bodySm" tone="secondary">
                  {selected.phone}
                </Text>
              </View>
            ) : (
              <>
                <SelectField
                  label="Province"
                  value={form.province}
                  placeholder="Choose a province"
                  error={errors.province}
                  onPress={() => setSheet('province')}
                  testID="checkout-province"
                />
                <TextField
                  label="District"
                  autoCapitalize="words"
                  returnKeyType="next"
                  onSubmitEditing={focusNext('municipality')}
                  onBlur={() => setQuoteDistrict(form.district.trim())}
                  maxLength={80}
                  {...field('district')}
                />
                <TextField
                  label="Municipality"
                  helper="Municipality or rural municipality."
                  autoCapitalize="words"
                  returnKeyType="next"
                  onSubmitEditing={focusNext('street')}
                  maxLength={120}
                  {...field('municipality')}
                />
                <TextField
                  label="Street, ward or area"
                  autoComplete="street-address"
                  textContentType="fullStreetAddress"
                  returnKeyType="next"
                  onSubmitEditing={focusNext('landmark')}
                  maxLength={200}
                  {...field('street')}
                />
                <TextField
                  label="Landmark (optional)"
                  helper="Something near you that the courier can find."
                  returnKeyType="done"
                  maxLength={200}
                  {...field('landmark')}
                />
                {signedIn ? (
                  <View style={[styles.between, { gap: spacing[3], minHeight: 44 }]}>
                    <Text variant="body" style={styles.fill} nativeID="save-address-label">
                      Save this address to my account
                    </Text>
                    <Switch
                      value={saveAddress}
                      onValueChange={setSaveAddress}
                      accessibilityLabel="Save this address to my account"
                      trackColor={{ true: colors.accent, false: colors.borderStrong }}
                    />
                  </View>
                ) : null}
              </>
            )}
          </Section>

          <Section title="Delivery" step={3} onLayout={sectionLayout('delivery')}>
            {quote.deliveryOptions.length > 0 ? (
              <View accessibilityRole="radiogroup" style={{ gap: spacing[2] }}>
                {quote.deliveryOptions.map((option) => (
                  <RadioRow
                    key={option.rateId}
                    label={option.rateName}
                    description={option.zoneName}
                    selected={option.rateId === validRate}
                    onPress={() => {
                      setRateId(option.rateId);
                      if (errors.rateId) setErrors(({ rateId: _r, ...rest }) => rest);
                    }}
                    trailing={
                      <Text variant="label" tabular>
                        {formatMoney(option.price)}
                      </Text>
                    }
                    testID={`rate-${option.rateId}`}
                  />
                ))}
              </View>
            ) : addressKnown && quoting ? (
              <SkeletonGroup label="Looking up delivery options" style={{ gap: spacing[2] }}>
                <Skeleton height={56} />
                <Skeleton height={56} />
              </SkeletonGroup>
            ) : (
              <Text variant="body" tone="secondary">
                {addressKnown
                  ? `This store does not deliver to ${quoteDistrict} yet. Check the district, or choose another address.`
                  : 'Enter your province and district to see delivery options.'}
              </Text>
            )}
            {errors.rateId ? (
              <Text variant="footnote" tone="danger" accessibilityRole="alert">
                {errors.rateId}
              </Text>
            ) : null}
          </Section>

          <Section title="Discount code">
            {quote.discount ? (
              <Notice tone="success" title={`Code ${quote.discount.code} applied`}>
                <Text variant="footnote" tone="secondary" tabular>
                  You save {formatMoney(quote.discount.amount)} on your items.
                </Text>
                <Button
                  label="Remove code"
                  variant="ghost"
                  size="md"
                  onPress={removeCode}
                  accessibilityLabel={`Remove code ${quote.discount.code}`}
                  style={{ alignSelf: 'flex-start', marginStart: -spacing[5] }}
                />
              </Notice>
            ) : (
              <View style={[styles.codeRow, { gap: spacing[2] }]}>
                <View style={styles.fill}>
                  <TextField
                    label="Code"
                    value={typedCode}
                    onChangeText={setTypedCode}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={32}
                    returnKeyType="done"
                    onSubmitEditing={applyCode}
                    error={codeError}
                  />
                </View>
                <View style={{ paddingTop: 24 }}>
                  <Button
                    label="Apply"
                    variant="secondary"
                    disabled={!typedCode.trim()}
                    loading={applyingCode}
                    onPress={applyCode}
                    accessibilityLabel="Apply discount code"
                  />
                </View>
              </View>
            )}
          </Section>

          {quote.loyalty && (quote.loyalty.balance > 0 || redeemPoints) ? (
            <Section title="Loyalty points">
              <Text variant="bodySm" tone="secondary" tabular>
                You have {quote.loyalty.balance} points.
                {quote.loyalty.earnPoints > 0
                  ? ` This order earns ${quote.loyalty.earnPoints} once delivered.`
                  : ''}
              </Text>
              {quote.loyalty.maxPoints > 0 || redeemPoints ? (
                <View style={[styles.between, { gap: spacing[3], minHeight: 44 }]}>
                  <Text variant="body" style={styles.fill}>
                    {redeemPoints && quote.loyalty.points > 0
                      ? `Using ${quote.loyalty.points} points (\u2212${formatMoney(quote.loyalty.amount)})`
                      : `Use up to ${quote.loyalty.maxPoints} points`}
                  </Text>
                  <Switch
                    value={redeemPoints !== null}
                    onValueChange={(on) => {
                      setRedeemPoints(on ? Math.max(1, quote.loyalty?.maxPoints ?? 0) : null);
                      setFailure(null);
                    }}
                    accessibilityLabel="Use loyalty points"
                    trackColor={{ true: colors.accent, false: colors.borderStrong }}
                  />
                </View>
              ) : (
                <Text variant="footnote" tone="muted">
                  Points cannot be used on this order yet.
                </Text>
              )}
            </Section>
          ) : null}

          <Section title="Referral code">
            {quote.referral && !quote.referral.refused ? (
              <Notice tone="success" title={`Referral code ${quote.referral.code} applied`}>
                <Button
                  label="Remove referral code"
                  variant="ghost"
                  size="md"
                  onPress={removeReferral}
                  style={{ alignSelf: 'flex-start', marginStart: -spacing[5] }}
                />
              </Notice>
            ) : (
              <View style={[styles.codeRow, { gap: spacing[2] }]}>
                <View style={styles.fill}>
                  <TextField
                    label="Friend's code"
                    value={typedReferral}
                    onChangeText={setTypedReferral}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={8}
                    returnKeyType="done"
                    onSubmitEditing={applyReferral}
                    error={settled && referralCode ? referralReason(quote.referral?.refused) : null}
                  />
                </View>
                <View style={{ paddingTop: 24 }}>
                  <Button
                    label="Apply"
                    variant="secondary"
                    disabled={!typedReferral.trim()}
                    onPress={applyReferral}
                    accessibilityLabel="Apply referral code"
                  />
                </View>
              </View>
            )}
          </Section>

          <Section title="Payment" step={4} onLayout={sectionLayout('payment')}>
            <View accessibilityRole="radiogroup" style={{ gap: spacing[2] }}>
              {quote.paymentMethods.map((m) => (
                <RadioRow
                  key={m}
                  label={PAYMENT_LABELS[m]}
                  icon={METHOD_ICONS[m]}
                  description={
                    isOnlineMethod(m)
                      ? `You pay on ${PROVIDER_NAMES[m]}'s secure page, then come back here.`
                      : m === 'cod'
                        ? 'Pay in cash when your order arrives.'
                        : 'Transfer the total to the store’s bank account.'
                  }
                  selected={m === method}
                  onPress={() => {
                    setChosenMethod(m);
                    if (errors.paymentMethod) setErrors(({ paymentMethod: _p, ...rest }) => rest);
                  }}
                  testID={`method-${m}`}
                >
                  {m === 'bank_transfer' && quote.bankTransferInstructions ? (
                    <View
                      style={{
                        backgroundColor: colors.surfaceSunken,
                        borderRadius: 8,
                        padding: spacing[3],
                        gap: spacing[1],
                      }}
                    >
                      <Text variant="bodySm" selectable>
                        {quote.bankTransferInstructions}
                      </Text>
                      <Text variant="footnote" tone="secondary">
                        Quote your order number with the payment. You will see it after you place
                        the order.
                      </Text>
                    </View>
                  ) : null}
                </RadioRow>
              ))}
            </View>
            {errors.paymentMethod ? (
              <Text variant="footnote" tone="danger" accessibilityRole="alert">
                {errors.paymentMethod}
              </Text>
            ) : null}
          </Section>

          <Section title="Summary" step={5}>
            <View style={{ gap: spacing[3] }}>
              {quote.lines.map((line) => (
                <View key={line.id} style={[styles.lineRow, { gap: spacing[3] }]}>
                  <CartLineThumb line={line} width={48} />
                  <View style={styles.fill}>
                    <Text variant="bodySm" numberOfLines={2}>
                      {line.quantity} × {line.productTitle}
                    </Text>
                    {line.variantLabel ? (
                      <Text variant="footnote" tone="secondary">
                        {line.variantLabel}
                      </Text>
                    ) : null}
                  </View>
                  {line.lineTotal ? (
                    <Text variant="bodySm" tabular>
                      {formatMoney(line.lineTotal)}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
            <View
              style={{ gap: spacing[1], marginTop: spacing[2], opacity: quoting ? 0.5 : 1 }}
              accessibilityState={{ busy: quoting }}
            >
              <SummaryRow label="Subtotal" value={formatMoney(quote.subtotal)} />
              {offers.deductions.map((offer, i) => (
                <SummaryRow
                  key={`${offer.kind}-${offer.name}-${i}`}
                  label={offer.kind === 'code' ? `Discount (${offer.name})` : offer.name}
                  value={`\u2212${formatMoney(offer.amount)}`}
                  tone="success"
                />
              ))}
              <SummaryRow
                label={
                  offers.freeShipping[0] ? `Delivery (${offers.freeShipping[0].name})` : 'Delivery'
                }
                value={
                  quote.freeShipping && quote.delivery
                    ? 'Free'
                    : quote.delivery
                      ? formatMoney(quote.delivery)
                      : 'Choose an option'
                }
                {...(quote.freeShipping && quote.delivery ? { tone: 'success' as const } : {})}
              />
              <SummaryRow label="Total" value={formatMoney(quote.total)} strong />
            </View>
          </Section>
        </ScrollView>

        <View
          style={[
            styles.footer,
            {
              backgroundColor: colors.bg,
              borderTopColor: colors.border,
              paddingHorizontal: spacing[4],
              paddingTop: spacing[3],
              paddingBottom: Math.max(insets.bottom, spacing[3]),
              gap: spacing[2],
            },
          ]}
        >
          {priceNotice ? (
            <Notice tone="warning" title="The total changed" testID="checkout-price-notice">
              <Text variant="footnote" tone="secondary">
                {priceNotice} Check it, then place the order again.
              </Text>
            </Notice>
          ) : failure ? (
            <Notice tone="danger" testID="checkout-failure">
              <Text variant="footnote">{failure.message}</Text>
              {failure.contactStore && (contact?.phone || contact?.email) ? (
                <Text variant="footnote" tone="secondary" selectable>
                  {[contact.phone, contact.email].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              {failure.reviewBag ? (
                <Button
                  label="Review your bag"
                  variant="ghost"
                  size="md"
                  onPress={() => router.dismissTo('/cart')}
                  style={{ alignSelf: 'flex-start', marginStart: -spacing[5] }}
                />
              ) : null}
            </Notice>
          ) : null}
          <View style={styles.between}>
            <Text variant="labelSm" tone="secondary">
              {quote.delivery ? 'Total' : 'Total before delivery'}
            </Text>
            <Text variant="titleSm" tabular style={{ opacity: quoting ? 0.5 : 1 }}>
              {formatMoney(quote.total)}
            </Text>
          </View>
          <Button
            label={method && isOnlineMethod(method) ? `Place order and pay` : 'Place order'}
            size="xl"
            fullWidth
            icon="lock-closed-outline"
            loading={placing}
            disabled={quoting && !placing}
            onPress={() => void place()}
            accessibilityHint={
              method && isOnlineMethod(method)
                ? `Places the order, then opens ${PROVIDER_NAMES[method]} to pay`
                : undefined
            }
            testID="checkout-place"
          />
        </View>
      </KeyboardAvoidingView>

      <BottomSheet visible={sheet === 'province'} onClose={() => setSheet(null)} title="Province">
        <View accessibilityRole="radiogroup">
          {NEPAL_PROVINCES.map((p) => (
            <ListRow
              key={p}
              title={p}
              chevron={false}
              trailing={form.province === p ? <Text tone="accent">Selected</Text> : undefined}
              onPress={() => {
                update('province', p);
                setSheet(null);
              }}
              testID={`province-${p}`}
            />
          ))}
        </View>
      </BottomSheet>

      <BottomSheet visible={sheet === 'address'} onClose={() => setSheet(null)} title="Deliver to">
        <View accessibilityRole="radiogroup" style={{ gap: spacing[2] }}>
          {saved.map((a) => (
            <RadioRow
              key={a.id}
              label={a.isDefault ? `${a.name} (default)` : a.name}
              description={`${addressLine(a)} · ${a.phone}`}
              selected={a.id === savedId}
              onPress={() => {
                choose(a);
                setSheet(null);
              }}
              testID={`address-${a.id}`}
            />
          ))}
          <RadioRow
            label="A new address"
            icon="add-circle-outline"
            selected={savedId === null}
            onPress={() => {
              choose(null);
              setSheet(null);
            }}
            testID="address-new"
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  signIn: { flexDirection: 'row', alignItems: 'center' },
  addressCard: { borderWidth: StyleSheet.hairlineWidth * 2 },
  codeRow: { flexDirection: 'row', alignItems: 'flex-start' },
  lineRow: { flexDirection: 'row', alignItems: 'center' },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
});
