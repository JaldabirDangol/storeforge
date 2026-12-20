import { IconButton, Tooltip, cn } from '@storeforge/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { CloseIcon, ExternalIcon, PanelIcon, SearchIcon, StorefrontIcon } from '../icons';
import { NavSearch } from './nav-search';
import { adminNav, adminSecondaryNav, allAdminNav, filterNav, type AdminNavItem } from './nav';

const linkClass = cn(
  'press flex h-[34px] items-center gap-2.5 rounded-md px-2.5 font-medium text-text-secondary no-underline',
  'hover:bg-surface hover:text-text-primary pointer-coarse:h-11 [&>svg]:shrink-0 [&>svg]:text-text-muted',
);
const activeClass = 'bg-accent-subtle text-text-primary hover:bg-accent-subtle [&>svg]:text-accent';

function NavLink({
  item,
  collapsed,
  onNavigate,
}: {
  item: AdminNavItem;
  collapsed: boolean;
  onNavigate?: (() => void) | undefined;
}) {
  const Icon = item.icon;
  const link = (
    <Link
      to={item.to}
      className={cn(linkClass, collapsed && 'justify-center px-0')}
      activeProps={{ className: activeClass, 'aria-current': 'page' }}
      activeOptions={{ exact: item.to === '/admin' }}
      onClick={onNavigate}
    >
      <Icon />
      <span className={collapsed ? 'sr-only' : undefined}>{item.label}</span>
    </Link>
  );
  return collapsed ? (
    <Tooltip content={item.label} side="right">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

export interface AdminSidebarProps {
  /** Shown at the top; the real business name comes from the API later. */
  businessName?: string;
  /** Account menu at the bottom (needs the signed-in staff member). */
  account?: ReactNode;
  /** 56 px icon rail instead of the 240 px sidebar. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Opens the command menu (Ctrl K). */
  onOpenCommandMenu?: () => void;
  /** Drawer mode: shows a close button. */
  onClose?: () => void;
  className?: string;
  /** Called after a link is chosen, so the mobile drawer can close. */
  onNavigate?: () => void;
}

/** The dashboard sidebar: business, page search, navigation, account. */
export function AdminSidebar({
  businessName = 'Your business',
  account,
  collapsed = false,
  onToggleCollapsed,
  onOpenCommandMenu,
  onClose,
  className,
  onNavigate,
}: AdminSidebarProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const initial = businessName.trim().charAt(0).toUpperCase() || 'S';
  const filtering = query.trim() !== '';
  const matches = filterNav(allAdminNav, query);
  const main = filtering ? matches : adminNav;
  const secondary = filtering ? [] : adminSecondaryNav;

  return (
    <aside
      data-collapsed={collapsed || undefined}
      className={cn(
        'flex flex-none flex-col overflow-y-auto border-r border-border bg-surface-sunken px-3 pt-3 pb-3.5',
        collapsed ? 'w-14 px-2' : 'w-60',
        className,
      )}
    >
      <div
        className={cn('flex items-center gap-2.5 py-1.5', collapsed ? 'justify-center' : 'px-2')}
      >
        <div
          aria-hidden="true"
          className="flex size-7 shrink-0 items-center justify-center rounded-md bg-accent text-sm font-semibold text-on-accent"
        >
          {initial}
        </div>
        <span className={cn('min-w-0 flex-1 truncate font-semibold', collapsed && 'sr-only')}>
          {businessName}
        </span>
        {onClose ? (
          <IconButton label="Close menu" onClick={onClose} className="-mr-1.5">
            <CloseIcon />
          </IconButton>
        ) : null}
      </div>

      <div className="mt-3 mb-2.5">
        {collapsed ? (
          <Tooltip content="Search (Ctrl K)" side="right">
            <IconButton label="Search" onClick={onOpenCommandMenu} className="w-full">
              <SearchIcon />
            </IconButton>
          </Tooltip>
        ) : (
          <NavSearch
            query={query}
            onQueryChange={setQuery}
            matches={matches.length}
            onSubmit={() => {
              const first = matches[0];
              if (!first) return;
              setQuery('');
              onNavigate?.();
              void navigate({ to: first.to });
            }}
          />
        )}
      </div>

      <nav aria-label="Dashboard" className="flex flex-1 flex-col gap-0.5">
        {main.map((item) => (
          <NavLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
        {filtering && matches.length === 0 ? (
          <p className="px-2.5 py-2 text-sm text-text-secondary">
            No page matches “{query.trim()}”. Search everything with Ctrl K.
          </p>
        ) : null}
        {filtering ? null : (
          <>
            <div role="separator" className="mx-1 my-2.5 h-px bg-border" />
            <a
              href="/"
              target="_blank"
              rel="noopener"
              className={cn(linkClass, collapsed && 'justify-center px-0')}
              onClick={onNavigate}
            >
              <StorefrontIcon />
              <span className={collapsed ? 'sr-only' : undefined}>View storefront</span>
              {collapsed ? null : <ExternalIcon className="-ml-1 size-3" />}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </>
        )}
        {secondary.map((item) => (
          <NavLink key={item.to} item={item} collapsed={collapsed} onNavigate={onNavigate} />
        ))}
      </nav>

      {onToggleCollapsed ? (
        <Tooltip content={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} side="right">
          <IconButton
            label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
            className={cn('mt-3', collapsed ? 'self-center' : 'self-end')}
          >
            <PanelIcon />
          </IconButton>
        </Tooltip>
      ) : null}
      {account ? <div className="mt-3 border-t border-border pt-3">{account}</div> : null}
    </aside>
  );
}
