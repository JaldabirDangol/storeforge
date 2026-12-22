import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { guestWishlist, tokens } from '@/state';
import { SignInScreen } from './SignInScreen';
import {
  customer,
  find,
  json,
  mockApi,
  problem,
  renderScreen,
  type Call,
} from './testing/fetch-mock';

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams,
  useFocusEffect: () => undefined,
}));

let client: QueryClient;
let calls: Call[];

beforeEach(() => {
  mockParams = {};
  (require('expo-secure-store') as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  guestWishlist.resetForTests();
});

afterEach(async () => {
  await cleanup();
  client.clear();
});

async function show() {
  ({ client } = await renderScreen(<SignInScreen />));
  await screen.findByText('Sign in or create an account');
}

describe('Sign in', () => {
  it('asks for an email code, verifies it and signs in with the returned token', async () => {
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/auth/code') {
        return json({ status: 'if_valid_code_sent' }, 202);
      }
      if (method === 'POST' && path === '/api/v1/store/auth/verify') {
        return json({ customer, token: 'session-token-1' });
      }
      return undefined;
    });
    await show();

    await fireEvent.changeText(screen.getByTestId('sign-in-email'), ' sita@example.com ');
    await fireEvent.press(screen.getByTestId('sign-in-send'));

    expect(
      await screen.findByText(/If sita@example\.com can sign in, we've sent a 6-digit code/),
    ).toBeOnTheScreen();
    expect(find(calls, 'POST', '/api/v1/store/auth/code')[0]?.body).toEqual({
      email: 'sita@example.com',
    });

    await fireEvent.changeText(
      screen.getByLabelText('6-digit code sent to sita@example.com'),
      '123456',
    );

    await waitFor(() => expect(tokens.session()).toBe('session-token-1'));
    const verify = find(calls, 'POST', '/api/v1/store/auth/verify')[0]!;
    expect(verify.body).toEqual({ email: 'sita@example.com', code: '123456' });
    expect(verify.headers.get('X-Client')).toBe('native');
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(await screen.findByText('You are signed in')).toBeOnTheScreen();
  });

  it('goes to the `next` route after signing in', async () => {
    mockParams = { next: '/addresses' };
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/auth/code') {
        return json({ status: 'if_valid_code_sent' }, 202);
      }
      if (method === 'POST' && path === '/api/v1/store/auth/verify') {
        return json({ customer, token: 'session-token-2' });
      }
      return undefined;
    });
    await show();
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'sita@example.com');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    await fireEvent.changeText(
      await screen.findByLabelText('6-digit code sent to sita@example.com'),
      '654321',
    );
    await waitFor(() => expect(mockRouter.navigate).toHaveBeenCalledWith('/addresses'));
  });

  it('explains a wrong or expired code and keeps the shopper signed out', async () => {
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/auth/code') {
        return json({ status: 'if_valid_code_sent' }, 202);
      }
      if (method === 'POST' && path === '/api/v1/store/auth/verify') {
        return problem(400, 'INVALID_OR_EXPIRED_CODE');
      }
      return undefined;
    });
    await show();
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'sita@example.com');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    await fireEvent.changeText(
      await screen.findByLabelText('6-digit code sent to sita@example.com'),
      '000000',
    );
    expect(
      await screen.findByText(/That code is wrong, already used or expired/),
    ).toBeOnTheScreen();
    expect(tokens.session()).toBeNull();
  });

  it('says when to try again after too many code requests', async () => {
    calls = mockApi(({ method, path }) =>
      method === 'POST' && path === '/api/v1/store/auth/code'
        ? problem(429, 'RATE_LIMITED', {}, { 'Retry-After': '120' })
        : undefined,
    );
    await show();
    await fireEvent.changeText(screen.getByTestId('sign-in-email'), 'sita@example.com');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    expect(
      await screen.findByText(
        'Too many attempts. Wait a while and try again. Try again in 2 minutes.',
      ),
    ).toBeOnTheScreen();
  });

  it('checks the mobile number before sending, then sends it as typed', async () => {
    calls = mockApi(({ method, path }) =>
      method === 'POST' && path === '/api/v1/store/auth/phone/code'
        ? json({ status: 'if_valid_code_sent' }, 202)
        : undefined,
    );
    await show();
    await fireEvent.press(await screen.findByRole('tab', { name: /Mobile number/ }));

    await fireEvent.changeText(screen.getByTestId('sign-in-phone'), '12345');
    await fireEvent.press(screen.getByTestId('sign-in-send'));
    expect(
      await screen.findByText('Enter a Nepali mobile number, such as 98XXXXXXXX.'),
    ).toBeOnTheScreen();
    expect(find(calls, 'POST', '/api/v1/store/auth/phone/code')).toHaveLength(0);

    await fireEvent.changeText(screen.getByTestId('sign-in-phone'), '984-1234567');
    await act(async () => {
      fireEvent.press(screen.getByTestId('sign-in-send'));
    });
    await waitFor(() =>
      expect(find(calls, 'POST', '/api/v1/store/auth/phone/code')[0]?.body).toEqual({
        phone: '984-1234567',
      }),
    );
    expect(await screen.findByText(/If \+977 984-1234567 can sign in/)).toBeOnTheScreen();
  });

  it('offers only email when the store cannot send texts', async () => {
    calls = mockApi(({ path }) =>
      path === '/api/v1/store/auth/methods' ? json({ email: true, phone: false }) : undefined,
    );
    await show();
    await waitFor(() => expect(find(calls, 'GET', '/api/v1/store/auth/methods')).toHaveLength(1));
    expect(screen.queryByRole('tab', { name: /Mobile number/ })).toBeNull();
    expect(screen.getByTestId('sign-in-email')).toBeOnTheScreen();
  });
});
