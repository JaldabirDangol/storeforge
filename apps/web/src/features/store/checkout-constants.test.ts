import * as contracts from '@storeforge/contracts';
import { describe, expect, it } from 'vitest';
import * as local from './checkout-constants';

describe('checkout constants', () => {
  it('match the contracts', () => {
    expect(local.NEPAL_PROVINCES).toEqual(contracts.NEPAL_PROVINCES);
    expect(local.ORDER_TOKEN_HEADER).toBe(contracts.ORDER_TOKEN_HEADER);
  });
});
