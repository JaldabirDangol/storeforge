// One load step of the shop's traffic mix (docs/performance/strategy.md): 70 % browse, 15 % add
// to cart, 10 % cash-on-delivery checkout, 5 % staff order list. Run with run.sh.
import { check, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';

const vus = Number(__ENV.VUS || 10);
const shop = 'https://shop.storeforge.test';
const admin = 'https://admin.storeforge.test';
const target = `127.0.0.1:${__ENV.PERF_PORT || 28443}`;

const endpoints = [
  'api_home',
  'api_category',
  'api_product',
  'api_search',
  'api_cart_add',
  'api_quote',
  'api_checkout',
  'api_admin_orders',
  'page_home',
  'page_category',
  'page_product',
];
const thresholds = {
  'http_req_failed{phase:test}': ['rate<0.001'],
  'http_req_duration{kind:api}': ['p(95)<300', 'p(99)<800'],
};
// Listed so the summary reports each endpoint.
for (const name of endpoints) thresholds[`http_req_duration{name:${name}}`] = ['p(95)>=0'];

export const options = {
  hosts: { 'shop.storeforge.test:443': target, 'admin.storeforge.test:443': target },
  insecureSkipTLSVerify: true,
  summaryTrendStats: ['count', 'med', 'p(95)', 'p(99)', 'max'],
  tags: { phase: 'test' },
  thresholds,
  stages: [
    { duration: __ENV.RAMP || '2m', target: vus },
    { duration: __ENV.HOLD || '10m', target: vus },
  ],
};

const params = (name, kind, headers = {}) => ({ headers, tags: { name, kind } });
const get = (url, name, kind, headers) => {
  const res = http.get(url, params(name, kind, headers));
  check(res, { [`${name} 200`]: (r) => r.status === 200 });
  return res;
};
const post = (url, body, name, headers = {}) => {
  const res = http.post(
    url,
    JSON.stringify(body),
    params(name, 'api', { 'content-type': 'application/json', origin: shop, ...headers }),
  );
  check(res, { [`${name} 2xx`]: (r) => r.status >= 200 && r.status < 300 });
  return res;
};
const pick = (n) => 1 + Math.floor(Math.random() * n);

function browse() {
  const category = `category-${pick(8)}`;
  const product = `product-${pick(10000)}`;
  get(`${shop}/api/v1/store/home`, 'api_home', 'api');
  get(`${shop}/api/v1/store/categories/${category}`, 'api_category', 'api');
  get(`${shop}/api/v1/store/products/${product}`, 'api_product', 'api');
  if (Math.random() < 0.3) get(`${shop}/api/v1/store/search?q=wool+shawl`, 'api_search', 'api');
  const page = Math.random();
  if (page < 0.34) get(`${shop}/`, 'page_home', 'page');
  else if (page < 0.67) get(`${shop}/c/${category}`, 'page_category', 'page');
  else get(`${shop}/p/${product}`, 'page_product', 'page');
}

/** Adds one in-stock variant to this VU's cart; true when the cart took it. */
function addToCart() {
  let n = pick(10000);
  if (n % 20 === 7) n += 1;
  const product = get(`${shop}/api/v1/store/products/product-${n}`, 'api_product', 'api');
  if (product.status !== 200) return false;
  const variants = product.json('variants');
  const variantId = variants[pick(variants.length) - 1].id;
  return post(`${shop}/api/v1/store/cart/items`, { variantId }, 'api_cart_add').status === 201;
}

function checkout() {
  if (!addToCart()) return;
  const place = { province: 'Bagmati', district: 'Kathmandu' };
  const first = post(`${shop}/api/v1/store/checkout/quote`, place, 'api_quote');
  if (first.status !== 200) return;
  const rateId = first.json('deliveryOptions.0.rateId');
  const id = `${exec.vu.idInTest}-${exec.scenario.iterationInTest}`;
  post(
    `${shop}/api/v1/store/checkout`,
    {
      ...place,
      email: `load${id}@example.test`,
      name: 'Load Shopper',
      phone: `97${String(Date.now() % 1e8).padStart(8, '0')}`,
      municipality: 'Kathmandu',
      street: 'Ward 4',
      rateId,
      paymentMethod: 'cod',
    },
    'api_checkout',
    { 'idempotency-key': `load-${id}-${Date.now()}` },
  );
}

function staff() {
  const query = ['', '?status=pending', '?q=Customer+123', '?paymentStatus=paid'][pick(4) - 1];
  get(`${admin}/api/v1/admin/orders${query}`, 'api_admin_orders', 'api', {
    cookie: __ENV.PERF_ADMIN_COOKIE,
  });
}

export default function () {
  const roll = Math.random();
  if (roll < 0.7) browse();
  else if (roll < 0.85) addToCart();
  else if (roll < 0.95) checkout();
  else staff();
  sleep(1 + Math.random() * 2);
}
