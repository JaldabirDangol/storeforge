import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { TestRouter } from '../../test/test-router';
import { CommandMenu } from './command-menu';

afterEach(cleanup);

function Harness() {
  const [open, setOpen] = useState(true);
  return <CommandMenu open={open} onOpenChange={setOpen} />;
}

describe('CommandMenu', () => {
  it('filters pages and moves the active option with the arrow keys', async () => {
    render(<TestRouter path="/admin" ui={<Harness />} />);
    const input = await screen.findByRole('combobox', { name: 'Search pages' });
    expect(document.activeElement).toBe(input);
    const options = screen.getAllByRole('option');
    expect(options[0]?.getAttribute('aria-selected')).toBe('true');
    await userEvent.keyboard('{ArrowDown}');
    expect(input.getAttribute('aria-activedescendant')).toBe(options[1]?.id);
    await userEvent.type(input, 'cust');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Customers']);
    await userEvent.clear(input);
    await userEvent.type(input, 'xyz');
    expect(screen.getByText('No results for "xyz"')).toBeTruthy();
  });

  it('closes after choosing a page', async () => {
    render(<TestRouter path="/admin" ui={<Harness />} />);
    const input = await screen.findByRole('combobox', { name: 'Search pages' });
    await userEvent.type(input, 'orders{Enter}');
    expect(screen.getByRole('dialog', { hidden: true }).hasAttribute('open')).toBe(false);
  });
});
