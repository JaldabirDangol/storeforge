import { act, cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Avatar, initials } from './avatar.js';
import { Banner } from './banner.js';
import { Breadcrumbs } from './breadcrumbs.js';
import { EmptyState } from './empty-state.js';
import { IconButton } from './icon-button.js';
import { Money } from './money.js';
import { PageHeader } from './page-header.js';
import { Skeleton } from './skeleton.js';
import { SkipLink } from './skip-link.js';
import {
  TOAST_ACTION_DURATION_MS,
  TOAST_DURATION_MS,
  ToastProvider,
  useToast,
  type ToastOptions,
} from './toast.js';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function ToastButton({ options }: { options: ToastOptions }) {
  const toast = useToast();
  return <button onClick={() => toast.show(options)}>Notify</button>;
}

describe('Toast', () => {
  it('announces success politely and leaves after the toast duration', async () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <ToastButton options={{ title: 'Order marked as shipped' }} />
      </ToastProvider>,
    );
    act(() => screen.getByRole('button', { name: 'Notify' }).click());
    expect(screen.getByRole('status').textContent).toContain('Order marked as shipped');
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS + 10));
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('keeps errors until dismissed and uses an alert region', async () => {
    render(
      <ToastProvider>
        <ToastButton options={{ title: 'Could not save', tone: 'error' }} />
      </ToastProvider>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Notify' }));
    expect(screen.getByRole('alert').textContent).toContain('Could not save');
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('runs the Undo action, lives longer, and pauses on hover', async () => {
    vi.useFakeTimers();
    const undo = vi.fn();
    render(
      <ToastProvider>
        <ToastButton
          options={{ title: 'Product archived', action: { label: 'Undo', onClick: undo } }}
        />
      </ToastProvider>,
    );
    act(() => screen.getByRole('button', { name: 'Notify' }).click());
    act(() => vi.advanceTimersByTime(TOAST_DURATION_MS + 10));
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy();
    act(() => vi.advanceTimersByTime(TOAST_ACTION_DURATION_MS));
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();

    act(() => screen.getByRole('button', { name: 'Notify' }).click());
    const region = screen.getByRole('region', { name: 'Notifications' });
    act(() => {
      region.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    act(() => vi.advanceTimersByTime(TOAST_ACTION_DURATION_MS * 2));
    act(() => screen.getByRole('button', { name: 'Undo' }).click());
    expect(undo).toHaveBeenCalledOnce();
  });

  it('shows at most three toasts', async () => {
    render(
      <ToastProvider>
        <ToastButton options={{ title: 'Saved' }} />
      </ToastProvider>,
    );
    for (let i = 0; i < 5; i++)
      await userEvent.click(screen.getByRole('button', { name: 'Notify' }));
    expect(screen.getAllByText('Saved')).toHaveLength(3);
  });

  it('throws a clear error outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<ToastButton options={{ title: 'x' }} />)).toThrow(/ToastProvider/);
    vi.restoreAllMocks();
  });
});

describe('Banner', () => {
  it('is silent on load and an alert after a user action, with the request id', () => {
    const { rerender } = render(<Banner tone="danger" title="Could not load orders" />);
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(
      <Banner tone="danger" title="Could not load orders" live requestId="req_123">
        Check your connection and try again.
      </Banner>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Could not load orders');
    expect(screen.getByText('req_123')).toBeTruthy();
  });
});

describe('Display components', () => {
  it('EmptyState names the section and offers the action', () => {
    render(
      <EmptyState title="No products yet" action={<button>Add product</button>}>
        Add your first product.
      </EmptyState>,
    );
    expect(screen.getByRole('region', { name: 'No products yet' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: 'No products yet' })).toBeTruthy();
  });

  it('Skeleton is hidden from screen readers', () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('SkipLink targets main', () => {
    render(<SkipLink />);
    expect(screen.getByRole('link', { name: 'Skip to main content' }).getAttribute('href')).toBe(
      '#main',
    );
  });

  it('IconButton requires a label', () => {
    render(
      <IconButton label="Open menu">
        <svg aria-hidden="true" />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Open menu' })).toBeTruthy();
  });

  it('Avatar shows initials and is decorative by default', () => {
    expect(initials('Pratima Shrestha')).toBe('PS');
    expect(initials('  sita ')).toBe('S');
    const { container } = render(<Avatar name="Pratima Shrestha" />);
    expect(container.textContent).toBe('PS');
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('Money keeps Rs and the amount together and reads the old price as "Was"', () => {
    const { container } = render(
      <Money
        value={{ amount: 345000, currency: 'NPR' }}
        compareAt={{ amount: 390000, currency: 'NPR' }}
      />,
    );
    expect(container.textContent).toBe('Rs\u00a03,450 Was Rs\u00a03,900');
    expect(container.querySelector('s .sr-only')?.textContent).toBe('Was ');
  });

  it('PageHeader renders one h1 and actions', () => {
    render(<PageHeader title="Orders" actions={<button>Export</button>} />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('Breadcrumbs mark the current page', () => {
    render(
      <Breadcrumbs
        items={[{ label: 'Orders', link: <a href="/o">Orders</a> }, { label: '#1042' }]}
      />,
    );
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav.querySelector('[aria-current="page"]')?.textContent).toBe('#1042');
  });
});
