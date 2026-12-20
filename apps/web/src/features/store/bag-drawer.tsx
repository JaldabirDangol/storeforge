/** The bag beside the page. Its own chunk: loaded when the shopper goes for the bag link. */
import { Sheet } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { BagLines, BagTotal, useBag } from './bag';
import { setBagOpen, useBagOpen } from './cart-client';

const close = () => setBagOpen(false);

function Contents() {
  const bag = useBag();
  return (
    <div className="flex min-h-full flex-col gap-4">
      <BagLines bag={bag} onLeave={close} />
      {bag.cart?.lines.length ? (
        <div className="sticky bottom-0 mt-auto flex flex-col items-center gap-3 border-t border-border bg-surface-raised py-4">
          <BagTotal bag={bag} onLeave={close} />
          <Link to="/cart" onClick={close} className="py-1 text-base underline underline-offset-4">
            View full bag
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export default function BagDrawer() {
  return (
    <Sheet open={useBagOpen()} onOpenChange={setBagOpen} title="Your bag" className="text-md">
      <Contents />
    </Sheet>
  );
}
