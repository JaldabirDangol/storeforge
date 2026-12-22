/**
 * Delete the account (authentication.md, "Erasure"): say what goes and what the store keeps, send
 * a code (`POST /store/me/deletion/code`), take it back (`POST /store/me/deletion { code }`), then
 * clean up on this phone and say goodbye. 409 ACCOUNT_HAS_OPEN_ORDERS while an order is not
 * delivered or paid, or a refund is owed.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { isApiError } from '@/api';
import { useStorefront } from '@/data';
import { unregisterPushToken } from '@/features/push';
import { tokens, useIsOffline, useSession } from '@/state';
import { Button, Header, Icon, Screen, Text, notifyHaptic, useTheme } from '@/ui';
import { deletion } from './api';
import { Section } from './components/Card';
import { CodeStep } from './components/CodeStep';
import { OfflineBanner } from './components/OfflineBanner';
import { SignInRequired } from './components/SignInRequired';
import { accountErrorMessage } from './errors';
import { useCountdown } from './useCountdown';

type Step = 'explain' | 'code' | 'done';

const DELETED = [
  'Your profile, sign-in email and number',
  'Saved addresses and your wishlist',
  'Your reviews',
  'Every signed-in device, and the links in your order emails',
];
const KEPT = [
  'Order numbers, dates, items, amounts and payments, for the store’s accounts',
  'The province and district of past orders. Your name, email, phone number, street and area are removed from them',
];

/**
 * After the account is deleted: forget the session token on this phone first (the server has
 * already ended it, so any call with it would answer 401), then stop push for this device, then
 * clear every local trace with the usual sign-out (which, with no token, calls nothing).
 */
export async function cleanUpAfterDeletion(signOut: () => Promise<void>): Promise<void> {
  await tokens.setSession(null);
  try {
    await unregisterPushToken();
  } catch {
    // Push cleanup is best effort; the server deleted the device tokens with the account.
  }
  try {
    await signOut();
  } catch {
    // Nothing is left to clear on the server; the local state was cleared above.
  }
}

