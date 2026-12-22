import { Tabs } from 'expo-router';
import { TabBar } from '@/navigation/TabBar';
import { TAB_BAR_HEIGHT, useToastBottomInset } from '@/ui';

export default function TabsLayout() {
  // Toasts sit above the tab bar while the tabs are on screen.
  useToastBottomInset(TAB_BAR_HEIGHT);
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="categories" options={{ title: 'Explore' }} />
      <Tabs.Screen name="wishlist" options={{ title: 'Wishlist' }} />
      <Tabs.Screen name="cart" options={{ title: 'Bag' }} />
      <Tabs.Screen name="account" options={{ title: 'Account' }} />
    </Tabs>
  );
}
