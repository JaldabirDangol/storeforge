/**
 * Short names for the generated API types (packages/api-client/src/schema.d.ts). Screens import
 * from here; regenerate the client (`bun run openapi` at the root) when the API changes.
 */
import type { components, paths } from '@storeforge/api-client';

export type { components, paths };
type Schemas = components['schemas'];

export type Price = Schemas['Price'];
export type ProblemDetails = Schemas['ProblemDetails'];
export type PageInfo = Schemas['PageInfo'];

export type Storefront = Schemas['Storefront'];
export type ThemeTokens = Schemas['ThemeTokens'];
export type ThemeTokenSet = Schemas['ThemeTokenSet'];
export type StoreLink = Schemas['StoreLink'];
export type StoreHome = Schemas['StoreHome'];
export type StoreImage = Schemas['StoreImage'];
export type StoreListingCard = Schemas['StoreListingCard'];
export type StoreProduct = Schemas['StoreProduct'];
export type StoreCategoryPage = Schemas['StoreCategoryPage'];
export type StoreSearchPage = Schemas['StoreSearchPage'];
export type StoreSearchSuggestions = Schemas['StoreSearchSuggestions'];
export type ReviewSummary = Schemas['ReviewSummary'];

export type Cart = Schemas['Cart'];
export type CartLine = Schemas['CartLine'];
export type CartItemAdd = Schemas['CartItemAdd'];

export type CheckoutQuoteRequest = Schemas['CheckoutQuoteRequest'];
export type CheckoutQuote = Schemas['CheckoutQuote'];
export type CheckoutRequest = Schemas['CheckoutRequest'];
export type CheckoutResult = Schemas['CheckoutResult'];
export type StoreOrder = Schemas['StoreOrder'];
export type ShopperOrderPage = Schemas['ShopperOrderPage'];
export type ShopperOrderSummary = Schemas['ShopperOrderSummary'];
export type StoreOrderReturns = Schemas['StoreOrderReturns'];
export type StoreReturn = Schemas['StoreReturn'];
export type ReturnCreate = Schemas['ReturnCreate'];

export type ShopperProfile = Schemas['ShopperProfile'];
export type ShopperSignInResult = Schemas['ShopperSignInResult'];
export type ShopperSignInMethods = Schemas['ShopperSignInMethods'];
export type SavedAddress = Schemas['SavedAddress'];
export type SavedAddressList = Schemas['SavedAddressList'];
export type ShopperDevice = Schemas['ShopperDevice'];
export type Wishlist = Schemas['Wishlist'];
