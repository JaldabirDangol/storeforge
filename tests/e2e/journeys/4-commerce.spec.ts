import { expect, test } from '@playwright/test';
import {
  asOwner,
  fillAddress,
  mailTo,
  openOrder,
  placeOrder,
  SHOP,
  toCheckout,
} from '../support.js';

const STORE_EMAIL = 'orders@storeforge.test';

test('the store is emailed about a new order at its contact email', async ({ browser, page }) => {
  const staff = await asOwner(browser);
  await staff.page.goto('/admin/settings');
  await staff.page.getByLabel('Contact email').fill(STORE_EMAIL);
  await staff.page.getByRole('button', { name: 'Save store details' }).click();
  await expect(staff.page.getByText('Store details saved')).toBeVisible();
  await staff.context.close();

  await toCheckout(page);
  await fillAddress(page, 'alert@buyer.test', '9800000011');
  const number = await placeOrder(page);
  await expect
    .poll(async () => (await mailTo(STORE_EMAIL)).join('\n'), { timeout: 30_000 })
    .toContain(`New order #${number}`);
});

test('cash on delivery is switched off and on again', async ({ browser, page }) => {
  const staff = await asOwner(browser);
  const setCod = async (on: boolean) => {
    await staff.page.goto('/admin/settings');
    await staff.page.getByLabel('Accept cash on delivery').setChecked(on);
    await staff.page.getByRole('button', { name: 'Save store details' }).click();
    await expect(staff.page.getByText('Store details saved')).toBeVisible();
  };

  await setCod(false);
  await toCheckout(page);
  await fillAddress(page, 'nocod@buyer.test', '9800000012');
  await expect(page.getByRole('radio', { name: /Bank transfer/ })).toBeChecked();
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toHaveCount(0);
  await placeOrder(page);

  await setCod(true);
  await toCheckout(page);
  await fillAddress(page, 'cod-again@buyer.test', '9800000015');
  await expect(page.getByRole('radio', { name: /Cash on delivery/ })).toBeVisible();
  await staff.context.close();
});

test('a paid order that is cancelled has its refund marked as paid', async ({ browser, page }) => {
  await toCheckout(page);
  await fillAddress(page, 'refund@buyer.test', '9800000013');
  await page.getByRole('radio', { name: /Bank transfer/ }).check();
  const number = await placeOrder(page);

  const staff = await asOwner(browser);
  await openOrder(staff.page, number);
  await staff.page.getByLabel('Transfer reference').fill('TXN-77');
  await staff.page.locator('#payment ~ form button[type=submit]').click();
  await expect(staff.page.getByLabel('Transfer reference')).toBeHidden();
  await staff.page.getByRole('button', { name: 'Cancel order' }).click();
  await staff.page
    .getByRole('alertdialog')
    .or(staff.page.getByRole('dialog'))
    .getByRole('button', { name: 'Cancel order' })
    .click();
  await expect(staff.page.getByText('Refund due').first()).toBeVisible();

  await staff.page.getByLabel('Refund reference (optional)').fill('REF-9');
  await staff.page.getByRole('button', { name: 'Mark refund as paid' }).click();
  await expect(staff.page.getByText(/Refunded .* reference REF-9/)).toBeVisible();
  await expect(staff.page.getByText('Refund due')).toHaveCount(0);
  await staff.context.close();
});

test('a blocked customer is refused until unblocked', async ({ browser, page }) => {
  await toCheckout(page);
  await fillAddress(page, 'blocked@buyer.test', '9800000014');
  const number = await placeOrder(page);

  const staff = await asOwner(browser);
  await openOrder(staff.page, number);
  await staff.page.getByRole('button', { name: 'Block this customer' }).click();
  await staff.page
    .getByRole('alertdialog')
    .or(staff.page.getByRole('dialog'))
    .getByRole('button', { name: 'Block', exact: true })
    .click();

  await toCheckout(page);
  await fillAddress(page, 'blocked@buyer.test', '9800000014');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await expect(page).toHaveURL(`${SHOP}/checkout`);

  await staff.page.goto('/admin/customers');
  for (const value of ['9800000014', 'blocked@buyer.test']) {
    const unblock = staff.page.getByRole('button', { name: new RegExp(`Unblock.*${value}`) });
    await unblock.click();
    await expect(unblock).toHaveCount(0);
  }
  await expect(staff.page.getByText('Nobody is blocked.')).toBeVisible();
  await staff.context.close();

  await page.reload();
  await fillAddress(page, 'blocked@buyer.test', '9800000014');
  await placeOrder(page);
});

test('an option is added to an existing product', async ({ browser }) => {
  const { page, context } = await asOwner(browser);
  await page.goto('/admin/products/new');
  await page.getByLabel('Product name').fill('Plain Mug');
  await page
    .getByRole('textbox', { name: /^Price/ })
    .first()
    .fill('400');
  await page.getByRole('button', { name: /save/i }).click();
  await expect(page.getByRole('heading', { name: 'Plain Mug' })).toBeVisible();

  await page.getByRole('button', { name: 'Add option' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Option name').fill('Colour');
  await dialog.getByLabel('Values').fill('White, Blue');
  await dialog.getByRole('button', { name: 'Add option' }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await expect(page.getByText('Blue, White').or(page.getByText('White, Blue'))).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edit option Colour' })).toBeVisible();
  await context.close();
});
