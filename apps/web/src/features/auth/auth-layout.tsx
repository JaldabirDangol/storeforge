import { SkipLink } from '@storeforge/ui';
import type { ReactNode } from 'react';

/** Centered 360 px column on the page background. No marketing panel or illustration. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg">
      <SkipLink />
      <main
        id="main"
        className="mx-auto flex w-full max-w-90 flex-1 flex-col justify-center px-4 py-12"
      >
        <p className="mb-8 flex items-center gap-2 font-semibold text-text-primary">
          <span
            aria-hidden="true"
            className="flex size-7 items-center justify-center rounded-md bg-accent text-sm text-on-accent"
          >
            S
          </span>
          StoreForge
        </p>
        {children}
      </main>
    </div>
  );
}

/** Title block for an auth page: the page's one <h1>. */
export function AuthHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-1">
      <h1 className="text-xl font-semibold">{title}</h1>
      {children ? <p className="text-text-secondary">{children}</p> : null}
    </div>
  );
}
