import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import SearchScreen from '../../../app/search';
import { recentSearches } from './recent-searches';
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

const facets = { categories: [], onSale: false, brands: [], options: [], price: null };

function results(q: string, closeMatches = false, products = [card('wool-shawl')]) {
  return {
    q,
    closeMatches,
    total: products.length,
    facets,
    data: products,
    page: { hasMore: false, nextCursor: null },
  };
}

function api(extra?: (call: Call) => Response | undefined) {
  return mockApi(
    (call) => extra?.(call),
    ({ path, url }) => {
      const q = url.searchParams.get('q') ?? '';
      if (path === '/api/v1/store/search/suggest') {
        if (!q)
          return json({ queries: ['pashmina', 'singing bowl'], categories: [], products: [] });
        return json({
          queries: [`${q} shawl`],
          categories: [{ slug: 'shawls', name: 'Shawls' }],
          products: [
            {
              slug: 'wool-shawl',
              title: 'Wool shawl',
              priceFrom: { amount: 250_000, currency: 'NPR' },
            },
          ],
        });
      }
      if (path === '/api/v1/store/search') return json(results(q));
      return undefined;
    },
  );
}

const suggestCalls = (calls: Call[]) =>
  calls
    .filter((c) => c.path === '/api/v1/store/search/suggest')
    .map((c) => c.url.searchParams.get('q'));

beforeEach(async () => {
  resetDeviceState();
  recentSearches.resetForTests();
  await AsyncStorage.clear();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
});
afterEach(cleanupScreen);

describe('Search', () => {
  it('shows popular searches, then debounced suggestions as the shopper types', async () => {
    const calls = api();
    await renderScreen(<SearchScreen />);
    expect(await screen.findByRole('button', { name: 'pashmina' })).toBeOnTheScreen();

    const input = screen.getByTestId('search-input');
    await fireEvent.changeText(input, 'w');
    await fireEvent.changeText(input, 'wo');
    await fireEvent.changeText(input, 'wool');
    expect(await screen.findByRole('button', { name: 'Wool shawl, Rs 2,500' })).toBeOnTheScreen();
    // Only the empty field (popular) and the settled words were asked for.
    expect(suggestCalls(calls)).toEqual(['', 'wool']);
    expect(screen.getByRole('button', { name: 'Category Shawls' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Wool shawl, Rs 2,500' }));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/product/[slug]',
      params: { slug: 'wool-shawl' },
    });
  });

  it('searches on submit, shows results, and remembers the words on the device', async () => {
    const calls = api();
    await renderScreen(<SearchScreen />);
    const input = screen.getByTestId('search-input');
    await fireEvent.changeText(input, 'wool');
    await fireEvent(input, 'submitEditing');

    expect(await screen.findByText('Wool Shawl')).toBeOnTheScreen();
    expect(screen.getByText('1 result')).toBeOnTheScreen();
    const search = calls.find((c) => c.path === '/api/v1/store/search')!;
    expect(search.url.searchParams.get('q')).toBe('wool');
    expect(recentSearches.get()).toEqual(['wool']);

    // Editing again shows the recent searches.
    await fireEvent.changeText(input, '');
    expect(await screen.findByText('Recent searches')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'wool' })).toBeOnTheScreen();
  });

  it('says when the API answered with close matches, and when nothing matched', async () => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ q: 'wol' });
    api(({ path, url }) => {
      if (path !== '/api/v1/store/search') return undefined;
      return url.searchParams.get('q') === 'wol'
        ? json(results('wol', true))
        : json(results('zzz', false, []));
    });
    await renderScreen(<SearchScreen />);
    expect(await screen.findByTestId('close-matches')).toBeOnTheScreen();
    expect(screen.getByText('1 similar result')).toBeOnTheScreen();

    const input = screen.getByTestId('search-input');
    await fireEvent.changeText(input, 'zzz');
    await fireEvent(input, 'submitEditing');
    expect(await screen.findByText('No results for “zzz”')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByTestId('close-matches')).toBeNull());
  });
});
