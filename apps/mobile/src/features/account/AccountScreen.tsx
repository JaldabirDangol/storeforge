/**
 * The Account tab. Signed out: a welcome card to sign in, the guest orders saved on this phone,
 * and the store's help and pages. Signed in: who they are, then grouped rows for orders, returns,
 * addresses, wishlist, profile, devices, settings, help, the store's pages, sign out and delete.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useStorefront, useWishlist } from '@/data';
import { useSession } from '@/state';
import {
  Button,
  Header,
  Icon,
  LargeTitle,
  ListRow,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  useCollapsingHeader,
  useTheme,
  useToast,
} from '@/ui';
import { useDeviceOrders } from '../orders/device-orders';
import { DeviceOrderCard } from '../orders/OrderCard';
import { ConfirmSheet } from './components/ConfirmSheet';
import { RowGroup, Section } from './components/Card';
import { StoreInfo } from './components/StoreInfo';
import { displayPhone } from './identifiers';

export function AccountScreen() {
  const { status, isSignedIn } = useSession();
  const { scrollY, onScroll } = useCollapsingHeader();
  const { spacing } = useTheme();
  return (
    <Screen header={<Header variant="large" title="Account" scrollY={scrollY} />}>
      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: spacing[10] }}
      >
        <LargeTitle title="Account" />
        <View style={{ paddingHorizontal: spacing[4], gap: spacing[6], paddingTop: spacing[2] }}>
          {status === 'loading' ? (
            <SkeletonGroup label="Loading your account" style={{ gap: spacing[3] }}>
              <Skeleton height={88} radius="lg" />
              <Skeleton height={224} radius="lg" />
            </SkeletonGroup>
          ) : isSignedIn ? (
            <SignedIn />
          ) : (
            <SignedOut />
          )}
          <StoreInfo />
        </View>
      </Animated.ScrollView>
    </Screen>
  );
}

function SignedOut() {
  const { colors, spacing, radii } = useTheme();
  const storefront = useStorefront();
  const device = useDeviceOrders();
  const orders = device.data ?? [];
  return (
    <>
      <View
        style={{
          padding: spacing[5],
          gap: spacing[3],
          borderRadius: radii.lg,
          backgroundColor: colors.accentSubtle,
        }}
      >
        <View style={[styles.avatar, { backgroundColor: colors.surface }]}>
          <Icon name="person-outline" size="lg" color="accent" />
        </View>
        <Text variant="title" header>
          {storefront.data?.name ? `Welcome to ${storefront.data.name}` : 'Welcome'}
        </Text>
        <Text variant="body" tone="secondary">
          Sign in to follow your orders, save addresses for a faster checkout and keep your wishlist
          on every device. New here? The same steps create your account.
        </Text>
        <Button
          label="Sign in or create an account"
          onPress={() => router.push('/sign-in')}
          fullWidth
          testID="account-sign-in"
        />
      </View>
      {orders.length > 0 ? (
        <View style={{ gap: spacing[2] }}>
          <Text variant="labelSm" tone="secondary" header style={{ paddingHorizontal: spacing[1] }}>
            Orders on this phone
          </Text>
          {orders.map((order) => (
            <DeviceOrderCard
              key={order.orderId}
              number={order.number}
              placedAt={order.placedAt}
              onPress={() => router.push(`/orders/${encodeURIComponent(order.orderId)}`)}
            />
          ))}
        </View>
      ) : null}
      <Section padded={false}>
        <RowGroup>
          <ListRow
            icon="return-down-back-outline"
            title="Returns"
            subtitle="Returns of orders placed on this phone"
            onPress={() => router.push('/returns')}
          />
          <ListRow
            icon="notifications-outline"
            title="Notifications & security"
            onPress={() => router.push('/account/settings')}
          />
        </RowGroup>
      </Section>
    </>
  );
}

function SignedIn() {
  const { colors, spacing } = useTheme();
  const { customer, signOut } = useSession();
  const wishlist = useWishlist();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const name = customer?.name?.trim() || null;
  const contact = [customer?.email, displayPhone(customer?.signInPhone ?? customer?.phone)].filter(
    (v): v is string => Boolean(v),
  );
  const initial = (name ?? customer?.email ?? '?').slice(0, 1).toUpperCase();

  async function confirmSignOut() {
    setBusy(true);
    try {
      await signOut();
      setAsking(false);
      toast.show({ message: 'You are signed out' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View
        accessible
        accessibilityLabel={[name ?? 'Your account', ...contact].join(', ')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[4] }}
      >
        <View style={[styles.avatar, { backgroundColor: colors.accentSubtle }]}>
          {customer ? (
            <Text variant="title" tone="accent">
              {initial}
            </Text>
          ) : (
            <Skeleton width={56} height={56} radius="full" />
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text variant="titleSm" numberOfLines={1}>
            {name ?? 'Your account'}
          </Text>
          {contact.map((line) => (
            <Text key={line} variant="bodySm" tone="secondary" numberOfLines={1}>
              {line}
            </Text>
          ))}
        </View>
      </View>

      <Section title="Shopping" padded={false}>
        <RowGroup>
          <ListRow icon="receipt-outline" title="Orders" onPress={() => router.push('/orders')} />
          <ListRow
            icon="return-down-back-outline"
            title="Returns"
            onPress={() => router.push('/returns')}
          />
          <ListRow
            icon="location-outline"
            title="Addresses"
            onPress={() => router.push('/addresses')}
          />
          <ListRow
            icon="heart-outline"
            title="Wishlist"
            trailing={
              wishlist.count > 0 ? (
                <Text variant="bodySm" tone="secondary" tabular>
                  {wishlist.count}
                </Text>
              ) : undefined
            }
            onPress={() => router.navigate('/wishlist')}
          />
        </RowGroup>
      </Section>

      <Section title="Account" padded={false}>
        <RowGroup>
          <ListRow
            icon="person-outline"
            title="Profile"
            subtitle="Name, phone and how you sign in"
            onPress={() => router.push('/account/profile')}
          />
          <ListRow
            icon="phone-portrait-outline"
            title="Signed-in devices"
            onPress={() => router.push('/account/sessions')}
          />
          <ListRow
            icon="notifications-outline"
            title="Notifications & security"
            onPress={() => router.push('/account/settings')}
          />
        </RowGroup>
      </Section>

      <Section padded={false}>
        <RowGroup>
          <ListRow
            icon="log-out-outline"
            title="Sign out"
            chevron={false}
            onPress={() => setAsking(true)}
            testID="account-sign-out"
          />
          <ListRow
            icon="trash-outline"
            title="Delete account"
            destructive
            onPress={() => router.push('/account/delete')}
          />
        </RowGroup>
      </Section>

      <ConfirmSheet
        visible={asking}
        title="Sign out?"
        message="Your bag and wishlist stay in your account for the next time you sign in."
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        busy={busy}
        onConfirm={() => void confirmSignOut()}
        onClose={() => setAsking(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
