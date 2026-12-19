import { expect, test } from '@playwright/test';
import { MAIL_PORT } from '../env.mjs';
import { ADMIN, asOwner, PASSWORD } from '../support.js';

/** The first link matching `pattern` in the mail sent to an address, once it has arrived. */
async function mailLink(address: string, pattern: RegExp): Promise<string> {
  const api = `http://127.0.0.1:${MAIL_PORT}/api/v1`;
  let link: string | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:${address}`);
        const found = await (await fetch(`${api}/search?query=${query}`)).json();
        for (const { ID } of found.messages as { ID: string }[]) {
          const { Text } = (await (await fetch(`${api}/message/${ID}`)).json()) as { Text: string };
          link ??= Text.match(/https:\/\/\S+/g)?.find((url) => pattern.test(url));
        }
        return link;
      },
      { timeout: 30_000 },
    )
    .toBeDefined();
  return link!;
}

// Journeys 12 and 13: the owner invites a manager, who joins and finds Team closed to them.
test('an invited manager joins, is limited by their role and is removed', async ({ browser }) => {
  const email = 'manager@team.test';
  const owner = await asOwner(browser);
  await owner.page.goto(`${ADMIN}/admin/team`);
  await owner.page.getByRole('button', { name: 'Invite' }).click();
  await owner.page.getByLabel('Email').fill(email);
  await owner.page.getByLabel('Role').selectOption('manager');
  await owner.page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(owner.page.getByRole('cell', { name: email, exact: true })).toBeVisible();

  const context = await browser.newContext();
  const page = await context.newPage();
  const invitation = await mailLink(email, /\/admin\/accept-invitation\//);
  await page.goto(invitation);
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Your name').fill('Maya Manager');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();

  // Verifying the address leads back to the invitation, after signing in.
  await page.goto(await mailLink(email, /verify-email/));
  await page.goto(invitation);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(page).toHaveURL(`${ADMIN}/admin`);

  await page.goto(`${ADMIN}/admin/team`);
  await expect(page.getByText('Team is not available to your role')).toBeVisible();
  // Sent from the page, so the server is asked directly and not only the hidden button.
  const status = (path: string, body?: unknown) =>
    page.evaluate(
      async ([url, data]) =>
        (
          await fetch(url as string, {
            ...(data
              ? { method: 'POST', body: data, headers: { 'content-type': 'application/json' } }
              : {}),
          })
        ).status,
      [path, body === undefined ? null : JSON.stringify(body)],
    );
  expect(
    await status('/api/v1/auth/organization/invite-member', {
      email: 'friend@team.test',
      role: 'admin',
    }),
  ).toBe(403);

  await owner.page.reload();
  await owner.page.getByRole('button', { name: /Remove ?Maya Manager/ }).click();
  await owner.page.getByRole('button', { name: 'Remove member' }).click();
  await expect(owner.page.getByRole('cell', { name: email, exact: true })).toBeHidden();
  expect(await status('/api/v1/admin/products')).toBe(403);

  await context.close();
  await owner.context.close();
});
