import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Button } from './button.js';
import { ConfirmDialog } from './confirm-dialog.js';
import { Dialog } from './dialog.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuTrigger,
} from './dropdown-menu.js';

afterEach(cleanup);

function DialogHarness({ dismissible = true }: { dismissible?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Edit name</Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Edit store name"
        description="Shown in the header of your storefront."
        dismissible={dismissible}
        footer={<Button onClick={() => setOpen(false)}>Done</Button>}
      >
        <input aria-label="Name" />
      </Dialog>
    </>
  );
}

const cancel = (el: Element) => fireEvent(el, new Event('cancel', { cancelable: true }));

describe('Dialog', () => {
  it('is named by its title, described by its text, and returns focus on close', async () => {
    render(<DialogHarness />);
    const trigger = screen.getByRole('button', { name: 'Edit name' });
    await userEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Edit store name' });
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(dialog.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('Shown in the header of your storefront.');
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Escape and with the close button', async () => {
    render(<DialogHarness />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    const dialog = screen.getByRole('dialog');
    cancel(dialog);
    expect(dialog.hasAttribute('open')).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('stays open on Escape when not dismissible', async () => {
    render(<DialogHarness dismissible={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit name' }));
    const dialog = screen.getByRole('dialog');
    cancel(dialog);
    expect(dialog.hasAttribute('open')).toBe(true);
  });
});

describe('Dialog leaving', () => {
  it('is closed at once but keeps its content until the exit animation ends', async () => {
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => (finish = resolve));
    const proto = HTMLElement.prototype as unknown as { getAnimations?: () => unknown[] };
    proto.getAnimations = () => [{ finished }];
    try {
      render(<DialogHarness />);
      const trigger = screen.getByRole('button', { name: 'Edit name' });
      await userEvent.click(trigger);
      const dialog = screen.getByRole('dialog');
      cancel(dialog);
      expect(dialog.hasAttribute('open')).toBe(false);
      expect(document.activeElement).toBe(trigger);
      expect(dialog.textContent).toContain('Edit store name');
      await act(async () => finish());
      expect(dialog.textContent).toBe('');
    } finally {
      delete proto.getAnimations;
    }
  });
});

function ConfirmHarness({ onConfirm }: { onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(true);
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Cancel order #1042?"
      description="Stock will be returned. The customer gets an email."
      confirmLabel="Cancel order"
      cancelLabel="Keep order"
      onConfirm={onConfirm}
    />
  );
}

describe('ConfirmDialog', () => {
  it('is an alertdialog with focus on the safe button', () => {
    render(<ConfirmHarness onConfirm={async () => undefined} />);
    const dialog = screen.getByRole('alertdialog', { name: 'Cancel order #1042?' });
    expect(dialog).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Keep order' }));
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('cannot be dismissed while the action runs, then closes on success', async () => {
    let finish: () => void = () => undefined;
    const onConfirm = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<ConfirmHarness onConfirm={onConfirm} />);
    const dialog = screen.getByRole('alertdialog');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(screen.getByRole('button', { name: 'Cancel order' }).getAttribute('aria-busy')).toBe(
      'true',
    );
    cancel(dialog);
    expect(dialog.hasAttribute('open')).toBe(true);
    await act(async () => finish());
    expect(dialog.hasAttribute('open')).toBe(false);
  });

  it('stays open and says so when the action fails', async () => {
    render(<ConfirmHarness onConfirm={() => Promise.reject(new Error('409'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel order' }));
    expect(screen.getByRole('alert').textContent).toMatch(/did not work/);
    expect(screen.getByRole('alertdialog').hasAttribute('open')).toBe(true);
  });
});

describe('DropdownMenu', () => {
  it('opens from its trigger and states the current radio choice', async () => {
    const onValueChange = vi.fn();
    const onSelect = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button>Account</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup
            label="Theme"
            value="system"
            onValueChange={onValueChange}
            options={[
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
              { value: 'system', label: 'System' },
            ]}
          />
          <DropdownMenuItem onSelect={onSelect}>Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Account' }));
    const system = await screen.findByRole('menuitemradio', { name: 'System' });
    expect(system.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('menuitemradio', { name: 'Dark' }));
    expect(onValueChange).toHaveBeenCalledWith('dark');
  });
});
