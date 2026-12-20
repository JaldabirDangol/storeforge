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
export function CardsSkeleton({ label, cards }: { label: string; cards: number }) {
  return (
    <div role="status" className="store-late">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-lg">
        {times(cards).map((i) => (
          <div key={i} className="flex flex-col border border-light-outline-variant">
            <Skeleton className="h-auto aspect-[3/4]" />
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
