import { useLocalSearchParams } from 'expo-router';
import { PlaceholderScreen } from '@/navigation/PlaceholderScreen';

/** Placeholder: replace this file with the real screen. */
export default function ReturnScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PlaceholderScreen title="Return" detail={id} />;
}
