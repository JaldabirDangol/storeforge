import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { tokens } from '@/state';
import { DeleteAccountScreen } from './DeleteAccountScreen';
import { find, mockApi, noContent, problem, renderScreen, type Call } from './testing/fetch-mock';

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  navigate: jest.fn(),
  canGoBack: jest.fn(() => true),
};
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => undefined,
}));

const mockUnregister = jest.fn(async () => true);
jest.mock('@/features/push', () => ({
  unregisterPushToken: () => mockUnregister(),
}));

let client: QueryClient;
let calls: Call[];

beforeEach(async () => {
  (require('expo-secure-store') as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  jest.clearAllMocks();
  await tokens.setSession('session-1');
});

afterEach(async () => {
  await cleanup();
  client.clear();
});

async function show() {
  ({ client } = await renderScreen(<DeleteAccountScreen />));
  return screen.findByTestId('delete-request-code');
}

describe('Delete account', () => {
  it('sends a code, deletes with it, cleans up on the phone and says goodbye', async () => {
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/me/deletion/code') {
        return new Response(null, { status: 202 });
      }
      if (method === 'POST' && path === '/api/v1/store/me/deletion') return noContent();
      return undefined;
    });
    await fireEvent.press(await show());
    expect(
      await screen.findByText(/We emailed you a 6-digit code at sita@example\.com/),
    ).toBeOnTheScreen();

    await fireEvent.changeText(
      screen.getByLabelText('6-digit code to delete your account'),
      '246810',
    );
    expect(await screen.findByText('Your account is deleted')).toBeOnTheScreen();

    const confirm = find(calls, 'POST', '/api/v1/store/me/deletion')[0]!;
    expect(confirm.body).toEqual({ code: '246810' });
    expect(confirm.headers.get('Authorization')).toBe('Bearer session-1');
    await waitFor(() => expect(tokens.session()).toBeNull());
    expect(mockUnregister).toHaveBeenCalledTimes(1);
    // The session is gone on the server: no logout call that would answer 401.
    expect(find(calls, 'POST', '/api/v1/store/auth/logout')).toHaveLength(0);
    // No "you were signed out" notice over the goodbye.
    expect(screen.queryByText(/You were signed out/)).toBeNull();

    await fireEvent.press(screen.getByTestId('goodbye-continue'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });

  it('explains open orders when the code cannot be sent yet', async () => {
    calls = mockApi(({ method, path }) =>
      method === 'POST' && path === '/api/v1/store/me/deletion/code'
        ? problem(409, 'ACCOUNT_HAS_OPEN_ORDERS')
        : undefined,
    );
    await fireEvent.press(await show());
    expect(await screen.findByTestId('open-orders')).toBeOnTheScreen();
    expect(screen.getByText('You have an order that is not settled yet')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'See your orders' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/orders');
    expect(tokens.session()).toBe('session-1');
  });

  it('goes back to the explanation when an order opened before the code was used', async () => {
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/me/deletion/code') {
        return new Response(null, { status: 202 });
      }
      if (method === 'POST' && path === '/api/v1/store/me/deletion') {
        return problem(409, 'ACCOUNT_HAS_OPEN_ORDERS');
      }
      return undefined;
    });
    await fireEvent.press(await show());
    await fireEvent.changeText(
      await screen.findByLabelText('6-digit code to delete your account'),
      '111111',
    );
    expect(await screen.findByTestId('open-orders')).toBeOnTheScreen();
    expect(tokens.session()).toBe('session-1');
    expect(mockUnregister).not.toHaveBeenCalled();
  });

  it('keeps the account and explains a wrong code', async () => {
    calls = mockApi(({ method, path }) => {
      if (method === 'POST' && path === '/api/v1/store/me/deletion/code') {
        return new Response(null, { status: 202 });
      }
      if (method === 'POST' && path === '/api/v1/store/me/deletion') {
        return problem(400, 'INVALID_OR_EXPIRED_CODE');
      }
      return undefined;
    });
    await fireEvent.press(await show());
    await fireEvent.changeText(
      await screen.findByLabelText('6-digit code to delete your account'),
      '999999',
    );
    expect(
      await screen.findByText(/That code is wrong, already used or expired/),
    ).toBeOnTheScreen();
    expect(tokens.session()).toBe('session-1');
  });
});
