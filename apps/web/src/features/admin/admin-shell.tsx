import { IconButton, Sheet, SkipLink, ToastProvider, TooltipProvider, cn } from '@storeforge/ui';
import { useEffect, useState, type ReactNode } from 'react';
import type { StaffSession } from '../../server/auth-response';
import { saveSidebarCollapsed, type Preferences } from '../../server/preferences';
import { MenuIcon, SearchIcon } from '../icons';
import { AccountMenu } from './account-menu';
import { AdminSidebar } from './admin-sidebar';
import { CommandMenu } from './command-menu';
import { TabBar } from './tab-bar';

export interface AdminShellProps {
  staff: StaffSession;
  preferences: Preferences;
  /** Until the business settings API exists the sidebar shows a neutral name. */
  businessName?: string;
  children: ReactNode;
}

/**
 * Dashboard skeleton: sidebar fixed from 1024 px (collapsible to 56 px), a
 * 56 px top bar and a drawer below that, a tab bar on phones, one toast
 * region, and the command menu on Ctrl/Cmd K.
 */
export function AdminShell({ staff, preferences, businessName, children }: AdminShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(preferences.sidebarCollapsed);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setDrawerOpen(false);
        setCommandOpen(true);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const account = (isCollapsed: boolean) => (
    <AccountMenu staff={staff} theme={preferences.theme} collapsed={isCollapsed} />
  );

  return (
    <TooltipProvider>
      <ToastProvider>
        <SkipLink />
        <div className="flex min-h-dvh bg-bg">
          <AdminSidebar
            businessName={businessName}
            collapsed={collapsed}
            onToggleCollapsed={() => {
              saveSidebarCollapsed(!collapsed);
              setCollapsed(!collapsed);
            }}
            onOpenCommandMenu={() => setCommandOpen(true)}
            account={account(collapsed)}
            className="sticky top-0 z-20 hidden h-dvh lg:flex"
          />

          <Sheet
            side="left"
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            title="Menu"
            hideTitle
            className="lg:hidden"
          >
            <AdminSidebar
              businessName={businessName}
              account={account(false)}
              onClose={() => setDrawerOpen(false)}
              onNavigate={() => setDrawerOpen(false)}
              onOpenCommandMenu={() => {
                setDrawerOpen(false);
                setCommandOpen(true);
              }}
              className="h-full w-full border-r-0"
            />
          </Sheet>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="sticky top-0 z-20 flex h-14 items-center gap-1 border-b border-border bg-surface pr-2 pl-4 lg:hidden">
              <span className="min-w-0 flex-1 truncate text-md font-semibold">
                {businessName ?? 'Your business'}
              </span>
              <IconButton label="Search" size="lg" onClick={() => setCommandOpen(true)}>
                <SearchIcon />
              </IconButton>
              <IconButton
                label="Open menu"
                size="lg"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(true)}
              >
                <MenuIcon />
              </IconButton>
            </header>
            <main
              id="main"
              tabIndex={-1}
              className={cn(
                'min-w-0 flex-1 px-4 pt-4 pb-24 outline-none sm:px-6 sm:pt-5 sm:pb-8 lg:px-8 lg:pt-6',
              )}
            >
              {children}
            </main>
          </div>
        </div>
        <TabBar />
        <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} />
      </ToastProvider>
    </TooltipProvider>
  );
}
