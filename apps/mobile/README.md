# @storeforge/mobile

The shopper app for one store: Expo SDK 58, React Native 0.88, expo-router, TypeScript. It is a client of the API like the web storefront: **every business rule lives in `apps/api`**. The app shows what the API returns.

## Rules

- **No business rules in the app.** No price, total, discount, delivery charge, tax or stock is computed here. Prices, `itemCount`, `subtotal`, `readyForCheckout`, compare-at prices and "only N left" are displayed exactly as the API sends them. `formatMoney` only formats.
- **The API host with a bearer token, never cookies.** Requests go to `EXPO_PUBLIC_API_URL` with `X-Store-Id`, `Authorization: Bearer <token>` when signed in and `X-Cart-Token` when the app has a cart (src/api/middleware.ts). Every request is sent with `credentials: 'omit'`.
- **Secrets in secure storage only.** The session token and the cart token are kept with expo-secure-store; AsyncStorage holds only non-secret copies (guest wishlist slugs, the last cart and wishlist answers for offline display).
- **Idempotency.** `POST /store/checkout` and the pay endpoints need an `Idempotency-Key`: make one with `newIdempotencyKey()` per shopper action and reuse it for retries of that action.
- **No new dependencies without a reason.** Everything the screens need was installed with the foundation (see package.json); versions are pinned exactly, to the versions Expo SDK 58 expects.

## Running it

Expo Go is not enough: push notifications, Face ID / fingerprint, secure storage behaviour and app links need a **development build**.

```sh
bun install                      # at the repository root
bunx turbo run build --filter='@storeforge/mobile^...'   # builds packages/contracts and packages/api-client (dist/)

cd apps/mobile
export EXPO_PUBLIC_API_URL=https://api.example.com
export EXPO_PUBLIC_STORE_ID=00000000-0000-4000-8000-000000000000
export EXPO_PUBLIC_STORE_URL=https://shop.example.com
bunx expo run:android            # or: bunx expo run:ios (macOS with Xcode)
bunx expo start --dev-client     # later runs: start Metro for the installed development build
```

Release builds go through EAS (`eas build`), with the same variables set as EAS environment variables. `android/` and `ios/` are generated (`expo prebuild`, continuous native generation) and are not committed.

| Script | What it does |
| --- | --- |
| `bun run start` | Metro dev server |
| `bun run android` / `bun run ios` | Build and run a development build on a device or emulator |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run lint` | ESLint with the repository preset (`@storeforge/config/eslint`) |
| `bun run test` | Jest (`jest-expo` preset, Testing Library for React Native) |
| `bun run build` | `expo export` for Android and iOS into `dist/`: proves Metro resolves the whole monorepo. Needs no device |

`bunx turbo run build typecheck lint test --filter=@storeforge/mobile...` runs everything, building the workspace packages first.

## Settings (environment variables)

Set them in the shell or in EAS. The app never reads a `.env` file of its own; Expo inlines `EXPO_PUBLIC_*` values into the bundle at build time, so **none of them may be secret**.

| Variable | Required | Example | Used for |
| --- | --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | yes | `https://api.example.com` | Origin of the api host. Paths already hold `/api/v1` |
| `EXPO_PUBLIC_STORE_ID` | yes | a UUID | The store (tenant) id, sent as `X-Store-Id` |
| `EXPO_PUBLIC_STORE_URL` | yes | `https://shop.example.com` | The store host: media URLs (`/api/v1/store/media/...`), the payment return page, and web links that open the app (Android intent filters, iOS associated domains, only for https) |
| `EXPO_PUBLIC_EAS_PROJECT_ID` | for push | a UUID | EAS project id, needed for Expo push tokens |
| `EXPO_PUBLIC_STORE_NAME` | no | `Himal Store` | App name on the home screen (default "Storeforge Shop") |
| `STORE_APP_ID` | no | `np.himal.shop` | iOS bundle id and Android package; the default `np.storeforge.shop` is a placeholder to replace per store |

