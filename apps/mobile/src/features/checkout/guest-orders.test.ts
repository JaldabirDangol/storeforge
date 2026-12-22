import * as SecureStore from 'expo-secure-store';
import { guestOrders, type GuestOrder } from './guest-orders';

const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;

function order(id: string, daysAgo: number, number = 1001): GuestOrder {
  return {
    orderId: id,
    number,
    accessToken: `token-${id}`,
    placedAt: new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString(),
  };
}

beforeEach(() => {
  store.clear();
  guestOrders.resetForTests();
});

describe('guestOrders', () => {
  it('adds, reads back newest first, and removes', async () => {
    await guestOrders.add(order('a', 2, 1001));
    await guestOrders.add(order('b', 1, 1002));
    expect((await guestOrders.list()).map((o) => o.orderId)).toEqual(['b', 'a']);
    expect(await guestOrders.get('a')).toMatchObject({ number: 1001, accessToken: 'token-a' });

    await guestOrders.remove('a');
    expect(await guestOrders.get('a')).toBeNull();
    expect((await guestOrders.list()).map((o) => o.orderId)).toEqual(['b']);
  });

  it('keeps the list in secure storage across a restart', async () => {
    await guestOrders.add(order('a', 0));
    expect(SecureStore.setItemAsync).toHaveBeenCalled();
    guestOrders.resetForTests();
    expect(await guestOrders.get('a')).toMatchObject({ accessToken: 'token-a' });
  });

  it('drops orders whose token has expired and ignores damaged values', async () => {
    await guestOrders.add(order('old', 31));
    await guestOrders.add(order('new', 1));
    expect((await guestOrders.list()).map((o) => o.orderId)).toEqual(['new']);

    store.set([...store.keys()][0]!, '{not json');
    guestOrders.resetForTests();
    expect(await guestOrders.list()).toEqual([]);
  });

  it('notifies subscribers and does not lose concurrent adds', async () => {
    const listener = jest.fn();
    const unsubscribe = guestOrders.subscribe(listener);
    await Promise.all([guestOrders.add(order('a', 0)), guestOrders.add(order('b', 0))]);
    expect((await guestOrders.list()).map((o) => o.orderId).sort()).toEqual(['a', 'b']);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });
});