export function DeleteAccountScreen() {
  const { status, customer, signOut } = useSession();
  const storefront = useStorefront();
  const { spacing, colors, radii, motion } = useTheme();
  const offline = useIsOffline();
  const countdown = useCountdown();
  const [step, setStep] = useState<Step>('explain');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openOrders, setOpenOrders] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const byText = !customer?.email && Boolean(customer?.signInPhone);
  const channel = byText ? 'phone' : 'email';

  const header = <Header title="Delete account" back={step === 'done' ? false : true} />;

  if (step !== 'done' && status === 'signedOut') {
    return (
      <Screen header={header}>
        <SignInRequired
          title="Sign in to delete your account"
          message="Deleting an account needs a code sent to its email or number."
          next="/account/delete"
        />
      </Screen>
    );
  }

  function fail(failure: unknown) {
    if (isApiError(failure) && failure.code === 'ACCOUNT_HAS_OPEN_ORDERS') {
      setOpenOrders(true);
      setStep('explain');
      return;
    }
    if (isApiError(failure) && failure.isRateLimited) countdown.start(failure.retryAfter ?? 60);
    setError(accountErrorMessage(failure, channel));
  }

  async function requestCode(again: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    setOpenOrders(false);
    try {
      await deletion.requestCode();
      setCode('');
      setStep('code');
      countdown.start(60);
      if (again) setNotice('We sent a new code. Only the newest code works.');
    } catch (failure) {
      fail(failure);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(full: string) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await deletion.confirm(full);
    } catch (failure) {
      setCode('');
      fail(failure);
      setBusy(false);
      return;
    }
    notifyHaptic('success');
    setStep('done');
    setBusy(false);
    await cleanUpAfterDeletion(signOut);
  }

  if (step === 'done') {
    return (
      <Screen header={header}>
        <Animated.View
          entering={motion.reduced ? undefined : FadeIn.duration(motion.duration.small)}
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: spacing[8],
            gap: spacing[3],
          }}
          accessibilityLiveRegion="polite"
        >
          <View
            style={{
              width: 72,
              height: 72,
              borderRadius: 36,
              backgroundColor: colors.neutralSubtle,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name="hand-left-outline" size="xl" color="textSecondary" />
          </View>
          <Text variant="title" header align="center">
            Your account is deleted
          </Text>
          <Text variant="body" tone="secondary" align="center">
            Thank you for shopping{storefront.data?.name ? ` with ${storefront.data.name}` : ''}.
            You are signed out on this phone, and you can keep shopping as a guest.
          </Text>
          <Button
            label="Continue shopping"
            onPress={() => router.replace('/')}
            fullWidth
            style={{ marginTop: spacing[3] }}
            testID="goodbye-continue"
          />
        </Animated.View>
      </Screen>
    );
  }

  return (
    <Screen header={header} edges={['bottom']}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing[4], gap: spacing[5], paddingBottom: spacing[10] }}
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner message="You are offline. Connect to delete your account." />
          </View>
        ) : null}
        {step === 'explain' ? (
          <>
            <Text variant="body" tone="secondary">
              Deleting your account cannot be undone. If you shop here again, you start a new
              account.
            </Text>
            <Section title="Deleted">
              {DELETED.map((line) => (
                <Bullet key={line} icon="close-circle-outline" text={line} />
              ))}
            </Section>
            <Section title="Kept by the store">
              {KEPT.map((line) => (
                <Bullet key={line} icon="document-text-outline" text={line} />
              ))}
            </Section>
            {openOrders ? (
              <View
                accessibilityRole="alert"
                style={{
                  padding: spacing[4],
                  borderRadius: radii.lg,
                  backgroundColor: colors.warningSubtle,
                  gap: spacing[2],
                }}
                testID="open-orders"
              >
                <Text variant="bodyStrong">You have an order that is not settled yet</Text>
                <Text variant="body" tone="secondary">
                  An order is not yet delivered or paid for, or a refund is owed to you. You can
                  delete your account once that is settled.
                </Text>
                <Button
                  label="See your orders"
                  variant="secondary"
                  size="md"
                  onPress={() => router.push('/orders')}
                />
              </View>
            ) : null}
            {error ? (
              <Text variant="bodySm" tone="danger" accessibilityRole="alert">
                {error}
              </Text>
            ) : null}
            <View style={{ gap: spacing[2] }}>
              <Button
                label={
                  byText
                    ? 'Text me a code to delete my account'
                    : 'Email me a code to delete my account'
                }
                variant="destructive"
                loading={busy}
                disabled={offline || countdown.seconds > 0}
                onPress={() => void requestCode(false)}
                fullWidth
                testID="delete-request-code"
              />
              <Button
                label="Keep my account"
                variant="ghost"
                onPress={() => router.back()}
                fullWidth
              />
            </View>
          </>
        ) : (
          <CodeStep
            intro={`We ${byText ? 'texted' : 'emailed'} you a 6-digit code${
              byText ? '' : customer?.email ? ` at ${customer.email}` : ''
            }. It works for 10 minutes. Entering it deletes your account.`}
            codeLabel="6-digit code to delete your account"
            code={code}
            onChange={(next) => {
              setCode(next);
              if (error) setError(null);
            }}
            onSubmit={(full) => void confirm(full)}
            submitLabel="Delete my account"
            destructive
            busy={busy}
            error={error}
            notice={notice}
            resendIn={countdown.seconds}
            onResend={() => void requestCode(true)}
            back={{ label: 'Keep my account', onPress: () => router.back() }}
          />
        )}
      </ScrollView>
    </Screen>
  );
}

function Bullet({
  icon,
  text,
}: {
  icon: 'close-circle-outline' | 'document-text-outline';
  text: string;
}) {
  const { spacing } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'flex-start' }}>
      <Icon name={icon} size="sm" color="textSecondary" />
      <Text variant="body" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}
