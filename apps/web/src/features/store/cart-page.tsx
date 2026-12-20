import { BagLines, BagTotal, useBag } from './bag';

export function CartPage() {
  const bag = useBag();
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      <h1 className="text-2xl font-semibold">Your bag</h1>
      <BagLines bag={bag} />
      <BagTotal bag={bag} />
    </div>
  );
}
