import type { IconName } from '../ui/components/Icon';

/** The five tabs, in order. Route names match the files in app/(tabs). */
export const TABS = [
  { name: 'index', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { name: 'categories', label: 'Explore', icon: 'grid-outline', activeIcon: 'grid' },
  { name: 'wishlist', label: 'Wishlist', icon: 'heart-outline', activeIcon: 'heart' },
  { name: 'cart', label: 'Bag', icon: 'bag-handle-outline', activeIcon: 'bag-handle' },
  { name: 'account', label: 'Account', icon: 'person-outline', activeIcon: 'person' },
] as const satisfies readonly {
  name: string;
  label: string;
  icon: IconName;
  activeIcon: IconName;
}[];

export type TabName = (typeof TABS)[number]['name'];
