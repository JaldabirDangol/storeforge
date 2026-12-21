import { Fragment } from 'react';
import { Button, Money } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, useMemo } from 'react';
import { ErrorMessage } from '../catalog/product-list';
import { useResource } from '../catalog/use-resource';
import { browserInvoiceApi, type InvoiceApi, type OrderInvoice } from './api';

/** A day in the store's own time zone, for example "19 December 2026". */
export function invoiceDate(iso: string, timeZone: string): string {
  const options = { dateStyle: 'long' } as const;
  try {
    return new Intl.DateTimeFormat('en-GB', { ...options, timeZone }).format(new Date(iso));
  } catch {
    // A time zone this browser does not know: the browser's own zone is the best we have.
    return new Intl.DateTimeFormat('en-GB', options).format(new Date(iso));
  }
}

/** Only an https logo or one served by our own API is shown. */
const safeLogo = (url: string | null) =>
  url && (url.startsWith('https://') || url.startsWith('/api/v1/')) ? url : null;

function paymentLine(invoice: OrderInvoice): string {
  const { payment, status, timezone } = invoice;
  const method = payment.method === 'cod' ? 'Cash on delivery' : 'Bank transfer';
  if (payment.status === 'paid') {
    const when = payment.confirmedAt ? ` on ${invoiceDate(payment.confirmedAt, timezone)}` : '';
    const reference = payment.reference ? `, reference ${payment.reference}` : '';
    return `${method}: paid${when}${reference}.`;
  }
  if (status === 'cancelled') return `${method}: not paid.`;
  return payment.method === 'cod'
    ? `${method}: to be paid when the order is delivered.`
    : `${method}: awaiting payment.`;
}

/**
 * The printable invoice for one order (roadmap task 24): an A4 sheet with the store's details and
 * the order as it was placed. On screen it sits on a grey page with Print and Back; on paper only
 * the sheet prints. It is always light, whatever theme the dashboard uses, because it is paper.
 */
export function InvoicePage({ orderId, api: injected }: { orderId: string; api?: InvoiceApi }) {
  const api = useMemo(() => injected ?? browserInvoiceApi(), [injected]);
  const { state, retry } = useResource(() => api.invoice(orderId), orderId);

  useEffect(() => {
    const root = document.documentElement;
    const theme = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    return () => {
      if (theme === null) root.removeAttribute('data-theme');
      else root.setAttribute('data-theme', theme);
    };
  }, []);

  const number = state.status === 'ready' ? state.data.number : null;
  useEffect(() => {
    // Browsers name a saved PDF after the title.
    if (number !== null) document.title = `Invoice ${number}`;
  }, [number]);

  return (
    <main
      id="main"
      className="min-h-dvh bg-surface-sunken px-4 py-6 print:bg-transparent print:p-0"
    >
      <div className="mx-auto mb-4 flex max-w-[210mm] items-center justify-between gap-4 print:hidden">
        <Link to="/admin/orders/$orderId" params={{ orderId }}>
          Back to the order
        </Link>
        {state.status === 'ready' ? (
          <Button variant="primary" onClick={() => window.print()}>
            Print
          </Button>
        ) : null}
      </div>
      {state.status === 'loading' ? (
        <p className="mx-auto max-w-[210mm]">Loading the invoice…</p>
      ) : state.status === 'error' ? (
        <div className="mx-auto flex max-w-[210mm] flex-col items-start gap-2">
          <ErrorMessage error={state.error} what="this invoice" />
          <Button onClick={retry}>Try again</Button>
        </div>
      ) : (
        <InvoiceSheet invoice={state.data} />
      )}
    </main>
  );
}

