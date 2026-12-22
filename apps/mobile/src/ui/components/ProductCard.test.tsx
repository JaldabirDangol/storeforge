import { fireEvent, screen } from '@testing-library/react-native';
import { renderWithProviders } from '../../../test/render';
import { ProductCard, type ProductCardData } from './ProductCard';

const product: ProductCardData = {
  slug: 'blue-kurta',
  title: 'Blue cotton kurta',
  image: {
    alt: 'A blue kurta',
    width: 1600,
    height: 2000,
    files: [{ width: 640, format: 'webp', url: '/api/v1/store/media/k/w640.webp' }],
  },
  priceFrom: { amount: 240_000, currency: 'NPR' },
  priceVaries: false,
  compareAtPrice: null,
  inStock: true,
  rating: null,
  brand: 'Himal',
};

describe('ProductCard', () => {
  it('shows the title and the price as the API sent it', async () => {
    const onPress = jest.fn();
    await renderWithProviders(<ProductCard product={product} onPress={onPress} />);
    expect(screen.getByText('Blue cotton kurta')).toBeOnTheScreen();
    expect(screen.getByText('Rs 2,400')).toBeOnTheScreen();
    expect(screen.queryByText('Sale')).toBeNull();
    expect(screen.queryByText(/left/)).toBeNull();
    expect(screen.queryByText('★', { exact: false })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /Blue cotton kurta, Rs 2,400/ }));
    expect(onPress).toHaveBeenCalled();
  });

  it('shows the compare-at price, stock and rating only when the API gives them', async () => {
    await renderWithProviders(
      <ProductCard
        product={{
          ...product,
          compareAtPrice: { amount: 300_000, currency: 'NPR' },
          priceVaries: true,
          rating: { average: 4.6, count: 12 },
        }}
        left={2}
        onPress={() => undefined}
      />,
    );
    expect(screen.getByText('Rs 3,000')).toBeOnTheScreen();
    expect(screen.getByText('Sale')).toBeOnTheScreen();
    expect(screen.getByText('Only 2 left')).toBeOnTheScreen();
    expect(screen.getByText('4.6 (12)', { exact: false })).toBeOnTheScreen();
    expect(
      screen.getByRole('button', {
        name: 'Blue cotton kurta, from Rs 2,400, was Rs 3,000, only 2 left, rated 4.6 from 12 reviews',
      }),
    ).toBeOnTheScreen();
  });

  it('says out of stock', async () => {
    await renderWithProviders(
      <ProductCard product={{ ...product, inStock: false }} left={2} onPress={() => undefined} />,
    );
    expect(screen.getByText('Out of stock')).toBeOnTheScreen();
    expect(screen.queryByText('Only 2 left')).toBeNull();
  });

  it('has a separate, labelled wishlist toggle', async () => {
    const onToggle = jest.fn();
    await renderWithProviders(
      <ProductCard
        product={product}
        onPress={() => undefined}
        wishlist={{ saved: false, onToggle }}
      />,
    );
    const heart = screen.getByRole('button', { name: 'Save Blue cotton kurta to wishlist' });
    expect(heart).not.toBeSelected();
    await fireEvent.press(heart);
    expect(onToggle).toHaveBeenCalled();
  });

  it('renders the compact variant for carousels', async () => {
    await renderWithProviders(
      <ProductCard product={product} variant="compact" width={160} onPress={() => undefined} />,
    );
    expect(screen.getByText('Blue cotton kurta')).toBeOnTheScreen();
    expect(screen.queryByText('Himal')).toBeNull();
  });
});
