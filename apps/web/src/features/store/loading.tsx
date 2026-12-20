/** Placeholders shaped like what is being loaded. They appear late, so quick answers never flash. */
import { Skeleton } from '@storeforge/ui';

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Rows with a picture or two lines of text: the bag, orders, an order. */
export function RowsSkeleton({
  label,
  rows = 3,
  picture = false,
}: {
  label: string;
  rows?: number;
  picture?: boolean;
}) {
  return (
    <div role="status" className="store-late flex flex-col divide-y divide-border">
      <span className="sr-only">{label}</span>
      {times(rows).map((i) => (
        <div key={i} className="flex gap-4 py-4">
          {picture ? <Skeleton className="size-20 shrink-0" /> : null}
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="w-3/5" />
            <Skeleton className="w-2/5" />
          </div>
          <Skeleton className="w-16" />
        </div>
      ))}
    </div>
  );
}

/** Labelled fields: checkout and the profile. */
export function FormSkeleton({ label, fields = 3 }: { label: string; fields?: number }) {
  return (
    <div role="status" className="store-late flex flex-col gap-5">
      <span className="sr-only">{label}</span>
      {times(fields).map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="w-24" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

/** Product cards, in the same grid and picture shape as the real ones. */
export function CardsSkeleton({
  label,
  cards,
  columns = 'lg:grid-cols-4',
  picture = 'aspect-square',
}: {
  label: string;
  cards: number;
  columns?: string;
  picture?: string;
}) {
  return (
    <div role="status" className="store-late">
      <span className="sr-only">{label}</span>
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-lg ${columns}`}>
        {times(cards).map((i) => (
          <div key={i} className="flex flex-col border border-light-outline-variant">
            <Skeleton className={`h-auto ${picture}`} />
            <div className="flex flex-col gap-sm p-md">
              <Skeleton className="w-3/5" />
              <Skeleton className="w-2/5" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** A category or search page: the filters, the sort bar and the cards. */
export function ListingSkeleton({ label }: { label: string }) {
  return (
    <div className="max-w-[1360px] mx-auto w-full px-md md:px-xl py-2xl flex items-start gap-2xl">
      <div
        aria-hidden="true"
        className="store-late hidden lg:flex w-[248px] shrink-0 flex-col gap-4"
      >
        {times(4).map((group) => (
          <div key={group} className="flex flex-col gap-3 border-b border-border pb-4">
            <Skeleton className="w-24" />
            <Skeleton className="w-4/5" />
            <Skeleton className="w-3/5" />
          </div>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-xl">
        <div aria-hidden="true" className="store-late flex items-center justify-between gap-4">
          <Skeleton className="w-40" />
          <Skeleton className="h-8 w-32" />
        </div>
        <CardsSkeleton
          label={label}
          cards={8}
          columns="lg:grid-cols-3 xl:grid-cols-4"
          picture="aspect-[4/3]"
        />
      </div>
    </div>
  );
}
