import { expect, test } from '@playwright/test';
import { asOwner, BANK, PRODUCT, SHOP } from '../support.js';

// Journeys 2 and 4: onboarding, then a product the shopper can see.
test('the owner sets up the store and publishes a product', async ({ browser }) => {
  const { page, context } = await asOwner(browser);
  await page.goto('/admin/settings');
  await page.getByLabel('Instructions').fill(BANK);
  await page.getByRole('button', { name: /save/i }).first().click();
  await expect(page.getByText('Store details saved')).toBeVisible();

  await page.getByRole('button', { name: 'Add a delivery zone' }).click();
  await page.getByLabel('Zone name').fill('Everywhere');
  await page.getByLabel('Rate 1 name').fill('Standard');
  await page.getByLabel(/Rate 1 price/).fill('150');
  await page.getByRole('dialog').getByRole('button', { name: 'Save zone' }).click();
  await expect(page.getByText('Delivery zone “Everywhere” saved')).toBeVisible();

  await page.goto('/admin/products/new');
  await page.getByLabel('Product name').fill(PRODUCT);
  await page
    .getByRole('textbox', { name: /^Price/ })
    .first()
    .fill('850');
  await page.getByRole('button', { name: /save/i }).click();
  await expect(page.getByRole('heading', { name: PRODUCT })).toBeVisible();
  await page.getByRole('button', { name: /^publish/i }).click();
  await expect(page.getByText('Product is published')).toBeVisible();

  await page.goto('/admin/stock');
  await page.getByRole('button', { name: `Adjust stock of ${PRODUCT}` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('How many').fill('50');
  await dialog.locator('button[type=submit]').click();
  await expect(dialog).toBeHidden();
  await context.close();

  const shopper = await browser.newContext();
  const shop = await shopper.newPage();
  await shop.goto(`${SHOP}/`);
  await expect(shop.getByRole('link', { name: PRODUCT }).first()).toBeVisible();
  await shopper.close();
});
