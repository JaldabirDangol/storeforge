import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { QueryClient } from '@tanstack/react-query';
import { tokens } from '@/state';
import {
  find,
  json,
  mockApi,
  problem,
  renderScreen,
  type Call,
} from '../account/testing/fetch-mock';
import { AddressFormScreen } from './AddressFormScreen';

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

const saved = {
  id: '5a5a5a5a-1b1b-4c4c-8d8d-9e9e9e9e9e9e',
  name: 'Sita Sharma',
  phone: '9841234567',
  province: 'Bagmati',
  district: 'Kathmandu',
  municipality: 'Kathmandu Metropolitan City',
  street: 'Thamel Marg 12',
  landmark: null,
  isDefault: false,
};

let client: QueryClient;
let calls: Call[];

beforeEach(async () => {
  mockParams = {};
  (require('expo-secure-store') as { __store: Map<string, string> }).__store.clear();
  tokens.resetForTests();
  jest.clearAllMocks();
  await tokens.setSession('session-1');
});

afterEach(async () => {
  await cleanup();
  client.clear();
});

async function fillNew() {
  await fireEvent.changeText(await screen.findByTestId('address-name'), 'Sita Sharma');
  await fireEvent.changeText(screen.getByTestId('address-phone'), '98-41');
  await fireEvent.press(screen.getByTestId('province-Bagmati'));
  await fireEvent.changeText(screen.getByTestId('address-district'), 'Kathmandu');
  await fireEvent.changeText(screen.getByTestId('address-municipality'), 'KMC 4');
  await fireEvent.changeText(screen.getByTestId('address-street'), 'Thamel Marg 12');
}

describe('Address form', () => {
  it('shows the API field errors next to their fields', async () => {
    calls = mockApi(({ method, path }) =>
      method === 'POST' && path === '/api/v1/store/me/addresses'
        ? problem(422, 'VALIDATION_FAILED', {
            errors: [
              { path: 'phone', code: 'invalid_format' },
              { path: 'district', code: 'too_big' },
            ],
          })
        : path === '/api/v1/store/me/addresses'
          ? json({ data: [] })
          : undefined,
    );
    ({ client } = await renderScreen(<AddressFormScreen />));
    await fillNew();
    await fireEvent.press(screen.getByTestId('address-save'));

    expect(await screen.findByText('Check the phone number.')).toBeOnTheScreen();
    expect(screen.getByText('The district is too long.')).toBeOnTheScreen();
    expect(screen.getByText('Check the highlighted fields.')).toBeOnTheScreen();
    expect(find(calls, 'POST', '/api/v1/store/me/addresses')[0]?.body).toEqual({
      name: 'Sita Sharma',
      phone: '98-41',
      province: 'Bagmati',
      district: 'Kathmandu',
      municipality: 'KMC 4',
      street: 'Thamel Marg 12',
      landmark: null,
      isDefault: false,
    });
    expect(mockRouter.back).not.toHaveBeenCalled();

    // Typing in a field clears its error.
    await fireEvent.changeText(screen.getByTestId('address-phone'), '9841234567');
    expect(screen.queryByText('Check the phone number.')).toBeNull();
  });

  it('says when the account already has 10 addresses', async () => {
    calls = mockApi(({ method, path }) =>
      method === 'POST' && path === '/api/v1/store/me/addresses'
        ? problem(409, 'ADDRESS_LIMIT')
        : undefined,
    );
    ({ client } = await renderScreen(<AddressFormScreen />));
    await fillNew();
    await fireEvent.press(screen.getByTestId('address-save'));
    expect(
      await screen.findByText(
        'You already have 10 saved addresses, the most an account can keep. Delete one first.',
      ),
    ).toBeOnTheScreen();
  });

  it('points out empty fields without sending anything', async () => {
    calls = mockApi(() => undefined);
    ({ client } = await renderScreen(<AddressFormScreen />));
    await fireEvent.press(await screen.findByTestId('address-save'));
    expect(screen.getByText('Choose a province.')).toBeOnTheScreen();
    expect(screen.getByText('Enter the street address.')).toBeOnTheScreen();
    expect(find(calls, 'POST', '/api/v1/store/me/addresses')).toHaveLength(0);
  });

  it('edits a saved address and makes it the default', async () => {
    mockParams = { id: saved.id };
    calls = mockApi(({ method, path }) => {
      if (method === 'GET' && path === '/api/v1/store/me/addresses') return json({ data: [saved] });
      if (method === 'PATCH' && path === `/api/v1/store/me/addresses/${saved.id}`) {
        return json({ ...saved, street: 'Jhochhen 3', isDefault: true });
      }
      return undefined;
    });
    ({ client } = await renderScreen(<AddressFormScreen />));
    await fireEvent.changeText(await screen.findByTestId('address-street'), 'Jhochhen 3');
    await fireEvent(screen.getByTestId('address-default'), 'valueChange', true);
    await fireEvent.press(screen.getByTestId('address-save'));
    await waitFor(() => expect(mockRouter.back).toHaveBeenCalled());
    expect(find(calls, 'PATCH', `/api/v1/store/me/addresses/${saved.id}`)[0]?.body).toMatchObject({
      street: 'Jhochhen 3',
      isDefault: true,
    });
  });
});
