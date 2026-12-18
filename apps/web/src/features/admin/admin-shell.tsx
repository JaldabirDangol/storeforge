import { Button } from '@storeforge/ui';
import { useState, type ReactNode } from 'react';
import { CloseIcon, MenuIcon } from '../icons';
import { AdminSidebar } from './admin-sidebar';

/**
 * Dashboard skeleton: sidebar fixed from 1024 px up, a drawer below that, and
 * the main view. Pages render inside `children`.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="flex min-h-dvh bg-bg">
      <AdminSidebar className="sticky top-0 hidden h-dvh lg:flex" />

      {drawerOpen ? (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu"
        >
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/30"
            onClick={() => setDrawerOpen(false)}
          />
          <AdminSidebar
            className="relative h-full shadow-dialog"
            onNavigate={() => setDrawerOpen(false)}
          />
          <Button
            variant="quiet"
            className="absolute top-3 left-[248px] bg-surface"
            aria-label="Close menu"
            onClick={() => setDrawerOpen(false)}
          >
            <CloseIcon />
          </Button>
        </div>
      ) : null}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center gap-2 border-b border-border bg-surface-sunken px-3 lg:hidden">
          <Button variant="quiet" aria-label="Open menu" onClick={() => setDrawerOpen(true)}>
            <MenuIcon />
          </Button>
          <span className="font-semibold">StoreForge</span>
        </header>
        <main className="min-w-0 flex-1 px-4 pt-6 pb-8 sm:px-8">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-5 flex flex-col gap-0.5">
      <h1 className="text-xl font-semibold">{title}</h1>
      {description ? <p className="text-sm text-text-secondary">{description}</p> : null}
    </div>
  );
}
