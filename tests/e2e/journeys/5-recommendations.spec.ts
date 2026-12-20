import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, asOwner, SHOP } from '../support.js';

const NAMES = ['Trail Shoe', 'Road Shoe', 'Canvas Shoe', 'City Shoe', 'Desk Lamp', 'Floor Lamp'];

/** The lists load when the shopper gets near them. */
async function toSuggestions(page: Page): Promise<void> {
  await page.locator('.store-suggested').scrollIntoViewIfNeeded();
}

/** Resolves when what was done has been sent. */
const saved = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith('/store/activity') && r.status() === 204);

test('suggestions follow what the shopper does, can be turned off, and are counted', async ({
  browser,
}) => {
  const { page: staff, context: staffContext } = await asOwner(browser);
  await staff.goto(`${ADMIN}/admin/products`);
  // The forms have their own journey; here only the products matter.
  const made = await staff.evaluate(async (names) => {
    const ids: string[] = [];
    const api = async (path: string, body: object) => {
      const res = await fetch(`/api/v1/admin${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
      return res.json();
    };
    const kinds: Record<string, string> = {};
    for (const name of ['Shoe', 'Lamp']) {
      kinds[name] = (await api('/categories', { name: `${name}s`, published: true })).id;
    }
    for (const title of names) {
      const product = await api('/products', {
        title,
        categoryIds: [kinds[title.split(' ')[1]!]],
        variants: [{ price: { amount: 500000, currency: 'NPR' }, sku: title.replace(' ', '-') }],
      });
      ids.push(product.id);
      await api(`/products/${product.id}/publish`, {});
      await api(`/inventory/variants/${product.variants[0].id}/adjustments`, {
        delta: 20,
        reason: 'received',
      });
    }
    return ids;
  }, NAMES);

  const context = await browser.newContext();
  const page = await context.newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

  let sent = saved(page);
  await page.goto(`${SHOP}/p/trail-shoe`);
  // Rendered by the server, the closest first.
  await expect(page.getByRole('heading', { name: 'Similar products' })).toBeVisible();
  await expect(page.locator('section[aria-labelledby=related]')).toContainText('Road Shoe');
  await expect(page.locator('section[aria-labelledby=related]')).not.toContainText('Lamp');
  await page.getByRole('button', { name: 'Add to bag' }).first().click();
  await sent;

  await page.goto(`${SHOP}/`);
  await toSuggestions(page);
  const mine = page.getByRole('region', { name: 'Recommended for you' });
  await expect(mine.getByRole('listitem').first()).toContainText('Shoe');
  // It is in the bag already.
  await expect(mine).not.toContainText('Trail Shoe');
  await mine.scrollIntoViewIfNeeded();
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id),
  ).toEqual([]);

  sent = saved(page);
  await mine.getByRole('listitem').first().getByRole('heading').getByRole('link').click();
  await expect(page).toHaveURL(/\/p\//);
  await sent;

  await staff.goto(`${ADMIN}/admin/recommendations`);
  const byList = staff.getByRole('region', { name: 'By list' });
  await expect(byList.getByRole('row', { name: /Recommended for you/ })).toContainText('1');
  const staffAxe = await new AxeBuilder({ page: staff }).analyze();
  expect(
    staffAxe.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => v.id),
  ).toEqual([]);

  await page.goto(`${SHOP}/`);
  await toSuggestions(page);
  const choice = page.getByRole('switch', { name: /Suggestions from/ });
  await choice.click();
  await expect(choice).toHaveAttribute('aria-checked', 'false');
  await expect(mine).toHaveCount(0);
  expect((await context.cookies()).map((c) => c.name)).not.toContain('__Host-store_visitor');
  expect(problems).toEqual([]);
  await context.close();

  // The journeys after this one expect the first product on the home page.
  const status = await staff.evaluate(
    (ids) =>
      Promise.all(
        ids.map(async (id) => {
          const res = await fetch(`/api/v1/admin/products/${id}/unpublish`, { method: 'POST' });
          return res.status;
        }),
      ),
    made,
  );
  expect(status).toEqual(made.map(() => 200));
  await staffContext.close();
});
