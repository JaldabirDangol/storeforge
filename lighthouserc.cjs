// Lighthouse budgets (docs/performance/strategy.md), phone profile, against the stack from
// tests/load/stack.sh. LH_SET picks the pages: public (default), cart or admin.
const set = process.env.LH_SET || 'public';
const shop = 'https://shop.storeforge.test';
const admin = 'https://admin.storeforge.test';
const port = process.env.PERF_PORT || 28443;

const sets = {
  public: { urls: [`${shop}/`, `${shop}/c/category-1`, `${shop}/p/product-8`] },
  cart: { urls: [`${shop}/cart`, `${shop}/checkout`], cookie: process.env.PERF_CART_COOKIE },
  admin: {
    urls: [`${admin}/admin`, `${admin}/admin/orders`],
    cookie: process.env.PERF_ADMIN_COOKIE,
  },
};
const { urls, cookie } = sets[set];
if (set !== 'public' && !cookie) throw new Error(`source session.env first: no cookie for ${set}`);

const score = (min) => ['error', { minScore: min, aggregationMethod: 'median-run' }];
const atMost = (max) => ['error', { maxNumericValue: max, aggregationMethod: 'median-run' }];

module.exports = {
  ci: {
    collect: {
      url: urls,
      numberOfRuns: Number(process.env.LH_RUNS || 3),
      settings: {
        chromeFlags: `--headless=new --no-sandbox --ignore-certificate-errors --host-resolver-rules="MAP *.storeforge.test:443 127.0.0.1:${port}"`,
        ...(cookie ? { extraHeaders: JSON.stringify({ Cookie: cookie }) } : {}),
        // Cart, checkout and the dashboard are kept out of search engines on purpose.
        ...(set === 'public' ? {} : { skipAudits: ['is-crawlable'] }),
      },
    },
    assert: {
      assertions: {
        'categories:performance': score(0.9),
        'categories:accessibility': score(0.95),
        'categories:best-practices': score(0.95),
        ...(set === 'admin' ? {} : { 'categories:seo': score(0.95) }),
        'largest-contentful-paint': atMost(2500),
        'cumulative-layout-shift': atMost(0.1),
        // First-load JavaScript, compressed: 150 KB on the storefront, 200 KB on the dashboard.
        'resource-summary:script:size': atMost((set === 'admin' ? 200 : 150) * 1024),
      },
    },
    upload: { target: 'filesystem', outputDir: `.lighthouseci/${set}` },
  },
};
