/**
 * Settings: order-update notifications (with the soft prompt, and a way to the phone's settings
 * when the phone blocks them), unlock with Face ID / Touch ID / fingerprint, the appearance (it
 * follows the phone) and the app version. Signed out, only what applies to a guest shows.
 */
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { PushOptIn, usePushSettings } from '@/features/push';
import { useSecurity } from '@/features/security';
import { SwitchRow } from '@/features/security/SwitchRow';
import { useIsOffline } from '@/state/network';
import { useSession } from '@/state/session';
import { Header, ListRow, Screen, Skeleton, Text, useTheme, useToast } from '@/ui';

function Section({
  title,
  footer,
  children,
}: {
  title: string;
  footer?: string;
  children: ReactNode;
}) {
  const { colors, spacing, radii } = useTheme();
  return (
    <View style={{ gap: spacing[2] }}>
      <Text variant="labelSm" tone="secondary" header style={{ paddingHorizontal: spacing[4] }}>
        {title}
      </Text>
      <View
        style={{
          backgroundColor: colors.surface,
          borderColor: colors.border,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderRadius: radii.none,
        }}
      >
        {children}
      </View>
      {footer ? (
        <Text variant="footnote" tone="muted" style={{ paddingHorizontal: spacing[4] }}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

function RowSkeleton() {
  const { spacing } = useTheme();
  return (
    <View
      style={[styles.skeleton, { paddingHorizontal: spacing[4], gap: spacing[3] }]}
      accessibilityLabel="Loading"
    >
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Skeleton width="45%" height={16} />
        <Skeleton width="75%" height={12} />
      </View>
      <Skeleton width={51} height={31} radius="full" />
    </View>
  );
}

function NotificationsSection() {
  const { spacing } = useTheme();
  const push = usePushSettings();
  const offline = useIsOffline();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const turnOff = async () => {
    setBusy(true);
    try {
      const done = await push.disable();
      if (!done) {
        toast.show({
          message: "Couldn't turn off order updates. Check your connection and try again.",
          tone: 'danger',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  let body: ReactNode;
  if (!push.available) {
    body = (
      <ListRow
        icon="notifications-outline"
        title="Order updates"
        subtitle="Notifications aren't available on this device."
      />
    );
  } else if (push.loading) {
    body = <RowSkeleton />;
  } else if (push.enabled) {
    body = (
      <SwitchRow
        icon="notifications-outline"
        title="Order updates"
        subtitle={
          offline
            ? "You're offline. Connect to change this."
            : 'When an order is confirmed, shipped, delivered or cancelled.'
        }
        value
        busy={busy}
        disabled={offline}
        onValueChange={(next) => {
          if (!next) void turnOff();
        }}
        testID="settings-push-switch"
      />
    );
  } else {
    body = (
      <View style={{ padding: spacing[4] }}>
        <PushOptIn variant="plain" ignoreDismissal testID="settings-push-opt-in" />
      </View>
    );
  }
  return <Section title="Notifications">{body}</Section>;
}

function SecuritySection() {
  const security = useSecurity();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const capability = security.capability;
  if (!capability?.available) return null;

  const change = async (next: boolean) => {
    setBusy(true);
    try {
      const result = await security.setEnabled(next);
      if (!result.ok && result.reason !== 'cancelled') {
        toast.show({
          message:
            result.reason === 'lockout'
              ? `${capability.method} is locked. Unlock your phone with its passcode, then try again.`
              : `Couldn't check your ${capability.method}. Try again.`,
          tone: 'danger',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      title="Security"
      footer="Keeps your account and orders hidden from anyone else holding your unlocked phone. You stay signed in."
    >
      <SwitchRow
        icon={capability.icon}
        title={`Unlock with ${capability.method}`}
        subtitle="When you open the app, or come back to it after a minute."
        value={security.enabled}
        busy={busy || security.authenticating}
        onValueChange={(next) => void change(next)}
        testID="settings-biometric-switch"
      />
    </Section>
  );
}

export default function SettingsScreen() {
  const { spacing, scheme } = useTheme();
  const { status, isSignedIn } = useSession();
  const version = Constants.expoConfig?.version ?? null;

  return (
    <Screen header={<Header title="Settings" back />} scroll>
      <View style={{ gap: spacing[6], paddingTop: spacing[4] }}>
        {status === 'loading' ? (
          <Section title="Notifications">
            <RowSkeleton />
          </Section>
        ) : isSignedIn ? (
          <>
            <NotificationsSection />
            <SecuritySection />
          </>
        ) : (
          <Section title="Notifications">
            <ListRow
              icon="notifications-outline"
              title="Order updates"
              subtitle="Sign in to hear when your orders are confirmed, shipped and delivered."
              onPress={() => router.push('/sign-in')}
              accessibilityHint="Opens sign in"
            />
          </Section>
        )}

        <Section title="Appearance">
          <ListRow
            icon={scheme === 'dark' ? 'moon-outline' : 'sunny-outline'}
            title="Follows your phone"
            subtitle={`Light or dark, as set on your phone (now ${scheme}).`}
          />
        </Section>

        <Section title="About">
          <ListRow
            icon="information-circle-outline"
            title="Version"
            subtitle={version ?? 'Unknown'}
          />
        </Section>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  skeleton: { minHeight: 56, flexDirection: 'row', alignItems: 'center' },
});
