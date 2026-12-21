import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { SearchBar } from './search-bar';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('search suggestions', () => {
  it('lists them, moves with the arrows, opens the chosen one and closes on Escape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          queries: ['wool shawl'],
          categories: [{ slug: 'shawls', name: 'Shawls' }],
          products: [
            {
              slug: 'silk-shawl',
              title: 'Silk Shawl',
              priceFrom: { amount: 100, currency: 'NPR' },
            },
          ],
        }),
      ),
    );
    const onClose = vi.fn();
    render(<TestRouter ui={<SearchBar open onClose={onClose} />} />);
    const field = await screen.findByRole('combobox');
    expect(field.getAttribute('aria-expanded')).toBe('false');

    fireEvent.input(field, { target: { value: 'sha' } });
    expect(await screen.findAllByRole('option')).toHaveLength(3);
    expect(field.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('3 suggestions')).toBeTruthy();

    fireEvent.keyDown(field, { key: 'ArrowUp' });
    const last = screen.getAllByRole('option')[2]!;
    expect(last.getAttribute('aria-selected')).toBe('true');
    expect(field.getAttribute('aria-activedescendant')).toBe(last.id);

    fireEvent.keyDown(field, { key: 'Enter' });
    expect(navigate).toHaveBeenCalledWith({ to: '/p/$slug', params: { slug: 'silk-shawl' } });
    expect(field.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(field);
    await screen.findAllByRole('option');
    onClose.mockClear();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
