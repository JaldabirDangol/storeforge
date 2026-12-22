/**
 * Request a return (modal): pick the lines and quantities the API allows (`items[].returnable`,
 * `maxQuantity`), a reason and an optional note, then send it. Photos are not offered: the app has
 * no image picker installed (expo-image-picker), so the photo upload endpoint is not used yet.
 */
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { isApiError } from '@/api';
import { useIsOffline } from '@/state';
import {
  Button,
  Chip,
  EmptyState,
  ErrorState,
  Header,
  Icon,
  IconButton,
  QuantityStepper,
  Screen,
  Skeleton,
  SkeletonGroup,
  Text,
  TextField,
  notifyHaptic,
  selectionHaptic,
  useTheme,
  useToast,
} from '@/ui';
import { OfflineBanner } from '../account/components/OfflineBanner';
import { useOrderAccess } from '../orders/api';
import { formatDate } from '../orders/status';
import {
  BLOCKED_TEXT,
  REASONS,
  returnErrorMessage,
  useOrderReturns,
  useReturnMutations,
  type ReturnReason,
  type StoreOrderReturns,
} from './api';
import { oneParam, returnHref } from './routes';

const DETAILS_MAX = 1000;

const close = () => (router.canGoBack() ? router.back() : router.replace('/orders'));

export function NewReturnScreen() {
  const params = useLocalSearchParams<{ orderId?: string; token?: string }>();
  const orderId = oneParam(params.orderId) ?? '';
  const { spacing } = useTheme();
  const access = useOrderAccess(orderId, oneParam(params.token));
  const returns = useOrderReturns(orderId, access.data);
  const header = (
    <Header
      title="Request a return"
      left={<IconButton icon="close" accessibilityLabel="Close" onPress={close} />}
    />
  );

  if (access.isPending || returns.isPending) {
    return (
      <Screen header={header}>
        <SkeletonGroup label="Loading" style={{ padding: spacing[4], gap: spacing[3] }}>
          <Skeleton width="70%" height={22} />
          <Skeleton height={64} radius="lg" />
          <Skeleton height={64} radius="lg" />
          <Skeleton height={40} radius="full" width="60%" />
        </SkeletonGroup>
      </Screen>
    );
  }
  const failure = access.error ?? returns.error;
  if (failure || !returns.data || !access.data) {
    return (
      <Screen header={header}>
        <ErrorState error={failure} onRetry={() => void returns.refetch()} />
      </Screen>
    );
  }
  if (returns.data.blocked !== null) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="return-down-back-outline"
          title="This order cannot be returned now"
          message={BLOCKED_TEXT[returns.data.blocked] ?? 'Only a delivered order can be returned.'}
          action={{ label: 'Close', onPress: close }}
        />
      </Screen>
    );
  }
  return (
    <Screen header={header} edges={['bottom']}>
      <ReturnForm orderId={orderId} state={returns.data} access={access.data} />
    </Screen>
  );
}

