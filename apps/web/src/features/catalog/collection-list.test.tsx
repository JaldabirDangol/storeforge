import { cleanup, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollectionList } from './collection-list';
import { fakeApi, ok, renderScreen } from './test-utils';

afterEach(cleanup);

describe('collections', () => {
  it('creates one with the products picked from a search', async () => {
    const createCollection = vi.fn(async () => ok({} as never));
    const listProducts = vi.fn(async () =>
      ok({
        data: [
          { id: 'p1', title: 'Wool Shawl' },
          { id: 'p2', title: 'Felt Boots' },
        ],
        page: { nextCursor: null, hasMore: false },
      } as never),
    );
    renderScreen(<CollectionList />, fakeApi({ createCollection, listProducts }));
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole('button', { name: 'Add collection' }))[0]!);
    await user.type(screen.getByRole('textbox', { name: /Name/ }), 'Winter picks');
    await user.type(screen.getByRole('searchbox', { name: 'Find products' }), 'w{Enter}');
    const results = await screen.findByRole('list', { name: 'Search results' });
    for (const title of ['Felt Boots', 'Wool Shawl']) {
      const row = within(results).getByRole('listitem', { name: title });
      await user.click(within(row).getByRole('button', { name: 'Add' }));
    }
    await user.click(screen.getByRole('button', { name: 'Save collection' }));
    await waitFor(() =>
      expect(createCollection).toHaveBeenCalledWith({
        name: 'Winter picks',
        description: null,
        published: true,
        productIds: ['p2', 'p1'],
      }),
    );
  });
});
