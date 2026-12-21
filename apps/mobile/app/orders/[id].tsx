import { OrderDetailScreen } from '@/features/orders/OrderDetailScreen';

/** One order: from the account, or as a guest with `?token=` or a token saved on this phone. */
export default function OrderRoute() {
  return <OrderDetailScreen />;
}
