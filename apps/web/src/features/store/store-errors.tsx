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
        <a href="/">Go to the home page</a>
      </p>
    </div>
  );
}

export function PageUnavailable() {
  return (
    <div className="flex max-w-160 flex-col gap-3 py-12">
      <h1 className="text-2xl font-semibold">This page could not be loaded</h1>
      <p className="text-text-secondary">Please try again in a few minutes.</p>
    </div>
  );
}
