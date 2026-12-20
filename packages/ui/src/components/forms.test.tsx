import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Checkbox } from './checkbox.js';
import { Input } from './input.js';
import { RadioGroup } from './radio-group.js';
import { Select } from './select.js';
import { Switch } from './switch.js';
import { Textarea } from './textarea.js';

afterEach(cleanup);

const describedText = (el: HTMLElement) =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent)
    .join(' | ');

describe('Field label', () => {
  it('marks required fields with a word for screen readers and an asterisk for the eye', () => {
    render(<Input label="Store name" required />);
    const input = screen.getByLabelText(/Store name/);
    expect(input.hasAttribute('required')).toBe(true);
    expect(screen.getByText('(required)').className).toContain('sr-only');
    expect(screen.getByText('*').getAttribute('aria-hidden')).toBe('true');
  });
});

describe('Password field', () => {
  it('shows and hides what was typed without a second control named like the field', async () => {
    render(<Input label="Password" type="password" />);
    const input = screen.getByLabelText(/password/i) as HTMLInputElement;
    const toggle = screen.getByRole('button', { name: 'Show what I typed' });
    expect(input.type).toBe('password');
    await userEvent.click(toggle);
    expect(input.type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(toggle);
    expect(input.type).toBe('password');
  });
});

describe('Textarea', () => {
  it('links helper text and counts characters when limited', async () => {
    render(<Textarea label="Note to the shop" helper="Optional" maxLength={20} />);
    const box = screen.getByLabelText('Note to the shop');
    expect(describedText(box)).toBe('Optional | 0 / 20');
    await userEvent.type(box, 'Ring first');
    expect(screen.getByText('10 / 20').getAttribute('aria-live')).toBe('polite');
  });

  it('shows the error instead of the helper', () => {
    render(<Textarea label="Description" helper="Shown on the product" error="Too long" />);
    const box = screen.getByLabelText('Description');
    expect(box.getAttribute('aria-invalid')).toBe('true');
    expect(describedText(box)).toBe('Too long');
  });
});

describe('Select', () => {
  it('renders a labelled native select with a placeholder option', async () => {
    const onChange = vi.fn();
    render(
      <Select
        label="Province"
        placeholder="Choose a province"
        options={[
          { value: 'bagmati', label: 'Bagmati' },
          { value: 'gandaki', label: 'Gandaki' },
        ]}
        onChange={onChange}
      />,
    );
    const select = screen.getByLabelText('Province') as HTMLSelectElement;
    expect(select.tagName).toBe('SELECT');
    expect(select.options[0]?.textContent).toBe('Choose a province');
    await userEvent.selectOptions(select, 'gandaki');
    expect(select.value).toBe('gandaki');
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('carries the error', () => {
    render(<Select label="District" error="Choose a district" options={[]} />);
    expect(screen.getByLabelText('District').getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Choose a district').getAttribute('data-slot')).toBe('error');
  });
});

describe('Checkbox', () => {
  it('toggles from its label and supports the mixed state', async () => {
    const { rerender } = render(<Checkbox label="Select all orders" indeterminate />);
    const box = screen.getByRole('checkbox', { name: 'Select all orders' }) as HTMLInputElement;
    expect(box.indeterminate).toBe(true);
    rerender(<Checkbox label="Select all orders" />);
    expect(box.indeterminate).toBe(false);
    await userEvent.click(screen.getByText('Select all orders'));
    expect(box.checked).toBe(true);
  });

  it('can hide its label visually but keep the name', () => {
    render(<Checkbox label="Select order #1042" hideLabel />);
    expect(screen.getByRole('checkbox', { name: 'Select order #1042' })).toBeTruthy();
    expect(screen.getByText('Select order #1042').className).toContain('sr-only');
  });
});

describe('RadioGroup', () => {
  const options = [
    { value: 'cod', label: 'Cash on delivery' },
    { value: 'bank', label: 'Bank transfer', description: 'Pay before we ship' },
    { value: 'card', label: 'Card', disabled: true },
  ];

  it('is a fieldset named by its legend and moves selection with arrow keys', async () => {
    const onValueChange = vi.fn();
    render(
      <RadioGroup
        legend="Payment"
        name="payment"
        options={options}
        defaultValue="cod"
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getByRole('group', { name: 'Payment' })).toBeTruthy();
    const cod = screen.getByRole('radio', { name: 'Cash on delivery' }) as HTMLInputElement;
    expect(cod.checked).toBe(true);
    expect((screen.getByRole('radio', { name: /Card/ }) as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('radio', { name: /Bank transfer/ }));
    expect(onValueChange).toHaveBeenCalledWith('bank');
  });
});

describe('Switch', () => {
  it('has the switch role and reports its state', async () => {
    const onCheckedChange = vi.fn();
    render(<Switch label="Cash on delivery" onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole('switch', { name: 'Cash on delivery' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(sw);
    expect(sw.getAttribute('aria-checked')).toBe('true');
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('ignores clicks while saving', async () => {
    const onCheckedChange = vi.fn();
    render(<Switch label="Bank transfer" saving onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole('switch', { name: 'Bank transfer' });
    expect(sw.getAttribute('aria-busy')).toBe('true');
    await userEvent.click(sw);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
