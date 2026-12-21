// The Content-Security-Policy of an HTML page. Kept apart from server.mjs so it can be tested.

// Scripts run only from this origin, or inline with the request's own nonce. Styles allow
// inline because React sets `style` attributes (the store's brand colour among them).
// Third parties: the two video players in a frame, and, only for a store that set them up,
// Google Analytics and Meta Pixel.

/** Request-to-server header by which a store page asks for an analytics provider's hosts. */
export const ANALYTICS_HEADER = 'x-csp-analytics';

const PROVIDERS = {
  // developers.google.com/tag-platform/security/guides/csp, "without any Ads features".
  ga: {
    script: ['https://www.googletagmanager.com'],
    img: ['https://www.googletagmanager.com', 'https://*.google-analytics.com'],
    connect: [
      'https://www.googletagmanager.com',
      'https://*.google-analytics.com',
      'https://*.google.com',
    ],
  },
  // Hosts of the Meta Pixel base code (loader, and the /tr beacon). Meta publishes no CSP list.
  meta: {
    script: ['https://connect.facebook.net'],
    img: ['https://www.facebook.com'],
    connect: ['https://www.facebook.com'],
  },
};

/**
 * `analytics` is the header's value, such as `ga meta`; unknown words are ignored. `connect` is
 * what every page may connect to: this origin, plus the error service's when one is set.
 */
export function contentSecurityPolicy(nonce, analytics = '', connect = "'self'") {
  const wanted = analytics.split(' ').filter((name) => Object.hasOwn(PROVIDERS, name));
  const hosts = (kind) => wanted.flatMap((name) => PROVIDERS[name][kind]);
  return [
    "default-src 'self'",
    ["script-src 'self'", `'nonce-${nonce}'`, ...hosts('script')].join(' '),
    "style-src 'self' 'unsafe-inline'",
    ["img-src 'self' data: blob:", ...hosts('img')].join(' '),
    "font-src 'self' data:",
    [`connect-src ${connect}`, ...hosts('connect')].join(' '),
    'frame-src https://www.youtube-nocookie.com https://player.vimeo.com',
    "object-src 'none'",
    "base-uri 'self'",
    // eSewa's checkout is a form posted to its host, which may move on within its domain.
    "form-action 'self' https://*.esewa.com.np",
    "frame-ancestors 'none'",
  ].join('; ');
}
