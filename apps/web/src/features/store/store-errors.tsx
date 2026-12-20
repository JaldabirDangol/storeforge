import { Button, buttonVariants } from '@storeforge/ui';
import { Link, useRouter, useRouterState } from '@tanstack/react-router';
import type { ReactNode } from 'react';

/** Storefront error pages: plain, no dashboard look, no platform branding beyond a word. */
export function StoreNotFound() {
  return (
    <main id="main" className="mx-auto flex max-w-180 flex-col gap-3 px-4 py-24 text-md">
      <h1 className="text-2xl font-semibold">Store not found</h1>
      <p className="text-text-secondary">
        There is no shop at this address. Check the link, or ask the shop for its address.
      </p>
    </main>
  );
}

export function StoreUnavailable() {
  return (
    <main id="main" className="mx-auto flex max-w-180 flex-col gap-3 px-4 py-24 text-md">
      <h1 className="text-2xl font-semibold">This shop is not available right now</h1>
      <p className="text-text-secondary">Please try again in a few minutes.</p>
    </main>
  );
}

/** A message in the middle of the store shell, with a way on. */
function PageMessage({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-120 flex-col items-center gap-3 px-4 py-24 text-center">
      <svg
        viewBox="0 0 24 24"
        width="40"
        height="40"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        aria-hidden="true"
        className="text-text-muted"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5M12 16.5v.01" />
      </svg>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="text-text-secondary">{text}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-3">{children}</div>
    </div>
  );
}

const homeLink = () => (
  <Link to="/" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
    Go to the home page
  </Link>
);

/** Inside the store shell: a product or category that is not (or no longer) published. */
export function PageNotFound() {
  return (
    <PageMessage
      title="Page not found"
      text="This product or category is not in the shop any more."
    >
      {homeLink()}
    </PageMessage>
  );
}

export function PageUnavailable() {
  const router = useRouter();
  const loading = useRouterState({ select: (s) => s.isLoading });
  return (
    <PageMessage
      title="This page could not be loaded"
      text="Something went wrong on the way. Check your connection, then try again."
    >
      <Button size="lg" loading={loading} onClick={() => void router.invalidate()}>
        Try again
      </Button>
      {homeLink()}
    </PageMessage>
  );
}