function ReturnForm({
  orderId,
  state,
  access,
}: {
  orderId: string;
  state: StoreOrderReturns;
  access: NonNullable<ReturnType<typeof useOrderAccess>['data']>;
}) {
  const { spacing, colors, radii } = useTheme();
  const toast = useToast();
  const offline = useIsOffline();
  const { create } = useReturnMutations(orderId, access);
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [details, setDetails] = useState('');
  const [problem, setProblem] = useState<string | null>(null);

  const picked = Object.entries(chosen);

  async function submit() {
    if (picked.length === 0) return setProblem('Choose what you want to return.');
    if (!reason) return setProblem('Choose why you are returning it.');
    setProblem(null);
    const before = new Set(state.returns.map((r) => r.id));
    try {
      const next = await create.mutateAsync({
        reason,
        ...(details.trim() ? { details: details.trim() } : {}),
        items: picked.map(([orderLineId, quantity]) => ({ orderLineId, quantity })),
      });
      notifyHaptic('success');
      toast.show({ message: 'Return requested. The store will let you know.', tone: 'success' });
      const created = next.returns.find((r) => !before.has(r.id));
      if (created) router.replace(returnHref(created.id, orderId, access));
      else close();
    } catch (error) {
      setProblem(
        isApiError(error) && error.isNetwork
          ? 'No connection. Your request was not sent.'
          : returnErrorMessage(isApiError(error) ? error.code : undefined),
      );
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing[4], gap: spacing[5], paddingBottom: spacing[8] }}
      >
        {offline ? (
          <View style={{ marginHorizontal: -spacing[4] }}>
            <OfflineBanner message="You are offline. You can send the request once you are back online." />
          </View>
        ) : null}
        {state.windowEndsAt ? (
          <Text variant="body" tone="secondary">
            You can ask until {formatDate(state.windowEndsAt)}. The store looks at each request and
            tells you what happens next.
          </Text>
        ) : null}

        <View style={{ gap: spacing[2] }} accessibilityRole="list">
          <Text variant="titleSm" header>
            What do you want to return?
          </Text>
          {state.items.map((item) => {
            const name = `${item.productTitle}${item.variantLabel ? ` (${item.variantLabel})` : ''}`;
            const quantity = chosen[item.orderLineId];
            const selected = quantity !== undefined;
            if (!item.returnable || item.maxQuantity === 0) {
              return (
                <View
                  key={item.orderLineId}
                  accessible
                  style={{ padding: spacing[3], opacity: 0.6, gap: 2 }}
                >
                  <Text variant="body">{name}</Text>
                  <Text variant="bodySm" tone="secondary">
                    {item.returnable ? 'Already returned' : 'This item cannot be returned'}
                  </Text>
                </View>
              );
            }
            return (
              <View
                key={item.orderLineId}
                style={{
                  borderRadius: radii.lg,
                  borderWidth: selected ? 2 : 1,
                  borderColor: selected ? colors.accent : colors.border,
                  backgroundColor: colors.surface,
                }}
              >
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={name}
                  accessibilityHint={`Up to ${item.maxQuantity} can be returned`}
                  onPress={() => {
                    selectionHaptic();
                    const next = { ...chosen };
                    if (selected) delete next[item.orderLineId];
                    else next[item.orderLineId] = item.maxQuantity;
                    setChosen(next);
                    setProblem(null);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing[3],
                    padding: spacing[3],
                    minHeight: 56,
                  }}
                  testID={`return-line-${item.orderLineId}`}
                >
                  <Icon
                    name={selected ? 'checkbox' : 'square-outline'}
                    size="md"
                    color={selected ? 'accent' : 'textSecondary'}
                  />
                  <View style={{ flex: 1 }}>
                    <Text variant="body">{name}</Text>
                    <Text variant="bodySm" tone="secondary">
                      Up to {item.maxQuantity}
                    </Text>
                  </View>
                </Pressable>
                {selected && item.maxQuantity > 1 ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: spacing[3],
                      paddingBottom: spacing[3],
                    }}
                  >
                    <Text variant="bodySm" tone="secondary">
                      How many
                    </Text>
                    <QuantityStepper
                      value={quantity}
                      min={1}
                      max={item.maxQuantity}
                      itemLabel={name}
                      onChange={(n) => setChosen({ ...chosen, [item.orderLineId]: n })}
                    />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={{ gap: spacing[2] }}>
          <Text variant="titleSm" header>
            Why?
          </Text>
          <View
            accessibilityRole="radiogroup"
            style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}
          >
            {REASONS.map((r) => (
              <Chip
                key={r.value}
                label={r.label}
                selected={reason === r.value}
                onPress={() => {
                  setReason(r.value);
                  setProblem(null);
                }}
                testID={`reason-${r.value}`}
              />
            ))}
          </View>
        </View>

        <TextField
          label="Tell the store more (optional)"
          value={details}
          onChangeText={setDetails}
          multiline
          maxLength={DETAILS_MAX}
          helper={`${details.length} of ${DETAILS_MAX} characters`}
          textAlignVertical="top"
        />

        {problem ? (
          <Text
            variant="bodySm"
            tone="danger"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {problem}
          </Text>
        ) : null}
        <Button
          label="Send request"
          size="lg"
          loading={create.isPending}
          disabled={offline}
          onPress={() => void submit()}
          fullWidth
          testID="return-submit"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
