# App links (iOS universal links, Android app links)

So that a tap on a store web link (`https://<store host>/p/<slug>`, `/c/<slug>`,
`/collections/<slug>`, `/orders/<id>`) opens the app instead of the browser, the phone checks two
files on the **store host** (`EXPO_PUBLIC_STORE_URL`). The app side is done: `app.config.ts` adds
`applinks:<store host>` (iOS `associatedDomains`) and a verified (`autoVerify: true`) Android
intent filter for those paths, both only when `EXPO_PUBLIC_STORE_URL` is an `https` URL, and
`app/+native-intent.tsx` maps the link to a screen (`src/linking/map-url.ts`).

## The two files

Templates are in this folder. Replace the placeholders for each store's build:

| File | Placeholder | Value |
| --- | --- | --- |
| `apple-app-site-association` | `<APPLE_TEAM_ID>` | Apple Developer team id (10 characters, developer.apple.com > Membership) |
| | `<IOS_BUNDLE_ID>` | `ios.bundleIdentifier` (`STORE_APP_ID`, default `np.storeforge.shop`) |
| `assetlinks.json` | `<ANDROID_PACKAGE>` | `android.package` (`STORE_APP_ID`) |
| | `<SHA256_CERT_FINGERPRINT>` | SHA-256 of the **app signing** certificate: Play Console > App integrity, or `eas credentials` (upload key and Play signing key differ; list both if needed) |

They must be served at:

- `https://<store host>/.well-known/apple-app-site-association` (no extension, no redirect,
  `Content-Type: application/json`). Apple fetches it through its CDN when the app is installed.
- `https://<store host>/.well-known/assetlinks.json` (`Content-Type: application/json`, no
  redirect). Android verifies it at install.

## Serving them (not done yet: needs a web or Caddy change)

Today the store host sends every path outside `/api/v1/store` to the web app, which has no such
routes, so both URLs answer 404 and links open in the browser. One of these is needed:

- **Web app (fits hosted, multi-store installs):** two routes in `apps/web` for
  `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` that answer with the
  JSON above for the store of the request's host, built from per-store settings (team id, bundle
  id, package, fingerprints), which the api would need to store and expose.
- **Caddy (fits a single-store install):** in the `https://` store site block
  (`infrastructure/caddy/Caddyfile`), before `import store_routes`, a
  `handle /.well-known/apple-app-site-association` and a `handle /.well-known/assetlinks.json` that
  `respond` with the file (or `file_server` from a mounted folder) and set
  `header Content-Type application/json`.

Check after deploying: `curl -i https://<store host>/.well-known/apple-app-site-association`,
Google's Statement List tester, and on a phone `adb shell pm get-app-links <package>` (Android) or
a tap on a link in Notes (iOS; long-press shows "Open in <app>").
