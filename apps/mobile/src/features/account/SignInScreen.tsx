/**
 * Sign in or create an account with a code (screens.md, "Sign in"): an email address, or a
 * Nepali mobile number where the store sends texts, then the 6-digit code it receives. The answer
 * after the first step is the same whether or not an account exists, so the screen never says
 * which.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import Animated, { FadeIn, FadeInRight } from 'react-native-reanimated';
import { isApiError } from '@/api';
import { useStorefront } from '@/data';
import { useSession } from '@/state';
import {
  EmptyState,
  Header,
  IconButton,
  Screen,
  Text,
  TextField,
  Button,
  notifyHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { requestSignInCode, useSignInMethods, verifySignInCode } from './api';
import { CodeStep } from './components/CodeStep';
import { SegmentedTabs } from './components/SegmentedTabs';
import { accountErrorMessage, type Channel } from './errors';
import { displayPhone, emailProblem, phoneProblem } from './identifiers';
import { safeNext } from './navigation';
import { useCountdown } from './useCountdown';

/** Seconds before "Send a new code" comes back; the API's limits still decide. */
export const RESEND_WAIT = 60;

function leave(next: string | null) {
  if (router.canGoBack()) {
    router.back();
    if (next) router.navigate(next);
  } else {
    router.replace(next ?? '/');
  }
}

