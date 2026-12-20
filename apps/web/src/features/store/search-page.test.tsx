import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { SearchBar } from './search-bar';

const navigate = vi.fn();
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));

afterEach(cleanup);

describe('search bar', () => {
  it('searches on Enter and not while typing', async () => {
    const onClose = vi.fn();
    render(<TestRouter ui={<SearchBar open onClose={onClose} />} />);
    const field = await screen.findByRole('searchbox');
    expect(document.activeElement).toBe(field);

    fireEvent.change(field, { target: { value: ' wool ' } });
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.submit(field);
    expect(navigate.mock.calls).toEqual([[{ to: '/search', search: { q: 'wool' } }]]);
    expect(onClose).toHaveBeenCalledOnce();

    fireEvent.keyDown(field, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
