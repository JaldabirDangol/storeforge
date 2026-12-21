export { DiscountsModule } from './discounts.module.js';
export {
  DiscountsService,
  type AppliedDiscount,
  type DiscountOrder,
  type DiscountQuote,
} from './discounts.service.js';
export { identityMatch, type CustomerIdentity } from './customer-history.js';
export { orderDiscounts } from './snapshot.js';
export { evaluateDiscount, type DiscountRefusal, type DiscountRules } from './evaluate.js';
