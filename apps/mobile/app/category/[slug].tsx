import { useLocalSearchParams } from 'expo-router';
import { PlaceholderScreen } from '@/navigation/PlaceholderScreen';

/** Placeholder: replace this file with the real screen. */
export default function CategoryScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <PlaceholderScreen title="Category" detail={slug} />;
}
