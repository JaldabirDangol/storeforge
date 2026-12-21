/**
 * Adds a sign-in email or number to the signed-in account: the new one gets a code, the code
 * comes back. The API refuses with 403 SIGN_IN_AGAIN when the sign-in is older than 10 minutes,
 * and 409 IDENTIFIER_IN_USE when another account holds it (accounts are never merged).
 */
import { useState } from 'react';
import { View } from 'react-native';
import { isApiError } from '@/api';
import { Button, TextField, useTheme } from '@/ui';
import type { Profile } from '../api';
import { identity } from '../api';
import { accountErrorMessage, type Channel } from '../errors';
import { displayPhone, emailProblem, phoneProblem } from '../identifiers';
import { useCountdown } from '../useCountdown';
import { CodeStep } from './CodeStep';

export interface AddIdentifierProps {
  channel: Channel;
  label: string;
  onDone: (profile: Profile) => void;
  onCancel: () => void;
  /** 403 SIGN_IN_AGAIN: the screen asks the shopper to sign in again. */
  onSignInAgain: () => void;
}

export function AddIdentifier({
  channel,
  label,
  onDone,
  onCancel,
  onSignInAgain,
}: AddIdentifierProps) {
  const { spacing } = useTheme();
  const [value, setValue] = useState('');
  const [step, setStep] = useState<'enter' | 'code'>('enter');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const countdown = useCountdown();

  function fail(failure: unknown) {
    if (isApiError(failure) && failure.code === 'SIGN_IN_AGAIN') {
      onSignInAgain();
      return;
    }
    if (isApiError(failure) && failure.isRateLimited) countdown.start(failure.retryAfter ?? 60);
    setError(accountErrorMessage(failure, channel));
  }

  async function send(again: boolean) {
    const problem = channel === 'phone' ? phoneProblem(value) : emailProblem(value);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (channel === 'phone') await identity.requestPhoneCode(value);
      else await identity.requestEmailCode(value);
      setStep('code');
      setCode('');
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
      const profile =
        channel === 'phone'
          ? await identity.addPhone(value, full)
          : await identity.addEmail(value, full);
      onDone(profile);
    } catch (failure) {
      setCode('');
      fail(failure);
      setBusy(false);
    }
  }

  if (step === 'code') {
    const shown = channel === 'phone' ? displayPhone(value) || value.trim() : value.trim();
    return (
      <CodeStep
        intro={`We sent a 6-digit code to ${shown}. It works for 10 minutes.`}
        codeLabel={`6-digit code sent to ${shown}`}
        code={code}
        onChange={(next) => {
          setCode(next);
          if (error) setError(null);
        }}
        onSubmit={(full) => void confirm(full)}
        submitLabel="Confirm"
        busy={busy}
        error={error}
        notice={notice}
        resendIn={countdown.seconds}
        onResend={() => void send(true)}
        back={{ label: 'Cancel', onPress: onCancel }}
      />
    );
  }

  return (
    <View style={{ gap: spacing[3] }}>
      <TextField
        label={label}
        value={value}
        onChangeText={(text) => {
          setValue(text);
          if (error) setError(null);
        }}
        error={error}
        autoFocus
        {...(channel === 'phone'
          ? {
              keyboardType: 'phone-pad' as const,
              textContentType: 'telephoneNumber' as const,
              autoComplete: 'tel' as const,
              placeholder: '98XXXXXXXX',
              maxLength: 24,
            }
          : {
              keyboardType: 'email-address' as const,
              textContentType: 'emailAddress' as const,
              autoComplete: 'email' as const,
              autoCapitalize: 'none' as const,
              autoCorrect: false,
              placeholder: 'name@example.com',
              maxLength: 254,
            })}
        returnKeyType="send"
        onSubmitEditing={() => void send(false)}
      />
      <View style={{ flexDirection: 'row', gap: spacing[2] }}>
        <Button
          label="Send code"
          size="md"
          loading={busy}
          disabled={countdown.seconds > 0}
          onPress={() => void send(false)}
          style={{ flex: 1 }}
        />
        <Button label="Cancel" size="md" variant="ghost" disabled={busy} onPress={onCancel} />
      </View>
    </View>
  );
}
