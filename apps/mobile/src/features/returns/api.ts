/**
 * Returns of one order: what can be sent back and the returns asked for so far
 * (`StoreOrderReturns`), from the account routes or, for a guest, with the order's token.
 * The API decides everything: `blocked`, which lines are returnable and how many.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap, type StoreOrderReturns, type StoreReturn, type ReturnCreate } from '@/api';
import { queryKeys } from '@/state';
import { guestHeaders, type OrderAccess } from '../orders/api';

export type { ReturnCreate, StoreOrderReturns, StoreReturn };
export type ReturnReason = ReturnCreate['reason'];

export const returnKeys = {
  /** Account returns sit under 'me' and are dropped at sign-out. */
  forOrder: (orderId: string, access: OrderAccess | undefined) =>
    access?.kind === 'guest'
      ? (['guest-returns', orderId] as const)
      : ([...queryKeys.returns, orderId] as const),
};

export function fetchReturns(orderId: string, access: OrderAccess): Promise<StoreOrderReturns> {
  if (access.kind === 'guest') {
    return unwrap(
      api.GET('/api/v1/store/orders/{orderId}/returns', {
        params: { path: { orderId } },
        headers: guestHeaders(access.token),
      }),
    );
  }
  return unwrap(
    api.GET('/api/v1/store/me/orders/{orderId}/returns', { params: { path: { orderId } } }),
  );
}

export function useOrderReturns(orderId: string, access: OrderAccess | undefined, enabled = true) {
  return useQuery<StoreOrderReturns>({
    queryKey: returnKeys.forOrder(orderId, access),
    queryFn: () => fetchReturns(orderId, access!),
    enabled: enabled && access !== undefined && orderId.length > 0,
  });
}

export function createReturn(
  orderId: string,
  access: OrderAccess,
  body: ReturnCreate,
): Promise<StoreOrderReturns> {
  if (access.kind === 'guest') {
    return unwrap(
      api.POST('/api/v1/store/orders/{orderId}/returns', {
        params: { path: { orderId } },
        headers: guestHeaders(access.token),
        body,
      }),
    );
  }
  return unwrap(
    api.POST('/api/v1/store/me/orders/{orderId}/returns', { params: { path: { orderId } }, body }),
  );
}

export function cancelReturn(
  orderId: string,
  returnId: string,
  access: OrderAccess,
): Promise<StoreOrderReturns> {
  if (access.kind === 'guest') {
    return unwrap(
      api.POST('/api/v1/store/orders/{orderId}/returns/{returnId}/cancel', {
        params: { path: { orderId, returnId } },
        headers: guestHeaders(access.token),
      }),
    );
  }
  return unwrap(
    api.POST('/api/v1/store/me/orders/{orderId}/returns/{returnId}/cancel', {
      params: { path: { orderId, returnId } },
    }),
  );
}

/** Each answer is the whole `StoreOrderReturns` and replaces the cached one. */
export function useReturnMutations(orderId: string, access: OrderAccess | undefined) {
  const queryClient = useQueryClient();
  const key = returnKeys.forOrder(orderId, access);
  const adopt = (next: StoreOrderReturns) => queryClient.setQueryData(key, next);
  const create = useMutation({
    mutationFn: (body: ReturnCreate) => createReturn(orderId, access!, body),
    onSuccess: adopt,
  });
  const cancel = useMutation({
    mutationFn: (returnId: string) => cancelReturn(orderId, returnId, access!),
    onSuccess: adopt,
    onError: () => queryClient.invalidateQueries({ queryKey: key }),
  });
  return { create, cancel };
}

export const REASONS: { value: ReturnReason; label: string }[] = [
  { value: 'damaged', label: 'Arrived damaged or faulty' },
  { value: 'wrong_item', label: 'Wrong item' },
  { value: 'not_as_described', label: 'Not as described' },
  { value: 'changed_mind', label: 'Changed my mind' },
  { value: 'other', label: 'Something else' },
];

export const reasonLabel = (reason: ReturnReason) =>
  REASONS.find((r) => r.value === reason)?.label ?? reason;

export const RETURN_STATUS: Record<
  StoreReturn['status'],
  { label: string; tone: 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info' }
> = {
  requested: { label: 'Waiting for the store', tone: 'warning' },
  approved: { label: 'Approved: send the items back', tone: 'accent' },
  rejected: { label: 'Declined', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  received: { label: 'Items received', tone: 'info' },
  completed: { label: 'Finished', tone: 'success' },
};

/** A shopper may withdraw a return the store has not received yet. */
export const canCancelReturn = (r: StoreReturn) =>
  r.status === 'requested' || r.status === 'approved';

/** Why nothing can be asked for; nothing is said when returns are off or not delivered yet. */
export const BLOCKED_TEXT: Partial<Record<NonNullable<StoreOrderReturns['blocked']>, string>> = {
  window_closed: 'The time to return this order has passed.',
  nothing_left: 'There is nothing left to return on this order.',
  pending: 'A return of this order is already waiting for the store.',
};

/** True when the order has nothing about returns worth showing. */
export function returnsHidden(state: StoreOrderReturns): boolean {
  return (
    state.returns.length === 0 &&
    (state.blocked === 'disabled' || state.blocked === 'not_delivered')
  );
}

/** Words for a return's error codes. */
export function returnErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'RETURN_NOT_ALLOWED':
      return 'This order cannot be returned now. The store may have closed returns for it.';
    case 'INVALID_RETURN_STATE':
      return 'The store has already moved this return on, so it cannot be changed here.';
    case 'VALIDATION_FAILED':
      return 'Check the items and quantities you chose.';
    default:
      return 'The request could not be sent. Try again.';
  }
}
