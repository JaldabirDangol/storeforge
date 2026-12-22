/**
 * Signed-in devices (`GET /store/me/sessions`): sign one out (`DELETE …/{id}`) or every other one
 * (`POST …/sign-out-others`). This device is signed out with the usual sign-out.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { api, isApiError, unwrap } from '@/api';
import { queryKeys, useIsOffline, useSession } from '@/state';
import {
  Badge,
  Button,
  ErrorState,
  Header,
  Icon,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  useTheme,
  useToast,
} from '@/ui';
import type { Device } from './api';
import { ConfirmSheet } from './components/ConfirmSheet';
import { OfflineBanner } from './components/OfflineBanner';
import { SignInRequired } from './components/SignInRequired';
import { deviceName } from './devices';
import { formatDate } from '../orders/status';

function useDevices(enabled: boolean) {
  return useQuery<Device[]>({
    queryKey: queryKeys.sessions,
    queryFn: async () => (await unwrap(api.GET('/api/v1/store/me/sessions'))).data,
    enabled,
  });
}

export function SessionsScreen() {
  const { status, isSignedIn, signOut } = useSession();
  const { spacing, colors, radii } = useTheme();
  const toast = useToast();
  const offline = useIsOffline();
  const queryClient = useQueryClient();
  const devices = useDevices(isSignedIn);
  const [confirm, setConfirm] = useState<'others' | 'this' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signOutOne = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/store/me/sessions/{id}', { params: { path: { id } } })),
    onSuccess: (_d, id) => {
      queryClient.setQueryData<Device[]>(queryKeys.sessions, (list) =>
        list?.filter((d) => d.id !== id),
      );
      toast.show({ message: 'That device was signed out', tone: 'success' });
    },
    onError: (e) =>
      toast.show({
        message:
          isApiError(e) && e.isNotFound
            ? 'That device was already signed out.'
            : 'The device could not be signed out. Try again.',
        tone: 'danger',
      }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
  });
  const signOutOthers = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/store/me/sessions/sign-out-others')),
    onSuccess: () => {
      setConfirm(null);
      toast.show({ message: 'Every other device was signed out', tone: 'success' });
    },
    onError: () => setError('The other devices could not be signed out. Try again.'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.sessions }),
  });
  const [leaving, setLeaving] = useState(false);

  const header = <Header title="Signed-in devices" back />;
  if (status === 'signedOut') {
    return (
      <Screen header={header}>
        <SignInRequired
          title="Sign in to see your devices"
          message="See where your account is signed in, and sign out anywhere."
          next="/account/sessions"
        />
      </Screen>
    );
  }
  if (devices.isPending) {
    return (
      <Screen header={header}>
        <SkeletonGroup
          label="Loading your devices"
          style={{ padding: spacing[4], gap: spacing[3] }}
        >
          <Skeleton height={76} radius="lg" />
          <Skeleton height={76} radius="lg" />
        </SkeletonGroup>
      </Screen>
    );
  }
  if (devices.isError) {
    return (
      <Screen header={header}>
        <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />
      </Screen>
    );
  }
  const list = [...devices.data].sort((a, b) => Number(b.current) - Number(a.current));
  const others = list.filter((d) => !d.current).length;

  return (
    <Screen header={header}>
      <FlatList
        data={list}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: spacing[4], paddingBottom: spacing[10], gap: spacing[3] }}
        ListHeaderComponent={
          <View style={{ gap: spacing[2] }}>
            {offline ? (
              <View style={{ marginHorizontal: -spacing[4] }}>
                <OfflineBanner />
              </View>
            ) : null}
            <Text variant="body" tone="secondary">
              Your account is signed in on these devices. Sign out any you do not recognise.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const name = deviceName(item.userAgent);
          return (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing[3],
                padding: spacing[4],
                borderRadius: radii.lg,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.surface,
              }}
            >
              <Icon
                name={
                  /iPhone|Android|iPad|App/.test(name)
                    ? 'phone-portrait-outline'
                    : 'desktop-outline'
                }
                size="md"
                color="textSecondary"
              />
              <View
                style={{ flex: 1, gap: 2 }}
                accessible
                accessibilityLabel={`${name}${item.current ? ', this device' : ''}, last active ${formatDate(
                  item.lastSeenAt,
                )}, signed in ${formatDate(item.signedInAt)}`}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
                  <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {name}
                  </Text>
                  {item.current ? <Badge label="This device" tone="accent" /> : null}
                </View>
                <Text variant="bodySm" tone="secondary">
                  Last active {formatDate(item.lastSeenAt)} · signed in{' '}
                  {formatDate(item.signedInAt)}
                </Text>
              </View>
              {item.current ? null : (
                <Button
                  label="Sign out"
                  variant="ghost"
                  size="md"
                  accessibilityLabel={`Sign out ${name}`}
                  disabled={offline || (signOutOne.isPending && signOutOne.variables === item.id)}
                  loading={signOutOne.isPending && signOutOne.variables === item.id}
                  onPress={() => signOutOne.mutate(item.id)}
                />
              )}
            </View>
          );
        }}
        ListFooterComponent={
          <View style={{ gap: spacing[2], marginTop: spacing[3] }}>
            {others > 0 ? (
              <Button
                label="Sign out all other devices"
                variant="secondary"
                disabled={offline}
                onPress={() => {
                  setError(null);
                  setConfirm('others');
                }}
                fullWidth
              />
            ) : null}
            <Button
              label="Sign out of this device"
              variant="ghost"
              onPress={() => setConfirm('this')}
              fullWidth
            />
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={devices.isRefetching}
            onRefresh={() => void devices.refetch()}
          />
        }
      />
      <ConfirmSheet
        visible={confirm === 'others'}
        title="Sign out all other devices?"
        message="Every other phone and browser has to sign in again. This device stays signed in."
        confirmLabel="Sign out others"
        busy={signOutOthers.isPending}
        error={error}
        onConfirm={() => signOutOthers.mutate()}
        onClose={() => setConfirm(null)}
      />
      <ConfirmSheet
        visible={confirm === 'this'}
        title="Sign out of this device?"
        confirmLabel="Sign out"
        cancelLabel="Stay signed in"
        busy={leaving}
        onConfirm={() => {
          setLeaving(true);
          void signOut().finally(() => {
            setLeaving(false);
            setConfirm(null);
            toast.show({ message: 'You are signed out' });
          });
        }}
        onClose={() => setConfirm(null)}
      />
    </Screen>
  );
}
