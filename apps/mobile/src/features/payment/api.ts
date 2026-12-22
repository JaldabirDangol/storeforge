import { api, unwrap, type components } from '@/api';
import { ORDER_TOKEN_HEADER } from '../checkout/constants';

export type PaymentStart = components['schemas']['PaymentStart'];

/**
 * Starts (or resumes) the online payment of an order: with the order's access token
 * (`POST /store/orders/{id}/pay`, guests) or from the account (`POST /store/me/orders/{id}/pay`).
 * `key` is the attempt's Idempotency-Key: the same one for a retry of an unanswered request.
 */
export function startPayment(
  orderId: string,
  token: string | null,
  key: string,
): Promise<PaymentStart> {
  if (token) {
    return unwrap(
      api.POST('/api/v1/store/orders/{orderId}/pay', {
        params: { path: { orderId }, header: { 'Idempotency-Key': key } },
        headers: { [ORDER_TOKEN_HEADER]: token },
      }),
    );
  }
  return unwrap(
    api.POST('/api/v1/store/me/orders/{id}/pay', {
      params: { path: { id: orderId }, header: { 'Idempotency-Key': key } },
    }),
  );
}
