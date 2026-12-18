import { EmptyState } from '../empty-state';

/** Storefront home. Sections (hero, categories, product grid) arrive with the catalog. */
export function StoreHome({ storeName }: { storeName: string }) {
  return (
    <div className="flex flex-col gap-10">
      <section className="flex max-w-[640px] flex-col gap-3">
        <h1 className="text-2xl font-semibold lg:text-3xl">{storeName}</h1>
        <p className="text-text-secondary">
          New arrivals and best sellers will appear here once the shop adds its first products.
        </p>
      </section>

      <EmptyState title="No products yet">
        This shop is getting ready. Check back soon, or contact the shop for orders in the meantime.
      </EmptyState>
    </div>
  );
}
