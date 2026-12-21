import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestRouter } from '../../test/test-router';

const api = {
  enableTwoFactor: vi.fn(),
  verifyTwoFactorCode: vi.fn(),
  verifyRecoveryCode: vi.fn(),
  disableTwoFactor: vi.fn(),
  newRecoveryCodes: vi.fn(),
};
vi.mock('../../server/staff-auth', () => ({
  enableTwoFactor: (o: unknown) => api.enableTwoFactor(o),
  verifyTwoFactorCode: (o: unknown) => api.verifyTwoFactorCode(o),
  verifyRecoveryCode: (o: unknown) => api.verifyRecoveryCode(o),
  disableTwoFactor: (o: unknown) => api.disableTwoFactor(o),
  newRecoveryCodes: (o: unknown) => api.newRecoveryCodes(o),
  getStaffSession: vi.fn(),
}));
const { TwoFactorSection } = await import('./two-factor-section');
const { TwoFactorChallenge } = await import('../auth/two-factor-challenge');

beforeEach(() => Object.values(api).forEach((f) => f.mockReset()));
afterEach(cleanup);

describe('two-factor setup', () => {
  it('asks for the password, shows the QR code and key, then the recovery codes once', async () => {
    api.enableTwoFactor.mockResolvedValue({
      ok: true,
      data: {
        totpURI: 'otpauth://totp/Storeforge:a%40b.test?secret=JBSWY3DPEHPK3PXP&issuer=Storeforge',
        recoveryCodes: ['aaaaa-11111', 'bbbbb-22222'],
      },
    });
    api.verifyTwoFactorCode.mockResolvedValue({ ok: true, data: null });
    render(<TwoFactorSection enabled={false} />);
    await userEvent.type(screen.getByLabelText('Your password'), 'correct horse');
    await userEvent.click(screen.getByRole('button', { name: 'Set up two-factor sign-in' }));
    expect(await screen.findByRole('img', { name: /QR code/ })).toBeTruthy();
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeTruthy();
    // The codes wait until the app is proven to work.
    expect(screen.queryByText('aaaaa-11111')).toBeNull();
    await userEvent.type(screen.getByLabelText('Code from your authenticator app'), '123 456');
    await userEvent.click(screen.getByRole('button', { name: 'Turn on' }));
    expect(api.verifyTwoFactorCode).toHaveBeenCalledWith({ data: { code: '123456' } });
    expect(await screen.findByText('aaaaa-11111')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'I have saved them' }));
    expect(screen.getByText('Two-factor sign-in is on.')).toBeTruthy();
  });

  it('says the password is wrong', async () => {
    api.enableTwoFactor.mockResolvedValue({ ok: false, status: 400, code: 'INVALID_PASSWORD' });
    render(<TwoFactorSection enabled={false} />);
    await userEvent.type(screen.getByLabelText('Your password'), 'nope');
    await userEvent.click(screen.getByRole('button', { name: 'Set up two-factor sign-in' }));
    expect((await screen.findByRole('alert')).textContent).toContain('That password is not right.');
  });
});

describe('two-factor challenge', () => {
  it('takes an app code or a recovery code', async () => {
    api.verifyRecoveryCode.mockResolvedValue({
      ok: false,
      status: 401,
      code: 'INVALID_BACKUP_CODE',
    });
    render(<TestRouter path="/admin/two-factor" ui={<TwoFactorChallenge redirectTo="/admin" />} />);
    expect(await screen.findByLabelText('Code from your authenticator app')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }));
    await userEvent.type(screen.getByLabelText('Recovery code'), 'aaaaa-11111');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(api.verifyRecoveryCode).toHaveBeenCalledWith({ data: { code: 'aaaaa-11111' } });
    expect((await screen.findByRole('alert')).textContent).toContain('already used');
  });
});
