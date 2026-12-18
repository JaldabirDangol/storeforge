import { Link } from '@tanstack/react-router';
import { cn } from '@storeforge/ui';
import { StorefrontIcon } from '../icons';
import { adminNav, adminSecondaryNav, type AdminNavItem } from './nav';

const linkClass =
  'flex h-[34px] items-center gap-2.5 rounded-md px-2.5 font-medium text-text-secondary hover:bg-surface hover:text-text-primary pointer-coarse:h-10 [&>svg]:text-text-muted';
const activeClass = 'bg-accent-subtle text-text-primary hover:bg-accent-subtle [&>svg]:text-accent';

function NavLink({
  item,
  onNavigate,
}: {
  item: AdminNavItem;
  onNavigate?: (() => void) | undefined;
}) {
  const Icon = item.icon;
  return (
    <Link
      to={item.to}
      className={linkClass}
      activeProps={{ className: activeClass, 'aria-current': 'page' }}
      activeOptions={{ exact: item.to === '/admin' }}
      onClick={onNavigate}
    >
      <Icon />
      {item.label}
    </Link>
  );
}

export interface AdminSidebarProps {
  /** Shown at the top; the real business name comes from the API later. */
  businessName?: string;
  className?: string;
  /** Called after a link is chosen, so the mobile drawer can close. */
  onNavigate?: () => void;
}

/** The 240 px dashboard sidebar: business, main navigation, settings. */
export function AdminSidebar({
  businessName = 'Your business',
  className,
  onNavigate,
}: AdminSidebarProps) {
  const initial = businessName.trim().charAt(0).toUpperCase() || 'S';
  return (
    <aside
      className={cn(
        'flex w-60 flex-none flex-col border-r border-border bg-surface-sunken px-3 pt-3 pb-3.5',
        className,
      )}
    >
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <div
          aria-hidden="true"
          className="flex size-7 items-center justify-center rounded-md bg-accent text-sm font-semibold text-on-accent"
        >
          {initial}
        </div>
        <span className="truncate font-semibold">{businessName}</span>
      </div>

      <nav aria-label="Dashboard" className="mt-3 flex flex-1 flex-col gap-0.5">
        {adminNav.map((item) => (
          <NavLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}
        <div role="separator" className="mx-1 my-2.5 h-px bg-border" />
        <Link to="/" className={linkClass} onClick={onNavigate}>
          <StorefrontIcon />
          View storefront
        </Link>
        {adminSecondaryNav.map((item) => (
          <NavLink key={item.to} item={item} onNavigate={onNavigate} />
        ))}
      </nav>
    </aside>
  );
}