export function InvoiceSheet({ invoice }: { invoice: OrderInvoice }) {
  const { store, customer, timezone } = invoice;
  const logo = safeLogo(store.logoUrl);
  const contact = [store.phone, store.email].filter(Boolean).join(' · ');
  const address = [
    customer.street,
    customer.landmark ? `Near ${customer.landmark}` : null,
    customer.municipality,
    customer.district,
    customer.province,
  ].filter(Boolean);

  return (
    <article
      aria-label={`Invoice for order #${invoice.number}`}
      className="invoice-sheet mx-auto flex w-full max-w-[210mm] flex-col gap-8 border border-border bg-surface p-[15mm] text-sm text-text-primary print:max-w-none print:border-0 print:p-0"
    >
      <header className="flex items-start justify-between gap-6">
        <div className="flex flex-col gap-2">
          {logo ? (
            <img
              src={logo}
              alt={`${store.name} logo`}
              className="max-h-16 max-w-48 object-contain"
            />
          ) : null}
          <p className="text-lg font-semibold">{store.name}</p>
          {contact ? <p className="text-text-secondary">{contact}</p> : null}
        </div>
        <div className="text-right">
          <h1 className="text-2xl font-semibold">Invoice</h1>
          <dl className="mt-2 grid grid-cols-[auto_auto] justify-end gap-x-3 gap-y-1">
            <dt className="text-text-secondary">Order</dt>
            <dd className="tabular">#{invoice.number}</dd>
            <dt className="text-text-secondary">Date</dt>
            <dd>{invoiceDate(invoice.placedAt, timezone)}</dd>
          </dl>
        </div>
      </header>

      {invoice.status === 'cancelled' ? (
        <p className="border-2 border-danger p-2 text-center font-semibold text-danger uppercase">
          Cancelled: this order will not be delivered
        </p>
      ) : null}

      <section aria-labelledby="invoice-customer">
        <h2 id="invoice-customer" className="mb-1 font-semibold">
          Billed and delivered to
        </h2>
        <p>{customer.name}</p>
        <p>{address.join(', ')}</p>
        <p className="text-text-secondary">
          {customer.phone} · {customer.email}
        </p>
      </section>

      <table className="w-full border-collapse">
        <caption className="sr-only">Items</caption>
        <thead>
          <tr className="border-b border-border-strong text-left">
            <th scope="col" className="py-2 pr-2 font-semibold">
              Item
            </th>
            <th scope="col" className="px-2 py-2 text-right font-semibold">
              Qty
            </th>
            <th scope="col" className="px-2 py-2 text-right font-semibold">
              Unit price
            </th>
            <th scope="col" className="py-2 pl-2 text-right font-semibold">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line, i) => (
            <tr key={i} className="border-b border-border align-top break-inside-avoid">
              <td className="py-2 pr-2">
                {line.productTitle}
                {line.variantLabel ? ` (${line.variantLabel})` : ''}
                {line.sku ? <span className="block text-text-muted">SKU {line.sku}</span> : null}
              </td>
              <td className="tabular px-2 py-2 text-right">{line.quantity}</td>
              <td className="px-2 py-2 text-right">
                <Money value={line.unitPrice} />
              </td>
              <td className="py-2 pl-2 text-right">
                <Money value={line.lineTotal} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto grid w-full max-w-[90mm] grid-cols-[1fr_auto] gap-x-4 gap-y-1 break-inside-avoid">
        <dt>Subtotal</dt>
        <dd className="text-right">
          <Money value={invoice.subtotal} />
        </dd>
        {invoice.discounts.map((offer, i) => (
          <Fragment key={i}>
            <dt>
              {offer.kind === 'free_shipping'
                ? `Free delivery (${offer.name})`
                : offer.kind === 'code'
                  ? `Discount (${offer.name})`
                  : offer.name}
            </dt>
            <dd className="text-right">
              {offer.kind === 'free_shipping' ? (
                <Money value={{ ...offer.amount, amount: 0 }} />
              ) : (
                <>
                  −<Money value={offer.amount} />
                </>
              )}
            </dd>
          </Fragment>
        ))}
        <dt>
          Delivery ({invoice.delivery.zoneName}, {invoice.delivery.rateName})
        </dt>
        <dd className="text-right">
          <Money value={invoice.delivery.price} />
        </dd>
        <dt className="border-t border-border-strong pt-1 text-base font-semibold">
          Total ({invoice.total.currency})
        </dt>
        <dd className="border-t border-border-strong pt-1 text-right text-base font-semibold">
          <Money value={invoice.total} />
        </dd>
      </dl>

      <section aria-labelledby="invoice-payment" className="break-inside-avoid">
        <h2 id="invoice-payment" className="mb-1 font-semibold">
          Payment
        </h2>
        <p>{paymentLine(invoice)}</p>
        {invoice.refund ? (
          <p>
            {invoice.refund.paidAt ? 'Refunded' : 'Refund due'}:{' '}
            <Money value={invoice.refund.amount} />.
          </p>
        ) : null}
      </section>

      <footer className="mt-auto border-t border-border pt-4 text-text-secondary">
        Thank you for shopping with {store.name}.
      </footer>
    </article>
  );
}
