/**
 * The biometric lock (src/features/security/SecurityGate.tsx shows it). It asks for Face ID,
 * Touch ID or the fingerprint as soon as it opens, with the phone's passcode as the fallback, and
 * offers "Sign out instead". Hardware back does nothing here: the only ways out are unlocking or
 * signing out.
 */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useStorefront } from '@/data/storefront';
import type { AuthResult } from '@/features/security/biometrics';
import { useSecurity } from '@/features/security/SecurityGate';
import { Button, Icon, Screen, Text, useTheme } from '@/ui';

function messageFor(result: AuthResult, method: string): string | null {
  if (result.ok) return null;
  switch (result.reason) {
    case 'cancelled':
      return null;
    case 'lockout':
      return `${capitalise(method)} is locked after too many tries. Unlock your phone with its passcode, then try again.`;
    case 'unavailable':
      return `${capitalise(method)} isn't set up on this phone any more. Set it up again in your phone's settings, or sign out.`;
    default:
      return "That didn't work. Try again.";
  }
}

function capitalise(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function leave() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function LockScreen() {
  const { colors, spacing, radii, motion } = useTheme();
  const { locked, unlock, signOutInstead, authenticating, capability } = useSecurity();
  const storefront = useStorefront();
  const [error, setError] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const autoPrompted = useRef(false);
  const method = capability?.method ?? 'Face ID or fingerprint';
  const storeName = storefront.data?.name;

  // Nothing to do here once unlocked (also for a stale copy of this screen under a newer one).
  useFocusEffect(
    useCallback(() => {
      if (!locked && !signingOut) leave();
    }, [locked, signingOut]),
  );

  // Android back would reveal the screen underneath.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
      return () => subscription.remove();
    }, []),
  );

  const tryUnlock = useCallback(async () => {
    setError(null);
    const result = await unlock();
    setError(messageFor(result, method));
  }, [unlock, method]);

  // Ask straight away, once the app is in the foreground (iOS cancels a prompt raised earlier).
  useEffect(() => {
    if (!locked || autoPrompted.current) return;
    const prompt = () => {
      if (autoPrompted.current) return;
      autoPrompted.current = true;
      void tryUnlock();
    };
    const state: string | null | undefined = AppState.currentState;
    // `unknown` or null at launch on some phones counts as the foreground.
    if (state !== 'background' && state !== 'inactive') {
      prompt();
      return;
    }
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') prompt();
    });
    return () => subscription.remove();
  }, [locked, tryUnlock]);

  const onSignOut = async () => {
    setSigningOut(true);
    // signOut never fails: offline, the local session is cleared anyway.
    await signOutInstead();
    // Back to the first screen: what was open under the lock belonged to the account.
    if (router.canDismiss()) router.dismissAll();
    router.navigate('/');
  };

  const entering = motion.reduced
    ? FadeIn.duration(motion.duration.reduced)
    : FadeInDown.duration(motion.duration.small).easing(motion.easing.out);
  const icon = capability?.icon ?? 'lock-closed-outline';

  return (
    <Screen edges={['top', 'bottom']} padded>
      <Animated.View entering={entering} style={[styles.center, { gap: spacing[3] }]}>
        <View
          style={[
            styles.badge,
            {
              backgroundColor: colors.accentSubtle,
              borderRadius: radii.full,
              marginBottom: spacing[2],
            },
          ]}
        >
          <Icon name="lock-closed" size="xl" color="accent" />
        </View>
        <Text variant="title" header align="center">
          {storeName ? `${storeName} is locked` : 'The app is locked'}
        </Text>
        <Text variant="body" tone="secondary" align="center">
          Unlock with {method} to see your account and orders.
        </Text>
        {error ? (
          <Text
            variant="bodySm"
            tone="danger"
            align="center"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {error}
          </Text>
        ) : null}
      </Animated.View>
      <View style={{ gap: spacing[2], paddingBottom: spacing[4] }}>
        <Button
          label={`Unlock with ${method}`}
          icon={icon}
          size="lg"
          fullWidth
          loading={authenticating}
          disabled={signingOut}
          onPress={() => void tryUnlock()}
          testID="lock-unlock"
        />
        <Button
          label="Sign out instead"
          variant="ghost"
          size="lg"
          fullWidth
          loading={signingOut}
          disabled={authenticating}
          accessibilityHint="Signs you out of your account on this phone"
          onPress={() => void onSignOut()}
          testID="lock-sign-out"
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badge: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center' },
});
