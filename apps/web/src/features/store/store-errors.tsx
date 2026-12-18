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