When the API, store id or store URL is missing, `isConfigured` (src/config/env.ts) is false.

App links on Android and iOS also need files on the store host (`/.well-known/assetlinks.json`, `/.well-known/apple-app-site-association`); they are not served yet; templates and what the store host must do are in [app-links/README.md](app-links/README.md).

## Folders

```text
apps/mobile/
├── app/                       expo-router routes; one file per screen (placeholders until built)
│   ├── _layout.tsx            providers, splash screen, root stack (all headers off: screens draw their own)
│   ├── +native-intent.tsx     maps incoming links to routes (src/linking/map-url.ts)
│   ├── (tabs)/                index (Home), categories (Explore), wishlist, cart (Bag), account
│   └── product/[slug] category/[slug] search checkout/ pay/[orderId] orders/ returns/
│       addresses/ sign-in account/{profile,sessions,delete,settings} lock +not-found
├── src/
│   ├── api/                   client, middleware, ApiError, unwrap, money, media, idempotency, types
│   ├── config/env.ts          the build-time settings
│   ├── data/                  shared query hooks: storefront, cart, wishlist
│   ├── state/                 query client, session, secure tokens, guest wishlist, offline cache, providers
│   ├── linking/map-url.ts     web path and app scheme to app route (pure, tested)
│   ├── navigation/            tab bar, tab list, placeholder screen
│   └── ui/                    design system: theme/ (tokens, colour parsing, store accent) and components/
└── test/                      Jest setup and render helper
```

Import with the `@/` alias (`@/ui`, `@/api`, `@/data`, `@/state/session`). Add a screen by replacing its route file; shared modules should not need changes for a single screen.

## Data layer

- `api` (src/api/client.ts) is the one typed client, built with `createApiClient` from `@storeforge/api-client`. Call it with the generated paths and wrap with `unwrap`, which returns the data or throws an `ApiError` (status, code, title, detail, errors[], requestId, retryAfter, isNetwork):

  ```ts
  const product = await unwrap(
    api.GET('/api/v1/store/products/{slug}', { params: { path: { slug } } }),
  );
  ```

- TanStack Query: 4xx answers are not retried (except 408 and 429, which wait for `Retry-After`), network errors and 5xx twice; mutations never retry on their own. Queries refetch when the app returns to the foreground or comes back online.
- Sign-in: call `POST /store/auth/verify` (or `/auth/phone/verify`); the middleware adds `X-Client: native` and the answer is `{ customer, token }`. Then `useSession().signIn(token, customer)`. `signOut()` calls `POST /store/auth/logout`, clears the tokens, the account's cached data and the offline copies. A 401 to a signed-in request signs out locally and sets `expired` (a toast says so).
- Cart: `useCart()`, `useAddToCart()`, `useUpdateCartItem()`, `useRemoveCartItem()`. Every answer is the whole cart and replaces the cache. `usePendingCartQuantities()` gives the quantities waiting for an answer, for an optimistic stepper.
- Wishlist: `useWishlist()`, `useAddToWishlist()`, `useRemoveFromWishlist()`, `useToggleWishlist()`. A guest's list lives on the device and is merged into the account at sign-in.
- Offline: the last good cart and wishlist answers are saved and shown at start; `useIsOffline()` (and `isOffline` on `useCart`/`useWishlist`) tells a screen to show them read only.

## Design system

`src/ui` mirrors the web tokens (packages/ui/src/tokens.css, docs/design/tokens.md) for React Native: the OKLCH colours converted to sRGB (a test keeps them equal), light and dark from the system, a 4 pt spacing scale, radii 6 / 8 / 12, two shadows (none in dark mode), type with body 16 and nothing under 12, motion 150 / 220 / 300 ms with ease-out, and reduced motion respected everywhere (fades instead of movement, no shimmer). The store's accent comes from `GET /store/storefront` → `theme`, computed on the server; the app only converts its `oklch()` strings for React Native.

Fonts are the system faces (San Francisco, Roboto) with tabular figures for money. Icons are Ionicons from `@expo/vector-icons`.
