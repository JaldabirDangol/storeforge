import { useLocalSearchParams } from 'expo-router';
import { PlaceholderScreen } from '@/navigation/PlaceholderScreen';

/** Placeholder: replace this file with the real screen. */
export default function PayScreen() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  return <PlaceholderScreen title="Payment" detail={orderId} />;
}
