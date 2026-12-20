import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, ok, renderScreen } from '../catalog/test-utils';
import { SettingsApiProvider, type Homepage, type SettingsApi } from './api';
import { HomepagePage } from './homepage-page';

afterEach(cleanup);

const page: Homepage = {
  custom: false,
  sections: [
    { id: 'hero', hidden: false, type: 'hero', title: null, text: null },
    { id: 'latest', hidden: false, type: 'latest', title: null },
  ],
};

describe('home page editor', () => {
  it('reorders, adds a banner that needs a heading, and saves with the version', async () => {
    const api = {
      me: vi.fn(async () =>
        ok({ role: 'owner', permissions: ['settings:manage'], business: null } as const),
      ),
      getHomepage: vi.fn(async () => ok(page, '"3"')),
      saveHomepage: vi.fn(async () => ok({ ...page, custom: true }, '"4"')),
    };
    renderScreen(
      <SettingsApiProvider api={api as unknown as SettingsApi}>
        <HomepagePage />
      </SettingsApiProvider>,
      fakeApi(),
    );
    const user = userEvent.setup();
    const latest = await screen.findByRole('listitem', { name: 'New arrivals, position 2' });
    await user.click(within(latest).getByRole('button', { name: 'Move up' }));
    await user.click(screen.getByRole('button', { name: 'Add section' }));

    await user.click(screen.getByRole('button', { name: 'Save home page' }));
    expect(api.saveHomepage).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a heading.')).toBeTruthy();

    const banner = screen.getByRole('listitem', { name: 'Banner, position 3' });
    await user.type(within(banner).getByRole('textbox', { name: /Heading/ }), 'Dashain sale');
    await user.click(screen.getByRole('button', { name: 'Save home page' }));
    await waitFor(() => expect(api.saveHomepage).toHaveBeenCalledOnce());
    const [body, etag] = api.saveHomepage.mock.calls[0] as unknown as [
      { sections: Homepage['sections'] },
      string,
    ];
    expect(etag).toBe('"3"');
    expect(body.sections.map((s) => s.type)).toEqual(['latest', 'hero', 'banner']);
  });
});
