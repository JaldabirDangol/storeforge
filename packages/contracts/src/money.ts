import { z } from 'zod';

/**
 * An amount of money in minor units (paisa for NPR, cents for USD) with an
 * ISO 4217 currency code. No floating point anywhere in pricing.
 */
export const Money = z
  .object({
    amount: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
    currency: z.string().regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO 4217 code'),
  })
  .meta({ id: 'Money', description: 'Amount in minor units with an ISO 4217 currency code' });
export type Money = z.infer<typeof Money>;
