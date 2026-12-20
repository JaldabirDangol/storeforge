import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { OWNER_EMAIL, STACK_DIR } from '../env.mjs';
import { OWNER_STATE, PASSWORD } from '../support.js';

// Journey 1 on a self-hosted install: the first owner sets a password, then signs in.
test('the first owner sets a password and signs in', async ({ page }) => {
  await page.goto(readFileSync(`${STACK_DIR}/owner-link`, 'utf8'));
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Repeat new password').fill(PASSWORD);
  await page
    .getByRole('button')
    .filter({ hasText: /password/i })
    .click();
  await expect(page.getByText('Password changed')).toBeVisible();

  await page.goto('/admin/sign-in');
  await page.getByLabel('Email').fill(OWNER_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill('not the password 1');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/sign-in/);
  await page.context().storageState({ path: OWNER_STATE });
});