export function SignInScreen() {
  const params = useLocalSearchParams<{ next?: string }>();
  const next = safeNext(params.next);
  const { spacing, motion } = useTheme();
  const session = useSession();
  const toast = useToast();
  const storefront = useStorefront();
  const methods = useSignInMethods();

  // Until the store answers, email is offered (every store has it); a failed lookup keeps email.
  const offersEmail = methods.data?.email ?? true;
  const offersPhone = methods.data?.phone ?? false;

  const [channel, setChannel] = useState<Channel>('email');
  const [step, setStep] = useState<'enter' | 'code'>('enter');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const countdown = useCountdown();

  useEffect(() => {
    if (methods.data && !methods.data.email && methods.data.phone) setChannel('phone');
  }, [methods.data]);

  const value = channel === 'phone' ? phone : email;
  const shown = channel === 'phone' ? displayPhone(phone) || phone.trim() : email.trim();

  function switchChannel(nextChannel: Channel) {
    setChannel(nextChannel);
    setFieldError(null);
    setError(null);
    setNotice(null);
  }

  async function send(again: boolean) {
    const problem = channel === 'phone' ? phoneProblem(phone) : emailProblem(email);
    if (problem) {
      setFieldError(problem);
      return;
    }
    setSending(true);
    setFieldError(null);
    setError(null);
    setCodeError(null);
    setNotice(null);
    try {
      await requestSignInCode(channel, value);
      setCode('');
      setStep('code');
      countdown.start(RESEND_WAIT);
      if (again) setNotice('We sent a new code. Only the newest code works.');
    } catch (failure) {
      const message = accountErrorMessage(failure, channel);
      if (isApiError(failure) && failure.isRateLimited) {
        countdown.start(failure.retryAfter ?? RESEND_WAIT);
      }
      if (isApiError(failure) && failure.code === 'SMS_NOT_AVAILABLE') {
        setStep('enter');
        setChannel('email');
        setError(message);
      } else if (step === 'code') {
        setCodeError(message);
      } else if (isApiError(failure) && failure.code === 'VALIDATION_FAILED') {
        setFieldError(message);
      } else {
        setError(message);
      }
    } finally {
      setSending(false);
    }
  }

  async function verify(full: string) {
    if (verifying || full.length !== 6) return;
    setVerifying(true);
    setCodeError(null);
    setNotice(null);
    try {
      const result = await verifySignInCode(channel, value, full);
      if (!result.token) throw new Error('The sign-in answer had no session token');
      await session.signIn(result.token, result.customer);
      notifyHaptic('success');
      toast.show({ message: 'You are signed in', tone: 'success' });
      leave(next);
    } catch (failure) {
      setCode('');
      setCodeError(accountErrorMessage(failure, channel));
      if (isApiError(failure) && failure.isRateLimited && failure.retryAfter) {
        countdown.start(failure.retryAfter);
      }
      setVerifying(false);
    }
  }

  const enter = motion.reduced
    ? FadeIn.duration(motion.duration.reduced)
    : FadeInRight.duration(motion.duration.small);

  const header = (
    <Header
      title="Sign in"
      left={
        <IconButton
          icon="close"
          accessibilityLabel="Close"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      }
    />
  );

  if (methods.data && !methods.data.email && !methods.data.phone) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="lock-closed-outline"
          title="Signing in is not available"
          message="This store has turned off accounts for now. You can still shop and check out as a guest."
        />
      </Screen>
    );
  }

  return (
    <Screen header={header} edges={['bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: spacing[4],
            gap: spacing[5],
            paddingBottom: spacing[8],
          }}
        >
          <View style={{ gap: spacing[2] }}>
            <Text variant="titleLg" header>
              {step === 'code' ? 'Enter your code' : 'Sign in or create an account'}
            </Text>
            {step === 'enter' ? (
              <Text variant="body" tone="secondary">
                {storefront.data?.name ? `Welcome to ${storefront.data.name}. ` : ''}New here? The
                same steps create your account. We send you a code, so there is no password to
                remember.
              </Text>
            ) : null}
          </View>

          {error ? (
            <Text
              variant="bodySm"
              tone="danger"
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
            >
              {error}
            </Text>
          ) : null}

          {step === 'enter' ? (
            <Animated.View key={`enter-${channel}`} entering={enter} style={{ gap: spacing[4] }}>
              {offersEmail && offersPhone ? (
                <SegmentedTabs
                  accessibilityLabel="Sign in with"
                  value={channel}
                  onChange={switchChannel}
                  options={[
                    { value: 'email', label: 'Email' },
                    { value: 'phone', label: 'Mobile number' },
                  ]}
                />
              ) : null}
              {channel === 'phone' ? (
                <TextField
                  key="phone"
                  label="Mobile number"
                  value={phone}
                  onChangeText={(text) => {
                    setPhone(text);
                    if (fieldError) setFieldError(null);
                  }}
                  error={fieldError}
                  helper="A Nepali mobile number, such as 98XXXXXXXX. We text you a code."
                  placeholder="98XXXXXXXX"
                  keyboardType="phone-pad"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  maxLength={24}
                  returnKeyType="send"
                  onSubmitEditing={() => void send(false)}
                  autoFocus
                  testID="sign-in-phone"
                />
              ) : (
                <TextField
                  key="email"
                  label="Email"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (fieldError) setFieldError(null);
                  }}
                  error={fieldError}
                  placeholder="name@example.com"
                  keyboardType="email-address"
                  textContentType="emailAddress"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={254}
                  returnKeyType="send"
                  onSubmitEditing={() => void send(false)}
                  autoFocus
                  testID="sign-in-email"
                />
              )}
              <Button
                label={channel === 'phone' ? 'Text me a code' : 'Email me a code'}
                loading={sending}
                disabled={countdown.seconds > 0 && Boolean(error)}
                onPress={() => void send(false)}
                fullWidth
                testID="sign-in-send"
              />
            </Animated.View>
          ) : (
            <Animated.View key="code" entering={enter}>
              <CodeStep
                intro={`If ${shown} can sign in, we've sent a 6-digit code ${
                  channel === 'phone' ? 'by text' : 'to it'
                }. It works for 10 minutes.`}
                codeLabel={`6-digit code sent to ${shown}`}
                code={code}
                onChange={(next) => {
                  setCode(next);
                  if (codeError) setCodeError(null);
                }}
                onSubmit={(full) => void verify(full)}
                submitLabel="Sign in"
                busy={verifying}
                error={codeError}
                notice={notice}
                resendIn={countdown.seconds}
                resendBusy={sending}
                onResend={() => void send(true)}
                back={{
                  label: channel === 'phone' ? 'Use another number' : 'Use another email',
                  onPress: () => {
                    setStep('enter');
                    setCode('');
                    setCodeError(null);
                    setNotice(null);
                  },
                }}
              />
            </Animated.View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}
