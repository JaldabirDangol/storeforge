/**
 * The cases of docs/security/security-tests.md that need a browser and Caddy: SEC-HDR-01 to 03,
 * SEC-AUTH-05, SEC-AUTHZ-05 (routing), SEC-CSRF-01, SEC-UPLOAD-04 / SEC-INPUT-05 and SEC-XSS-03.
 */
import { expect, test, type Page } from '@playwright/test';
import {
  ADMIN,
  asOwner,
  fillAddress,
  openOrder,
  placeOrder,
  SHOP,
  toCheckout,
} from '../support.js';

/** A request made by the page itself, so it goes through the browser's host mapping. */
const send = (page: Page, url: string, init: RequestInit = {}) =>
  page.evaluate(
    async ([u, i]) => {
      const res = await fetch(u as string, i as RequestInit);
      return res.status;
    },
    [url, init] as const,
  );

test('SEC-HDR-01 every page has a CSP with a fresh nonce and nothing violates it', async ({
  browser,
}) => {
  const { page, context } = await asOwner(browser);
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(`${page.url()}: ${m.text()}`);
  });
  const nonces = new Set<string>();
  const urls = [`${SHOP}/`, `${SHOP}/cart`, `${SHOP}/checkout`, `${ADMIN}/admin`];
  urls.push(
    `${ADMIN}/admin/orders`,
    `${ADMIN}/admin/products`,
    `${ADMIN}/admin/settings`,
    `${SHOP}/`,
  );
  for (const url of urls) {
    const res = await page.goto(url);
    const csp = res!.headers()['content-security-policy'] ?? '';
    const script = /script-src ([^;]+)/.exec(csp)?.[1] ?? '';
    expect(script, url).toMatch(/'nonce-[^']+'/);
    expect(script, url).not.toMatch(/unsafe-/);
    expect(csp, url).toContain("frame-ancestors 'none'");
    nonces.add(script);
    await page.waitForLoadState('networkidle');
  }
  expect(nonces.size).toBe(urls.length);
  expect(violations).toEqual([]);
  await context.close();
});

test('SEC-HDR-02 and 03 security headers on both hosts, and no CORS', async ({ page }) => {
  for (const url of [`${SHOP}/`, `${ADMIN}/admin/sign-in`, `${ADMIN}/api/v1/health/ready`]) {
    const headers = (await page.goto(url))!.headers();
    expect(headers['strict-transport-security'], url).toContain('max-age=');
    expect(headers['x-content-type-options'], url).toBe('nosniff');
    expect(headers['referrer-policy'], url).toBeTruthy();
    expect(headers.server, url).toBeUndefined();
    expect(headers['x-powered-by'], url).toBeUndefined();
    expect(headers['access-control-allow-origin'], url).toBeUndefined();
  }
  const insecure = await page.goto(`${SHOP.replace('https', 'http')}/`);
  expect(insecure!.url()).toBe(`${SHOP}/`);
});

test('SEC-AUTHZ-05 each host serves only its own routes', async ({ page }) => {
  await page.goto(`${SHOP}/`);
  for (const path of [
    '/api/v1/admin/me',
    '/api/v1/auth/get-session',
    '/admin',
    '/internal/tls/ask',
  ]) {
    expect(await send(page, path), `shop ${path}`).toBe(404);
  }
  await page.goto(`${ADMIN}/admin/sign-in`);
  for (const path of ['/api/v1/store/home', '/internal/tls/ask?domain=shop.storeforge.test']) {
    expect(await send(page, path), `dashboard ${path}`).toBe(404);
  }
});

test('SEC-AUTH-05 the staff cookie is host-only, Secure, HttpOnly and Lax', async ({ browser }) => {
  const { context } = await asOwner(browser);
  const cookies = await context.cookies();
  const staff = cookies.find((c) => c.name === '__Host-staff_session')!;
  expect(staff).toMatchObject({
    domain: new URL(ADMIN).host,
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
  });
  expect((await context.cookies(SHOP)).map((c) => c.name)).not.toContain('__Host-staff_session');
  await context.close();
});

test('SEC-CSRF-01 the shop, a same-site sibling, cannot write as the signed-in owner', async ({
  browser,
}) => {
  const { page, context } = await asOwner(browser);
  // A page of the attacker's on the shop origin, without our CSP, which would stop the form too.
  await page.route(`${SHOP}/attack`, (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>x</title>' }),
  );
  await page.goto(`${SHOP}/attack`);
  const refused = page.waitForResponse((r) => r.url() === `${ADMIN}/api/v1/admin/categories`);
  await page.setContent(
    `<form method="post" enctype="text/plain" action="${ADMIN}/api/v1/admin/categories">
       <input name='{"name":"Planted","x":"' value='"}'><button>go</button></form>`,
  );
  await page.getByRole('button', { name: 'go' }).click();
  expect((await refused).status()).toBe(403);
  await page.goto(`${ADMIN}/admin/categories`);
  await expect(page.getByRole('heading', { name: 'Categories' })).toBeVisible();
  await expect(page.getByText('Planted')).toHaveCount(0);
  await context.close();
});

test('SEC-UPLOAD-04 and SEC-INPUT-05 an oversized request is refused at the edge', async ({
  page,
}) => {
  await page.goto(`${SHOP}/`);
  const status = await page.evaluate(async () => {
    const res = await fetch('/api/v1/store/cart/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(12 * 1024 * 1024),
    });
    return res.status;
  });
  expect(status).toBe(413);
});

test('SEC-XSS-03 script in shopper input is shown as text', async ({ browser, page }) => {
  const payload = '<img src=x onerror="window.__xss=1">';
  await toCheckout(page);
  await fillAddress(page, 'xss@buyer.test', '9800000004');
  await page.getByLabel('Full name').fill(payload);
  const number = await placeOrder(page);
  await expect(page.getByText(payload, { exact: false }).first()).toBeVisible();

  const staff = await asOwner(browser);
  await openOrder(staff.page, number);
  await expect(staff.page.getByText(payload, { exact: false }).first()).toBeVisible();
  for (const p of [page, staff.page]) {
    expect(await p.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  }
  await staff.context.close();
});
