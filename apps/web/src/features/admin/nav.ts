import type { ComponentType, SVGProps } from 'react';
import { CustomersIcon, HomeIcon, OrdersIcon, ProductsIcon, SettingsIcon } from '../icons';

export interface AdminNavItem {
  label: string;
  to: '/admin' | '/admin/orders' | '/admin/products' | '/admin/customers' | '/admin/settings';
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

/** Main dashboard navigation (section 10: one skeleton for every view). */
export const adminNav: readonly AdminNavItem[] = [
  { label: 'Overview', to: '/admin', icon: HomeIcon },
  { label: 'Orders', to: '/admin/orders', icon: OrdersIcon },
  { label: 'Products', to: '/admin/products', icon: ProductsIcon },
  { label: 'Customers', to: '/admin/customers', icon: CustomersIcon },
];

export const adminSecondaryNav: readonly AdminNavItem[] = [
  { label: 'Settings', to: '/admin/settings', icon: SettingsIcon },
];
