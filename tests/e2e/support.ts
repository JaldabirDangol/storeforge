import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { ADMIN, MAIL_PORT, SHOP, STACK_DIR } from './env.mjs';

export { ADMIN, SHOP };
export const PASSWORD = 'Correct horse battery 9!';
export const OWNER_STATE = `${STACK_DIR}/owner-state.json`;
export const PRODUCT = 'Himalayan Tea';
export const BANK = 'Nabil Bank, account 0123456789';

/** A signed-in dashboard page in its own context. */
export async function asOwner(browser: Browser): Promise<{ page: Page; context: BrowserContext }> {
  const context = await browser.newContext({ storageState: OWNER_STATE });
  return { context, page: await context.newPage() };
}

/** Puts one unit of the test product in the bag and opens checkout. */
export async function toCheckout(page: Page): Promise<void> {
  await page.goto(`${SHOP}/`);
  await page.getByRole('link', { name: PRODUCT }).first().click();
  await page.getByRole('button', { name: 'Add to bag' }).click();
  await expect(page.getByRole('link', { name: /bag, 1 item/i })).toBeVisible();
  await page.goto(`${SHOP}/checkout`);
  await expect(page.getByRole('heading', { name: 'Checkout' })).toBeVisible();
}

export async function fillAddress(page: Page, email: string, phone: string): Promise<void> {
  await page.getByLabel('Full name').fill('Sita Sharma');
  await page.getByLabel('Phone').fill(phone);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Province').selectOption('Bagmati');
  await page.getByLabel('District').fill('Kathmandu');
  await page.getByLabel('Municipality').fill('Kathmandu');
  await page.getByLabel('Street, ward or area').fill('Ward 4, Baluwatar');
  await page.getByLabel('District').blur();
  // The delivery options come from the server once the district is known.
  await expect(page.getByRole('radio', { name: /Standard/ })).toBeChecked();
}

/** Returns the order number shown on the confirmation page. */
export async function placeOrder(page: Page): Promise<number> {
  await page.getByRole('button', { name: 'Place order' }).click();
  const heading = page.getByRole('heading', { name: /Order #\d+ placed/ });
  await expect(heading).toBeVisible();
  return Number(/#(\d+)/.exec((await heading.textContent()) ?? '')![1]);
}

export async function openOrder(page: Page, number: number): Promise<void> {
  await page.goto(`${ADMIN}/admin/orders`);
  await page.getByRole('link', { name: new RegExp(`#${number}\\b`) }).click();
  await expect(page.getByRole('heading', { name: `Order #${number}` })).toBeVisible();
}

/** Subjects of the mail the stack's mail catcher holds for one address. */
export async function mailTo(address: string): Promise<string[]> {
  const query = encodeURIComponent(`to:${address}`);
  const res = await fetch(`http://127.0.0.1:${MAIL_PORT}/api/v1/search?query=${query}`);
  const body = (await res.json()) as { messages: { Subject: string }[] };
  return body.messages.map((m) => m.Subject);
}
