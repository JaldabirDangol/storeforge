import * as contracts from '@storeforge/contracts';
import { NEPAL_PROVINCES, ORDER_TOKEN_HEADER, PAYMENT_LABELS, isOnlineMethod } from './constants';

describe('checkout constants', () => {
  it('match @storeforge/contracts', () => {
    expect(NEPAL_PROVINCES).toEqual(contracts.NEPAL_PROVINCES);
    expect(ORDER_TOKEN_HEADER).toBe(contracts.ORDER_TOKEN_HEADER);
    expect(Object.keys(PAYMENT_LABELS).sort()).toEqual([...contracts.PaymentMethod.options].sort());
    for (const method of contracts.OnlinePaymentMethod.options) {
      expect(isOnlineMethod(method)).toBe(true);
    }
    expect(isOnlineMethod('cod')).toBe(false);
    expect(isOnlineMethod('toString')).toBe(false);
  });
});
