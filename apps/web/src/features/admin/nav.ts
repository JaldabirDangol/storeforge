import type { ComponentType, SVGProps } from 'react';
import {
  CustomersIcon,
  DiscountsIcon,
  HomeIcon,
  MenuIcon,
  OrdersIcon,
  ProductsIcon,
  SettingsIcon,
  TeamIcon,
} from '../icons';

export type AdminPath =
  | '/admin'
  | '/admin/orders'
  | '/admin/payments'
  | '/admin/returns'
  | '/admin/support'
  | '/admin/questions'
  | '/admin/faq'
  | '/admin/products'
  | '/admin/stock'
  | '/admin/collections'
  | '/admin/customers'
  | '/admin/discounts'
  | '/admin/offers'
  | '/admin/loyalty'
  | '/admin/reviews'
  | '/admin/recommendations'
  | '/admin/reports'
  | '/admin/search'
  | '/admin/homepage'
  | '/admin/menu'
  | '/admin/pages'
  | '/admin/team'
  | '/admin/settings';

export interface AdminNavItem {
  label: string;
  to: AdminPath;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Extra words the navigation search matches, e.g. settings sub-pages. */
  keywords?: readonly string[];
  /** Shown in the phone tab bar (the four sections an owner opens most). */
  tab?: boolean;
}

/** Main dashboard navigation (section 10: one skeleton for every view). */
export const adminNav: readonly AdminNavItem[] = [
  { label: 'Overview', to: '/admin', icon: HomeIcon, keywords: ['home', 'dashboard'], tab: true },
  { label: 'Orders', to: '/admin/orders', icon: OrdersIcon, keywords: ['sales'], tab: true },
  {
    label: 'Payments',
    to: '/admin/payments',
    icon: OrdersIcon,
    keywords: ['khalti', 'esewa', 'transactions'],
  },
  {
    label: 'Returns',
    to: '/admin/returns',
    icon: OrdersIcon,
    keywords: ['refunds', 'exchange'],
  },
  {
    label: 'Support',
    to: '/admin/support',
    icon: CustomersIcon,
    keywords: ['tickets', 'chat', 'messages', 'help'],
  },
  {
    label: 'Product questions',
    to: '/admin/questions',
    icon: CustomersIcon,
    keywords: ['answers', 'ask'],
  },
  {
    label: 'Products',
    to: '/admin/products',
    icon: ProductsIcon,
    keywords: ['catalog', 'categories'],
    tab: true,
  },
  {
    label: 'Collections',
    to: '/admin/collections',
    icon: ProductsIcon,
    keywords: ['groups', 'picks'],
  },
  {
    label: 'Stock',
    to: '/admin/stock',
    icon: ProductsIcon,
    keywords: ['inventory', 'quantity'],
  },
  { label: 'Customers', to: '/admin/customers', icon: CustomersIcon, tab: true },
  {
    label: 'Offers',
    to: '/admin/offers',
    icon: DiscountsIcon,
    keywords: ['flash sale', 'promotions', 'bundle', 'free delivery'],
  },
  {
    label: 'Discounts',
    to: '/admin/discounts',
    icon: DiscountsIcon,
    keywords: ['coupons', 'codes'],
  },
  {
    label: 'Loyalty',
    to: '/admin/loyalty',
    icon: DiscountsIcon,
    keywords: ['points', 'rewards', 'referrals'],
  },
  {
    label: 'Reviews',
    to: '/admin/reviews',
    icon: CustomersIcon,
    keywords: ['ratings', 'feedback'],
  },
  {
    label: 'Recommendations',
    to: '/admin/recommendations',
    icon: ProductsIcon,
    keywords: ['suggestions', 'trending', 'analytics'],
  },
  {
    label: 'Reports',
    to: '/admin/reports',
    icon: OrdersIcon,
    keywords: ['profit', 'best sellers', 'revenue', 'export'],
  },
  {
    label: 'Search',
    to: '/admin/search',
    icon: ProductsIcon,
    keywords: ['synonyms', 'no results', 'popular searches'],
  },
];

export const adminSecondaryNav: readonly AdminNavItem[] = [
  {
    label: 'Home page',
    to: '/admin/homepage',
    icon: HomeIcon,
    keywords: ['homepage', 'banner', 'storefront', 'sections', 'theme'],
  },
  {
    label: 'Menu',
    to: '/admin/menu',
    icon: MenuIcon,
    keywords: ['navigation', 'header', 'footer', 'links'],
  },
  {
    label: 'Pages',
    to: '/admin/pages',
    icon: MenuIcon,
    keywords: ['privacy', 'terms', 'returns', 'about', 'contact', 'policy'],
  },
  {
    label: 'FAQ',
    to: '/admin/faq',
    icon: MenuIcon,
    keywords: ['frequently asked', 'help'],
  },
  {
    label: 'Team',
    to: '/admin/team',
    icon: TeamIcon,
    keywords: ['team', 'staff', 'invite', 'members', 'roles'],
  },
  {
    label: 'Settings',
    to: '/admin/settings',
    icon: SettingsIcon,
    keywords: ['branding', 'payments', 'delivery', 'account', 'business'],
  },
];

export const allAdminNav: readonly AdminNavItem[] = [...adminNav, ...adminSecondaryNav];

/** Pages whose name or keywords contain the query (case-insensitive). Empty query: all. */
export function filterNav(items: readonly AdminNavItem[], query: string): AdminNavItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  return items.filter(
    (item) =>
      item.label.toLowerCase().includes(q) || item.keywords?.some((k) => k.includes(q)) === true,
  );
}
