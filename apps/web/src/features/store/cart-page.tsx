import { BagLines, BagTotal, useBag } from './bag';
import { Recommended } from './recommendations';

export function CartPage() {
  const bag = useBag();
  const products = bag.cart?.lines.flatMap((l) => l.productSlug ?? []) ?? [];
  return (
    <>
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-2xl font-semibold">Your bag</h1>
        <BagLines bag={bag} />
        <BagTotal bag={bag} />
      </div>
      <Recommended placement="cart" products={products} ready={bag.cart !== undefined} />
    </>
  );
}
