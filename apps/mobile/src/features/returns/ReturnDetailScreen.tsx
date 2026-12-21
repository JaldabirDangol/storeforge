/**
 * One return: its state, what is in it, why, what the store wrote, and the refund. A shopper can
 * withdraw it until the store has the items. Needs `orderId` (and `token` for a guest link):
 * returns are read per order.
 */
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { isApiError } from '@/api';
import { useIsOffline } from '@/state';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  Header,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  Timeline,
  type TimelineItem,
  notifyHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { ConfirmSheet } from '../account/components/ConfirmSheet';
import { Section } from '../account/components/Card';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { useOrderAccess } from '../orders/api';
import { formatDate } from '../orders/status';
import {
  RETURN_STATUS,
  canCancelReturn,
  reasonLabel,
  returnErrorMessage,
  useOrderReturns,
  useReturnMutations,
  type StoreReturn,
} from './api';
import { refundText } from './ReturnCard';
import { oneParam } from './routes';

/** The steps of a return the backend has; a declined or withdrawn one ends early. */
export function returnSteps(item: StoreReturn): TimelineItem[] {
  const asked: TimelineItem = {
    key: 'requested',
    title: 'Return requested',
    detail: formatDate(item.createdAt),
    state: 'done',
  };
  if (item.status === 'rejected') {
    return [asked, { key: 'rejected', title: 'Declined by the store', state: 'failed' }];
  }
  if (item.status === 'cancelled') {
    return [asked, { key: 'cancelled', title: 'Cancelled', state: 'failed' }];
  }
  const order = ['requested', 'approved', 'received', 'completed'] as const;
  const reached = order.indexOf(item.status);
  const titles = [
    'Return requested',
    'Approved: send the items back',
    'Items received',
    'Finished',
  ];
  return order.map((key, i) => ({
    key,
    title: titles[i]!,
    ...(i === 0 ? { detail: formatDate(item.createdAt) } : {}),
    state:
      i < reached || (i === reached && key === 'completed')
        ? 'done'
        : i === reached
          ? 'current'
          : 'upcoming',
  }));
}

export function ReturnDetailScreen() {
  const params = useLocalSearchParams<{ id: string; orderId?: string; token?: string }>();
  const id = oneParam(params.id) ?? '';
  const orderId = oneParam(params.orderId) ?? '';
  const { spacing } = useTheme();
  const toast = useToast();
  const offline = useIsOffline();
  const access = useOrderAccess(orderId, oneParam(params.token));
  const returns = useOrderReturns(orderId, access.data);
  const { cancel } = useReturnMutations(orderId, access.data);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const header = <Header title="Return" back />;

  if (!orderId) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="return-down-back-outline"
          title="Return not found"
          message="Open the return from its order."
        />
      </Screen>
    );
  }
  if (access.isPending || returns.isPending) {
    return (
      <Screen header={header}>
        <SkeletonGroup label="Loading the return" style={{ padding: spacing[4], gap: spacing[4] }}>
          <Skeleton width="60%" height={28} />
          <Skeleton height={160} radius="lg" />
          <Skeleton height={100} radius="lg" />
        </SkeletonGroup>
      </Screen>
    );
  }
  const failure = access.error ?? returns.error;
  if (failure) {
    return (
      <Screen header={header}>
        <ErrorState error={failure} onRetry={() => void returns.refetch()} />
      </Screen>
    );
  }
  const item = returns.data?.returns.find((r) => r.id === id);
  if (!item) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="return-down-back-outline"
          title="Return not found"
          message="It may have been removed from this order."
        />
      </Screen>
    );
  }
  const status = RETURN_STATUS[item.status];

  async function confirmCancel() {
    setError(null);
    try {
      await cancel.mutateAsync(id);
      setAsking(false);
      notifyHaptic('success');
      toast.show({ message: 'Return cancelled', tone: 'success' });
    } catch (e) {
      setError(
        isApiError(e) && e.isNetwork
          ? 'No connection. Check your internet and try again.'
          : returnErrorMessage(isApiError(e) ? e.code : undefined),
      );
    }
  }

  return (
    <Screen header={header}>
      <ScrollView
        contentContainerStyle={{ padding: spacing[4], gap: spacing[5], paddingBottom: spacing[10] }}
        refreshControl={
          <RefreshControl
            refreshing={returns.isRefetching}
            onRefresh={() => void returns.refetch()}
          />
        }
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner />
          </View>
        ) : null}
        <View style={{ gap: spacing[2] }}>
          <Text variant="titleLg" header>
            {status.label}
          </Text>
          <Text variant="body" tone="secondary">
            Asked {formatDate(item.createdAt)}
          </Text>
          <Badge label={status.label} tone={status.tone} />
        </View>
        {item.decisionNote ? (
          <Section title="From the store">
            <Text variant="body" selectable>
              {item.decisionNote}
            </Text>
          </Section>
        ) : null}
        {item.refund ? (
          <Section title="Refund">
            <Text variant="bodyStrong" tone={item.refund.paidAt ? 'success' : 'primary'}>
              {refundText(item.refund)}
            </Text>
          </Section>
        ) : null}
        <Section title="Progress">
          <Timeline items={returnSteps(item)} />
        </Section>
        <Section title="Items">
          {item.items.map((line, i) => (
            <Text key={i} variant="body">
              {line.quantity} × {line.productTitle}
              {line.variantLabel ? ` (${line.variantLabel})` : ''}
            </Text>
          ))}
        </Section>
        <Section title="Reason">
          <Text variant="bodyStrong">{reasonLabel(item.reason)}</Text>
          {item.details ? (
            <Text variant="body" tone="secondary" selectable>
              {item.details}
            </Text>
          ) : null}
          {item.photoCount > 0 ? (
            <Text variant="bodySm" tone="muted">
              {item.photoCount} {item.photoCount === 1 ? 'photo' : 'photos'} added
            </Text>
          ) : null}
        </Section>
        {canCancelReturn(item) ? (
          <Button
            label="Cancel this return"
            variant="ghost"
            disabled={offline}
            onPress={() => {
              setError(null);
              setAsking(true);
            }}
            fullWidth
          />
        ) : null}
      </ScrollView>
      <ConfirmSheet
        visible={asking}
        title="Cancel this return?"
        message="The store stops handling it. You can ask again while the order can still be returned."
        confirmLabel="Cancel return"
        cancelLabel="Keep it"
        destructive
        busy={cancel.isPending}
        error={error}
        onConfirm={() => void confirmCancel()}
        onClose={() => setAsking(false)}
      />
    </Screen>
  );
}
