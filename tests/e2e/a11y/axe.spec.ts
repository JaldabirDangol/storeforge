import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, asOwner, PRODUCT, SHOP, toCheckout } from '../support.js';

/** Fails on serious and critical findings, naming the rule and the elements. */
async function scan(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page }).analyze();
  const bad = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  expect.soft(bad, page.url()).toEqual([]);
}

for (const scheme of ['light', 'dark'] as const) {
  test(`storefront pages pass axe (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`${SHOP}/`);
    await scan(page);
    await page.getByRole('link', { name: PRODUCT }).first().click();
    await expect(page.getByRole('heading', { name: PRODUCT })).toBeVisible();
    await scan(page);
    await toCheckout(page);
    await scan(page);
    await page.goto(`${SHOP}/cart`);
    await scan(page);
    await page.goto(`${SHOP}/search?q=tea`);
    await scan(page);
  });

  test(`dashboard pages pass axe (${scheme})`, async ({ browser }) => {
    const { page, context } = await asOwner(browser);
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of ['/admin', '/admin/orders', '/admin/products', '/admin/settings']) {
      await page.goto(`${ADMIN}${path}`);
      await scan(page);
    }
    await page.goto(`${ADMIN}/admin/orders`);
    await page.getByRole('link', { name: /#\d+/ }).first().click();
    await expect(page.getByRole('heading', { name: /Order #/ })).toBeVisible();
    await scan(page);
    await context.close();
  });
}
