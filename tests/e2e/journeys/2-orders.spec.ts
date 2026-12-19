import { devices, expect, test } from '@playwright/test';
import {
  asOwner,
  fillAddress,
  mailTo,
  openOrder,
  placeOrder,
  SHOP,
  toCheckout,
} from '../support.js';

// Journeys 7, 8 and 10: the Phase 2 gate, a COD order taken on the shop and fulfilled by staff.
test('a cash on delivery order is placed, shipped and delivered', async ({ browser, page }) => {
  await toCheckout(page);
  await fillAddress(page, 'cod@buyer.test', '9800000001');
  const number = await placeOrder(page);
  const orderPage = page.url();

  const staff = await asOwner(browser);
  await openOrder(staff.page, number);
  await staff.page.getByRole('button', { name: 'Confirm order' }).click();
  await staff.page.getByLabel('Courier').fill('Upaya');
  await staff.page.getByLabel('Tracking number').fill('UP-1234');
  await staff.page.locator('#fulfilment ~ form button[type=submit]').click();
  await staff.page.getByRole('button', { name: 'Mark as delivered' }).click();
  await expect(staff.page.getByText('Delivered').first()).toBeVisible();
  await staff.context.close();

  await page.goto(orderPage);
  await page.reload();
  await expect(page.getByText('UP-1234')).toBeVisible();
  await expect
    .poll(async () => (await mailTo('cod@buyer.test')).length, { timeout: 30_000 })
    .toBeGreaterThan(0);
});

test('a bank transfer order is confirmed with its reference', async ({ browser, page }) => {
  await toCheckout(page);
  await fillAddress(page, 'bank@buyer.test', '9800000002');
  await page.getByRole('radio', { name: /Bank transfer/ }).check();
  const number = await placeOrder(page);

  const staff = await asOwner(browser);
  await openOrder(staff.page, number);
  await staff.page.getByLabel('Transfer reference').fill('TXN-42');
  await staff.page.locator('#payment ~ form button[type=submit]').click();
  await expect(staff.page.getByText('TXN-42').first()).toBeVisible();
  await expect(staff.page.getByLabel('Transfer reference')).toBeHidden();
  await staff.context.close();
});

test('a missing phone number is reported and nothing is ordered', async ({ page }) => {
  await toCheckout(page);
  await fillAddress(page, 'nophone@buyer.test', '');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page).toHaveURL(`${SHOP}/checkout`);
  await expect(page.getByLabel('Phone')).toBeFocused();
});

// Journey 14: the same checkout on a small phone, slow network and slow processor.
test.describe('on a phone', () => {
  const { defaultBrowserType: _, ...phone } = devices['iPhone SE'];
  test.use({ ...phone, viewport: { width: 375, height: 667 } });

  test('checkout works at 375 px on slow 4G with a 4x slower CPU', async ({ page }) => {
    test.setTimeout(180_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 150,
      downloadThroughput: (1.6 * 1024 * 1024) / 8,
      uploadThroughput: (750 * 1024) / 8,
    });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

    await toCheckout(page);
    await fillAddress(page, 'phone@buyer.test', '9800000003');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, 'no sideways scrolling').toBe(0);
    await placeOrder(page);
  });
});
