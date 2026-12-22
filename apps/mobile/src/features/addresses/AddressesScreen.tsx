/** Saved addresses: list, add, edit, delete and choose the default. */
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { MAX_SAVED_ADDRESSES } from '@storeforge/contracts';
import { isApiError } from '@/api';
import { useIsOffline, useSession } from '@/state';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Header,
  IconButton,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  useTheme,
  useToast,
} from '@/ui';
import { ConfirmSheet } from '../account/components/ConfirmSheet';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { SignInRequired } from '../account/components/SignInRequired';
import { addressLines, useAddressMutations, useAddresses, type SavedAddress } from './api';

const editHref = (id?: string) =>
  id ? { pathname: '/addresses/edit' as const, params: { id } } : '/addresses/edit';

export function AddressesScreen() {
  const { status } = useSession();
  const { spacing } = useTheme();
  const toast = useToast();
  const offline = useIsOffline();
  const addresses = useAddresses();
  const { update, remove } = useAddressMutations();
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const list = addresses.data ?? [];
  const full = list.length >= MAX_SAVED_ADDRESSES;
  const header = (
    <Header
      title="Addresses"
      back
      right={
        status === 'signedIn' && list.length > 0 && !full ? (
          <IconButton
            icon="add"
            accessibilityLabel="Add an address"
            disabled={offline}
            onPress={() => router.push(editHref())}
          />
        ) : undefined
      }
    />
  );

  if (status === 'signedOut') {
    return (
      <Screen header={header}>
        <SignInRequired
          title="Sign in to save addresses"
          message="Saved addresses make checkout faster on every device."
          next="/addresses"
        />
      </Screen>
    );
  }
  if (status === 'loading' || addresses.isPending) {
    return (
      <Screen header={header}>
        <SkeletonGroup
          label="Loading your addresses"
          style={{ padding: spacing[4], gap: spacing[3] }}
        >
          <Skeleton height={140} radius="lg" />
          <Skeleton height={140} radius="lg" />
        </SkeletonGroup>
      </Screen>
    );
  }
  if (addresses.isError && list.length === 0) {
    return (
      <Screen header={header}>
        <ErrorState error={addresses.error} onRetry={() => void addresses.refetch()} />
      </Screen>
    );
  }

  async function makeDefault(address: SavedAddress) {
    try {
      await update.mutateAsync({ id: address.id, body: { isDefault: true } });
      toast.show({ message: 'Default address changed', tone: 'success' });
    } catch {
      toast.show({ message: 'The default could not be changed. Try again.', tone: 'danger' });
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(deleting.id);
      setDeleting(null);
      toast.show({ message: 'Address deleted' });
    } catch (error) {
      setDeleteError(
        isApiError(error) && error.isNetwork
          ? 'No connection. Check your internet and try again.'
          : 'The address could not be deleted. Try again.',
      );
    }
  }

  return (
    <Screen header={header}>
      <FlatList
        data={list}
        keyExtractor={(a) => a.id}
        contentContainerStyle={{
          padding: spacing[4],
          paddingBottom: spacing[10],
          gap: spacing[3],
          flexGrow: 1,
        }}
        ListHeaderComponent={offline ? <OfflineBanner /> : undefined}
        renderItem={({ item }) => (
          <AddressCard
            address={item}
            offline={offline}
            busyDefault={update.isPending && update.variables?.id === item.id}
            onEdit={() => router.push(editHref(item.id))}
            onDefault={() => void makeDefault(item)}
            onDelete={() => {
              setDeleteError(null);
              setDeleting(item);
            }}
          />
        )}
        ListEmptyComponent={
          <EmptyState
            icon="location-outline"
            title="No saved addresses"
            message="Save an address to check out faster next time."
            action={{ label: 'Add an address', onPress: () => router.push(editHref()) }}
          />
        }
        ListFooterComponent={
          list.length > 0 ? (
            <View style={{ gap: spacing[2], marginTop: spacing[2] }}>
              {full ? (
                <Text variant="bodySm" tone="secondary" align="center">
                  You have saved {MAX_SAVED_ADDRESSES} addresses, the most an account can keep.
                  Delete one to add another.
                </Text>
              ) : (
                <Button
                  label="Add an address"
                  variant="secondary"
                  icon="add"
                  disabled={offline}
                  onPress={() => router.push(editHref())}
                  fullWidth
                />
              )}
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={addresses.isRefetching}
            onRefresh={() => void addresses.refetch()}
          />
        }
      />
      <ConfirmSheet
        visible={deleting !== null}
        title="Delete this address?"
        message={deleting ? addressLines(deleting).join(', ') : undefined}
        confirmLabel="Delete address"
        cancelLabel="Keep it"
        destructive
        busy={remove.isPending}
        error={deleteError}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </Screen>
  );
}

function AddressCard({
  address,
  offline,
  busyDefault,
  onEdit,
  onDefault,
  onDelete,
}: {
  address: SavedAddress;
  offline: boolean;
  busyDefault: boolean;
  onEdit: () => void;
  onDefault: () => void;
  onDelete: () => void;
}) {
  const { spacing, colors, radii, motion } = useTheme();
  const lines = addressLines(address);
  return (
    <Animated.View
      entering={motion.reduced ? undefined : FadeIn.duration(motion.duration.small)}
      exiting={motion.reduced ? undefined : FadeOut.duration(motion.duration.smallExit)}
      layout={motion.reduced ? undefined : LinearTransition.duration(motion.duration.small)}
      style={{
        borderRadius: radii.lg,
        borderWidth: address.isDefault ? 2 : 1,
        borderColor: address.isDefault ? colors.accent : colors.border,
        backgroundColor: colors.surface,
        padding: spacing[4],
        gap: spacing[2],
      }}
      testID={`address-${address.id}`}
    >
      <View
        accessible
        accessibilityLabel={[
          address.name,
          address.isDefault ? 'default address' : null,
          ...lines,
          address.phone,
        ]
          .filter(Boolean)
          .join(', ')}
        style={{ gap: 2 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <Text variant="bodyStrong" style={{ flexShrink: 1 }} numberOfLines={1}>
            {address.name}
          </Text>
          {address.isDefault ? <Badge label="Default" tone="accent" /> : null}
        </View>
        {lines.map((line) => (
          <Text key={line} variant="bodySm" tone="secondary">
            {line}
          </Text>
        ))}
        <Text variant="bodySm" tone="secondary">
          {address.phone}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: spacing[1],
          marginHorizontal: -spacing[3],
        }}
      >
        <Button
          label="Edit"
          variant="ghost"
          size="md"
          icon="create-outline"
          disabled={offline}
          onPress={onEdit}
          accessibilityLabel={`Edit address for ${address.name}`}
        />
        {address.isDefault ? null : (
          <Button
            label="Make default"
            variant="ghost"
            size="md"
            icon="star-outline"
            loading={busyDefault}
            disabled={offline}
            onPress={onDefault}
            accessibilityLabel={`Make the address for ${address.name} the default`}
          />
        )}
        <Button
          label="Delete"
          variant="ghost"
          size="md"
          icon="trash-outline"
          disabled={offline}
          onPress={onDelete}
          accessibilityLabel={`Delete address for ${address.name}`}
        />
      </View>
    </Animated.View>
  );
}
