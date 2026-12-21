import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import CategoryScreen from '../../../app/category/[slug]';
import {
  card,
  cleanupScreen,
  json,
  mockApi,
  renderScreen,
  resetDeviceState,
  type Call,
} from './test-helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));

const facets = {
  categories: [{ slug: 'pashmina', name: 'Pashmina', count: 3 }],
  onSale: true,
  brands: ['Himal', 'Everest'],
  options: [{ name: 'Size', values: ['L', 'M'] }],
  price: { min: { amount: 50_000, currency: 'NPR' }, max: { amount: 900_000, currency: 'NPR' } },
};

function page(cursor: string | null, products = [card('wool-shawl'), card('silk-scarf')]) {
  return {
    category: {
      slug: 'shawls',
      name: 'Shawls',
      description: null,
      parent: null,
      children: [{ slug: 'pashmina', name: 'Pashmina' }],
    },
    total: 3,
    facets,
    data: products,
    page: { hasMore: cursor !== null, nextCursor: cursor },
  };
}

const listings = (calls: Call[]) =>
  calls.filter((c) => c.path === '/api/v1/store/categories/shawls');
const last = (calls: Call[]) => listings(calls).at(-1)!.url.searchParams;

beforeEach(() => {
  resetDeviceState();
  jest.mocked(useLocalSearchParams).mockReturnValue({ slug: 'shawls' });
});
afterEach(cleanupScreen);

function api() {
  return mockApi(({ path, url }) => {
    if (path !== '/api/v1/store/categories/shawls') return undefined;
    if (url.searchParams.get('cursor') === 'c2') return json(page(null, [card('yak-blanket')]));
    return json(page('c2'));
  });
}

describe('Category listing', () => {
  it('shows the grid, subcategories, and loads the next page by cursor', async () => {
    const calls = api();
    await renderScreen(<CategoryScreen />);
    expect(await screen.findByText('Wool Shawl')).toBeOnTheScreen();
    expect(screen.getByText('3 products')).toBeOnTheScreen();
    expect(last(calls).get('limit')).toBe('24');

    await fireEvent.press(screen.getByRole('button', { name: 'Pashmina' }));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/category/[slug]',
      params: { slug: 'pashmina' },
    });

    await fireEvent(screen.getByTestId('category-grid'), 'onEndReached');
    expect(await screen.findByText('Yak Blanket')).toBeOnTheScreen();
    expect(last(calls).get('cursor')).toBe('c2');
  });

  it('applies filters from the sheet as one query, counts them, and resets them', async () => {
    const calls = api();
    await renderScreen(<CategoryScreen />);
    await screen.findByText('Wool Shawl');

    await fireEvent.press(screen.getByTestId('open-filters'));
    const sheet = within(screen.getByTestId('filter-sheet'));
    await fireEvent.press(sheet.getByRole('button', { name: 'In stock' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Himal' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Size M' }));
    await fireEvent.changeText(sheet.getByTestId('filters-min'), '500');
    // Nothing is asked for until the shopper applies.
    expect(listings(calls)).toHaveLength(1);
    await fireEvent.press(sheet.getByRole('button', { name: 'Show results with 4 filters' }));

    await waitFor(() => expect(listings(calls)).toHaveLength(2));
    const q = last(calls);
    expect(q.get('inStock')).toBe('true');
    expect(q.getAll('brand')).toEqual(['Himal']);
    expect(q.getAll('option')).toEqual(['Size:M']);
    expect(q.get('minPrice')).toBe('50000');
    expect(q.get('maxPrice')).toBeNull();
    expect(q.get('cursor')).toBeNull();
    expect(await screen.findByRole('button', { name: 'Filters, 4 in use' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Remove filter Size: M' })).toBeOnTheScreen();

    // Reopening keeps the choices; Reset clears them.
    await fireEvent.press(screen.getByTestId('open-filters'));
    const again = within(screen.getByTestId('filter-sheet'));
    expect(again.getByRole('button', { name: 'Himal' })).toBeSelected();
    await fireEvent.press(again.getByTestId('filters-reset'));
    await fireEvent.press(again.getByRole('button', { name: 'Show results' }));
    await waitFor(() => expect(listings(calls)).toHaveLength(3));
    const cleared = last(calls);
    expect([...cleared.keys()]).toEqual(['limit']);
    expect(await screen.findByRole('button', { name: 'Filters' })).toBeOnTheScreen();
  });

  it('takes one filter off with its chip, and sorts from the sort sheet', async () => {
    const calls = api();
    await renderScreen(<CategoryScreen />);
    await screen.findByText('Wool Shawl');

    await fireEvent.press(screen.getByTestId('open-sort'));
    await fireEvent.press(
      within(screen.getByTestId('sort-sheet')).getByRole('radio', { name: 'Price: low to high' }),
    );
    await waitFor(() => expect(last(calls).get('sort')).toBe('price'));

    await fireEvent.press(screen.getByTestId('open-filters'));
    const sheet = within(screen.getByTestId('filter-sheet'));
    await fireEvent.press(sheet.getByRole('button', { name: 'On sale' }));
    await fireEvent.press(sheet.getByRole('button', { name: 'Everest' }));
    await fireEvent.press(sheet.getByTestId('filters-apply'));
    await waitFor(() => expect(last(calls).get('onSale')).toBe('true'));

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove filter On sale' }));
    await waitFor(() => expect(last(calls).get('onSale')).toBeNull());
    expect(last(calls).getAll('brand')).toEqual(['Everest']);
    expect(last(calls).get('sort')).toBe('price');
  });

  it('opens a collection with kind=collection', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ slug: 'winter', kind: 'collection' });
    mockApi(({ path }) =>
      path === '/api/v1/store/collections/winter'
        ? json({
            collection: { slug: 'winter', name: 'Winter edit', description: 'Warm things.' },
            data: [card('yak-blanket')],
          })
        : undefined,
    );
    await renderScreen(<CategoryScreen />);
    expect(await screen.findByText('Yak Blanket')).toBeOnTheScreen();
    expect(screen.getByText('Winter edit')).toBeOnTheScreen();
    expect(screen.getByText('Warm things.')).toBeOnTheScreen();
  });
});
