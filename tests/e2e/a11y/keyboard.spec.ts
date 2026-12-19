import { expect, test, type Locator, type Page } from '@playwright/test';
import { ADMIN, asOwner, PRODUCT, SHOP } from '../support.js';

/** Presses Tab until `target` has focus: proves a keyboard user can reach it. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await expect(target).toBeVisible();
  for (let i = 0; i < 150; i += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`not reachable by Tab: ${target}`);
}

async function type(page: Page, label: string, value: string): Promise<void> {
  await tabTo(page, page.getByLabel(label));
  await page.keyboard.type(value);
}

test('checkout and order processing with the keyboard only', async ({ browser, page }) => {
  await page.goto(`${SHOP}/`);
  await tabTo(page, page.getByRole('link', { name: PRODUCT }).first());
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('button', { name: 'Add to bag' }));
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('link', { name: /bag, 1 item/i }));
  await page.keyboard.press('Enter');
  await tabTo(page, page.getByRole('link', { name: 'Checkout' }));
  await page.keyboard.press('Enter');

  await type(page, 'Full name', 'Hari Thapa');
  await type(page, 'Phone', '9800000009');
  await type(page, 'Email', 'keys@buyer.test');
  await tabTo(page, page.getByLabel('Province'));
  await page.keyboard.type('Bagmati');
  await type(page, 'District', 'Kathmandu');
  await type(page, 'Municipality', 'Kathmandu');
  await type(page, 'Street, ward or area', 'Ward 4');
  await tabTo(page, page.getByRole('button', { name: 'Place order' }));
  await page.keyboard.press('Enter');
  const heading = page.getByRole('heading', { name: /Order #\d+ placed/ });
  await expect(heading).toBeVisible();
  const number = /#(\d+)/.exec((await heading.textContent()) ?? '')![1];

  const staff = await asOwner(browser);
  await staff.page.goto(`${ADMIN}/admin/orders`);
  await tabTo(staff.page, staff.page.getByRole('link', { name: new RegExp(`#${number}\\b`) }));
  await staff.page.keyboard.press('Enter');
  await tabTo(staff.page, staff.page.getByRole('button', { name: 'Confirm order' }));
  await staff.page.keyboard.press('Enter');
  await expect(staff.page.getByLabel('Courier')).toBeVisible();
  await type(staff.page, 'Courier', 'Upaya');
  await staff.page.keyboard.press('Enter');
  await tabTo(staff.page, staff.page.getByRole('button', { name: 'Mark as delivered' }));
  await staff.page.keyboard.press('Enter');
  await expect(staff.page.getByText('Delivered').first()).toBeVisible();
  await staff.context.close();
});
