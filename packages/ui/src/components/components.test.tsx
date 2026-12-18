import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Badge } from './badge.js';
import { Button } from './button.js';
import { Input } from './input.js';

afterEach(cleanup);

describe('Button', () => {
  it('renders each variant with its own classes', () => {
    render(
      <>
        <Button variant="primary">Save</Button>
        <Button>Cancel</Button>
        <Button variant="quiet">More</Button>
        <Button variant="destructive">Delete</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain('bg-accent');
    expect(screen.getByRole('button', { name: 'Cancel' }).className).toContain(
      'border-border-strong',
    );
    expect(screen.getByRole('button', { name: 'More' }).className).toContain('bg-transparent');
    expect(screen.getByRole('button', { name: 'Delete' }).className).toContain('bg-danger');
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('type')).toBe('button');
  });

  it('keeps the label while loading, shows a spinner and blocks clicks', async () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" loading onClick={onClick}>
        Place order
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Place order' });
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.querySelector('[data-slot="spinner"]')).not.toBeNull();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('calls onClick when not loading and lets className override', async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} className="h-12">
        Go
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Go' });
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(button.className).toContain('h-12');
    expect(button.className).not.toMatch(/(^|\s)h-8(\s|$)/);
  });
});

describe('Badge', () => {
  it('always shows the status word next to the colored dot', () => {
    render(<Badge tone="success">Paid</Badge>);
    const badge = screen.getByText('Paid');
    expect(badge.className).toContain('text-success');
    expect(badge.getAttribute('data-tone')).toBe('success');
    expect(badge.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('refuses to render without a word', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Badge tone="danger">{''}</Badge>)).toThrow(/status word/);
    vi.restoreAllMocks();
  });
});

describe('Input', () => {
  it('links the label and helper text to the field', () => {
    render(<Input label="Phone number" helper="Riders call this number" inputMode="tel" />);
    const input = screen.getByLabelText('Phone number');
    expect(input.getAttribute('inputmode')).toBe('tel');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    const hint = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Riders call this number');
  });

  it('marks the field invalid and shows the error instead of the helper', () => {
    render(
      <Input label="Email" helper="We send the receipt here" error="Enter an email address" />,
    );
    const input = screen.getByLabelText('Email');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const hint = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Enter an email address');
    expect(hint?.getAttribute('data-slot')).toBe('error');
    expect(screen.queryByText('We send the receipt here')).toBeNull();
  });

  it('accepts typing', async () => {
    render(<Input label="Store name" />);
    const input = screen.getByLabelText('Store name') as HTMLInputElement;
    await userEvent.type(input, 'Himal Thread Co.');
    expect(input.value).toBe('Himal Thread Co.');
  });
});
