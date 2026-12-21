import { TEMPLATE_MARKER, type StorePageSlug } from '@storeforge/contracts';

/**
 * Starting texts. They are not legal advice and describe nothing the owner has confirmed, so each
 * carries the review marker: a page cannot be published until the owner has removed it.
 */
const REVIEW = `${TEMPLATE_MARKER}: this is a starting template, not legal advice. Check every line, replace the parts in [brackets], then delete this paragraph.]`;

const TEMPLATES: Record<StorePageSlug, { title: string; body: (store: string) => string }> = {
  privacy: {
    title: 'Privacy policy',
    body: (store) => `## What we collect
When you order from ${store} we collect your name, phone number, email address and delivery address, and what you bought.

## Why we use it
- To take, deliver and support your order
- To sign you in to your account
- To prevent abuse of our shop

## Who we share it with
The courier that delivers your order, and the services that run our shop: [list your hosting, email and payment providers].

## Cookies
We use cookies that the shop needs to work, such as your bag and sign-in. If we use analytics, we ask you first.

## How long we keep it
[Say how long you keep order and account records.]

## Your choices
To see, correct or delete your information, contact us at [email or phone].`,
  },
  terms: {
    title: 'Terms of service',
    body: (store) => `## About these terms
These terms apply when you shop at ${store}, run by [legal business name, registration or PAN number, address].

## Orders and prices
Prices are in the currency shown at checkout. An order is accepted when we confirm it. We may cancel an order we cannot fill, and will refund anything you paid.

## Payment and delivery
[Say which payment methods you accept, where you deliver and how long it usually takes.]

## Problems
If something is wrong with your order, contact us at [email or phone]. These terms are governed by the laws of [country].`,
  },
  returns: {
    title: 'Returns and refunds',
    body: (store) => `## When you can return something
You can return an item to ${store} within [number] days of delivery if it is unused and in its original packaging.

## What cannot be returned
- [List items such as innerwear, food or custom orders]

## How to return
Contact us at [email or phone] with your order number.

## Refunds
We refund [how, and within how many days] after we receive the item. [Say who pays the return delivery.]`,
  },
  about: {
    title: 'About us',
    body: (store) => `## Who we are
${store} is [say what you sell, where you are and when you started].

## Why shop with us
[Two or three true things that set your shop apart.]`,
  },
  contact: {
    title: 'Contact us',
    body: (store) => `## Get in touch with ${store}
- Phone: [number]
- Email: [address]
- Visit: [street address]
- Hours: [days and times]`,
  },
};

export function template(slug: StorePageSlug, store: string): { title: string; body: string } {
  const { title, body } = TEMPLATES[slug];
  return { title, body: `${REVIEW}\n\n${body(store)}` };
}
