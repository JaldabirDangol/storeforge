import { Money, formatMoney } from '@storeforge/ui';
import { useEffect, useState } from 'react';
import type { components } from '@storeforge/api-client';

type AppliedOffer = components['schemas']['AppliedOffer'];
type Sale = components['schemas']['SaleBadge'];
type Deal = components['schemas']['DealNote'];

/** One line per offer and code, for a summary of subtotal, discounts, delivery and total. */
export function OfferLines({
  offers,
  className = '',
}: {
  offers: readonly AppliedOffer[];
  className?: string;
}) {
  return offers.map((offer, i) => (
    <p
      key={`${offer.kind}-${offer.name}-${i}`}
      className={`flex justify-between gap-4 ${className}`}
    >
      {offer.kind === 'free_shipping' ? (
        <>
          <span>Free delivery: {offer.name}</span>
          <span>saves {formatMoney(offer.amount)}</span>
        </>
      ) : (
        <>
          <span>{offer.kind === 'code' ? `Discount ${offer.name}` : offer.name}</span>
          <span>
            −<Money value={offer.amount} />
          </span>
        </>
      )}
    </p>
  ));
}

export function timeLeft(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86_400);
  const clock = [Math.floor(total / 3600) % 24, Math.floor(total / 60) % 60, total % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  return days > 0 ? `${days}d ${clock}` : clock;
}

/**
 * Time left until `endsAt`, ticking once a second. The server renders nothing for it, so its
 * clock and the shopper's cannot disagree during hydration.
 */
export function Countdown({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (now === null) return null;
  const left = Date.parse(endsAt) - now;
  return left <= 0 ? (
    <span>Sale ended</span>
  ) : (
    <span>
      Ends in <time className="tabular-nums">{timeLeft(left)}</time>
    </span>
  );
}

/** What lowers a price: the offer's name, its countdown and what is left of it. */
export function SaleNote({ sale, className = '' }: { sale: Sale; className?: string }) {
  return (
    <p className={`font-mono text-mono-sm text-light-secondary ${className}`}>
      {sale.name}
      {sale.endsAt ? (
        <>
          {' · '}
          <Countdown endsAt={sale.endsAt} />
        </>
      ) : null}
      {sale.remaining === null ? null : ` · ${sale.remaining} left at this price`}
    </p>
  );
}

/**
 * Offers that need something more than buying one (a quantity, a bundle, a minimum spend). The
 * text states the condition; the price above is never changed by them.
 */
export function DealNotes({ deals }: { deals?: readonly Deal[] | undefined }) {
  if (!deals || deals.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-xs p-0">
      {deals.map((deal) => (
        <li
          key={`${deal.kind}-${deal.name}`}
          className="font-mono text-mono-sm text-light-secondary"
        >
          <span className="sr-only">Offer: </span>
          {deal.text}
        </li>
      ))}
    </ul>
  );
}
