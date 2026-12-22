import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import HomeScreen from '../../../app/(tabs)/index';
import {
  card,
  cleanupScreen,
  json,
  mockApi,
  problem,
  renderScreen,
  resetDeviceState,
  storefront,
} from './test-helpers';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), navigate: jest.fn(), back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({})),
}));
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn(async () => undefined) }));

const home = {
  categories: [
    { slug: 'shawls', name: 'Shawls', image: null },
    { slug: 'bags', name: 'Bags', image: null },
  ],
  latest: [card('wool-shawl'), card('silk-scarf')],
  sections: [
    { id: 's1', type: 'hero', title: 'Made in the hills', text: 'Wool and silk from Nepal.' },
    { id: 's2', type: 'latest', title: null },
    {
      id: 's3',
      type: 'products',
      title: null,
      category: { slug: 'bags', name: 'Bags' },
      products: [card('felt-bag'), card('hemp-tote')],
    },
    {
      id: 's4',
      type: 'collection',
      title: 'Winter edit',
      collection: { slug: 'winter', name: 'Winter' },
      products: [card('yak-blanket')],
    },
    {
      id: 's5',
      type: 'banner',
      title: 'Free delivery in the valley',
      text: null,
      linkLabel: 'See delivery',
      href: '/c/shawls',
    },
  ],
};

beforeEach(resetDeviceState);
afterEach(cleanupScreen);

describe('Home', () => {
  it('renders the store and the sections the API sent, in order, and the recommendations', async () => {
    const calls = mockApi(({ path }) => {
      if (path === '/api/v1/store/storefront') {
        return json({ ...storefront, promo: 'Free delivery over Rs 5,000' });
      }
      if (path === '/api/v1/store/home') return json(home);
      if (path === '/api/v1/store/recommendations') {
        return json({
          personalised: false,
          sections: [
            {
              strategy: 'trending',
              title: 'Trending now',
              products: [card('prayer-flags'), card('singing-bowl')],
            },
          ],
        });
      }
      return undefined;
    });
    await renderScreen(<HomeScreen />);

    expect(await screen.findByText('Made in the hills')).toBeOnTheScreen();
    expect(screen.getByText('Himal Store')).toBeOnTheScreen();
    expect(screen.getByText('Free delivery over Rs 5,000')).toBeOnTheScreen();
    expect(screen.getByText('Wool and silk from Nepal.')).toBeOnTheScreen();
    // Category shortcuts under the hero.
    expect(screen.getByRole('button', { name: 'Shawls' })).toBeOnTheScreen();
    // Latest, the category spotlight, the collection and the banner.
    expect(screen.getByText('New arrivals')).toBeOnTheScreen();
    expect(screen.getByText('Wool Shawl')).toBeOnTheScreen();
    expect(screen.getByText('Felt Bag')).toBeOnTheScreen();
    expect(screen.getByText('Winter edit')).toBeOnTheScreen();
    expect(screen.getByText('Yak Blanket')).toBeOnTheScreen();
    expect(screen.getByText('Free delivery in the valley')).toBeOnTheScreen();
    expect(await screen.findByText('Trending now')).toBeOnTheScreen();
    expect(screen.getByText('Prayer Flags')).toBeOnTheScreen();

    const recs = calls.find((c) => c.path === '/api/v1/store/recommendations')!;
    expect(recs.url.searchParams.get('placement')).toBe('home');

    await fireEvent.press(screen.getByRole('button', { name: 'Shop Shawls' }));
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/category/[slug]',
      params: { slug: 'shawls' },
    });
    await fireEvent.press(screen.getByRole('link', { name: 'See delivery' }));
    expect(router.push).toHaveBeenCalledWith('/category/shawls');
    await fireEvent.press(screen.getByRole('search', { name: 'Search products' }));
    expect(router.push).toHaveBeenCalledWith('/search');
  });

  it('shows an error with a retry, then the page', async () => {
    let fail = true;
    mockApi(({ path }) => {
      if (path !== '/api/v1/store/home') return undefined;
      return fail ? problem(503, 'UNAVAILABLE', 'Service Unavailable') : json(home);
    });
    await renderScreen(<HomeScreen />);
    expect(await screen.findByText('Something went wrong on our side')).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Made in the hills')).toBeOnTheScreen();
  });

  it('says so when the shop has no products yet, and asks for no recommendations', async () => {
    const calls = mockApi(({ path }) =>
      path === '/api/v1/store/home'
        ? json({
            categories: [],
            latest: [],
            sections: [{ id: 'h', type: 'hero', title: null, text: null }],
          })
        : undefined,
    );
    await renderScreen(<HomeScreen />);
    expect(await screen.findByText('No products yet')).toBeOnTheScreen();
    await waitFor(() => expect(screen.getAllByText('Himal Store').length).toBeGreaterThan(0));
    expect(calls.some((c) => c.path === '/api/v1/store/recommendations')).toBe(false);
  });
});
