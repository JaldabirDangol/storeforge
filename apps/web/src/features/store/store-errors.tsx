import { Button, buttonVariants } from '@storeforge/ui';
import { Link, useRouter, useRouterState } from '@tanstack/react-router';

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

/** Inside the store shell: a product or category that is not (or no longer) published. */
export function PageNotFound() {
  return (
    <div className="flex max-w-160 flex-col gap-3 py-12">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <p className="text-text-secondary">This product or category is not in the shop any more.</p>
      <p>
        <Link to="/" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
          Go to the home page
        </Link>
      </p>
    </div>
  );
}

export function PageUnavailable() {
  const router = useRouter();
  const loading = useRouterState({ select: (s) => s.isLoading });
  return (
    <div className="flex max-w-160 flex-col items-start gap-3 py-12">
      <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
      <p className="text-text-secondary">Check your connection, then try again.</p>
      <Button size="lg" loading={loading} onClick={() => void router.invalidate()}>
        Try again
      </Button>
    </div>
  );
}
