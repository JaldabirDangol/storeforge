/** The store's `https://host`, taken from the storefront layout's loader data. */
export const storeOrigin = (matches: readonly { loaderData?: unknown }[]): string =>
  matches
    .map((match) => (match.loaderData as { origin?: unknown } | undefined)?.origin)
    .find((origin): origin is string => typeof origin === 'string') ?? '';
