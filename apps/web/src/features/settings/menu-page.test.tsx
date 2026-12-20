import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { category, fail, fakeApi, ok, renderScreen } from '../catalog/test-utils';
import { SettingsApiProvider, type Menu, type SettingsApi } from './api';
import { MenuPage } from './menu-page';

afterEach(cleanup);

const owner = () =>
  vi.fn(async () =>
    ok({ role: 'owner', permissions: ['settings:manage'], business: null } as const),
  );

function show(api: object) {
  renderScreen(
    <SettingsApiProvider api={api as SettingsApi}>
      <MenuPage />
    </SettingsApiProvider>,
    fakeApi({
      listCategories: vi.fn(async () =>
        ok({
          data: [
            category({ name: 'Shawls', slug: 'shawls' }),
            category({ id: 'x', name: 'Secret', slug: 'secret', published: false }),
          ],
          page: { nextCursor: null, hasMore: false },
        }),
      ),
    }),
  );
}

describe('menu editor', () => {
  it('builds own header links, checks them, and saves with the version', async () => {
    const api = {
      me: owner(),
      getMenu: vi.fn(async () => ok<Menu>({ header: null, footer: [] }, '"3"')),
      saveMenu: vi.fn(async () => ok<Menu>({ header: null, footer: [] }, '"4"')),
    };
    show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Use my own links' }));
    const save = screen.getByRole('button', { name: 'Save menu' });
    await user.click(save);
    expect(screen.getByText(/Add at least one header link/)).toBeTruthy();

    const add = screen.getByRole('button', { name: 'Add header link' });
    await user.click(add);
    const first = screen.getByRole('listitem', { name: 'Header link 1' });
    await user.type(within(first).getByRole('textbox', { name: /Label/ }), 'About');
    await user.type(within(first).getByRole('textbox', { name: /Address/ }), '//evil.test');
    await user.click(save);
    expect(api.saveMenu).not.toHaveBeenCalled();
    expect(within(first).getByText(/Use a path of your shop/)).toBeTruthy();

    const address = within(first).getByRole('textbox', { name: /Address/ });
    await user.clear(address);
    await user.type(address, 'https://example.com/about');
    expect(screen.queryByRole('option', { name: 'Secret' })).toBeNull();
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'New header link' }),
      '/c/shawls',
    );
    await user.click(add);
    const second = screen.getByRole('listitem', { name: 'Header link 2' });
    await user.click(within(second).getByRole('button', { name: 'Move up' }));
    await user.click(save);

    await waitFor(() => expect(api.saveMenu).toHaveBeenCalledOnce());
    expect(api.saveMenu.mock.calls[0]).toEqual([
      {
        header: [
          { label: 'Shawls', href: '/c/shawls' },
          { label: 'About', href: 'https://example.com/about' },
        ],
        footer: [],
      },
      '"3"',
    ]);
  });

  it('goes back to top categories and offers to reload after someone else saved', async () => {
    const stored: Menu = {
      header: [{ label: 'Old', href: '/c/old' }],
      footer: [{ label: 'Story', href: '/story' }],
    };
    const api = {
      me: owner(),
      getMenu: vi.fn(async () => ok(stored, '"1"')),
      saveMenu: vi.fn(async () => fail(412, 'PRECONDITION_FAILED')),
    };
    show(api);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: 'Show my top categories' }));
    await user.click(screen.getByRole('button', { name: 'Save menu' }));
    expect(await screen.findByRole('button', { name: 'Load the latest' })).toBeTruthy();
    expect(api.saveMenu).toHaveBeenCalledWith({ header: null, footer: stored.footer }, '"1"');
  });
});
