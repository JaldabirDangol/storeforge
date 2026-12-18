import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';

const signIn = vi.fn();
vi.mock('../../server/staff-auth', () => ({ signIn: (opts: unknown) => signIn(opts) }));
const { SignInForm } = await import('./sign-in-form');

beforeEach(() => signIn.mockReset());
afterEach(cleanup);

describe('SignInForm', () => {
  it('validates on submit and focuses the first invalid field', async () => {
    render(<TestRouter path="/admin/sign-in" ui={<SignInForm redirectTo="/admin" />} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const email = screen.getByLabelText('Email');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(email);
    expect(screen.getByText('Enter your email address.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('sends the credentials and shows a generic message when they do not match', async () => {
    signIn.mockResolvedValue({
      ok: false,
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      requestId: 'req_9',
    });
    render(<TestRouter path="/admin/sign-in" ui={<SignInForm redirectTo="/admin" />} />);
    await userEvent.type(await screen.findByLabelText('Email'), ' sita@example.com ');
    await userEvent.type(screen.getByLabelText('Password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(signIn).toHaveBeenCalledWith({
      data: { email: 'sita@example.com', password: 'correct horse' },
    });
    expect((await screen.findByRole('alert')).textContent).toContain(
      'That email and password do not match an account.',
    );
    expect(screen.getByText('req_9')).toBeTruthy();
  });

  it('says when the API cannot be reached', async () => {
    signIn.mockResolvedValue({ ok: false, status: 503, code: 'API_UNREACHABLE' });
    render(<TestRouter path="/admin/sign-in" ui={<SignInForm redirectTo="/admin" />} />);
    await userEvent.type(await screen.findByLabelText('Email'), 'sita@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toContain('could not reach StoreForge');
  });

  it('links to the forgot password page', async () => {
    render(<TestRouter path="/admin/sign-in" ui={<SignInForm redirectTo="/admin" />} />);
    expect(
      (await screen.findByRole('link', { name: 'Forgot password?' })).getAttribute('href'),
    ).toBe('/admin/forgot-password');
  });
});
