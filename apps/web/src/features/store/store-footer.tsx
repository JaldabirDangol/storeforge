import type { Storefront } from '../../server/storefront';

/** Returns, contact and social links, all as text links. */
export function StoreFooter({ store }: { store: Storefront }) {
  const { phone, email } = store.contact;
  const help = [
    store.returnsUrl ? { label: 'Returns', href: store.returnsUrl } : null,
    phone ? { label: `Call ${phone}`, href: `tel:${phone.replace(/[^\d+]/g, '')}` } : null,
    email ? { label: email, href: `mailto:${email}` } : null,
  ].filter((x): x is { label: string; href: string } => x !== null);

  return (
    <footer className="bg-(--store-ink) text-white/80">
      <div className="mx-auto grid max-w-310 gap-8 px-4 py-14 text-base sm:grid-cols-2 sm:px-6 lg:grid-cols-4 lg:px-8">
        <div className="flex flex-col gap-1">
          <p className="text-xl font-semibold text-white">{store.name}</p>
          <p className="text-white/60">Powered by StoreForge</p>
        </div>
        {store.categories.length > 0 ? (
          <nav aria-label="Shop">
            <h2 className="store-eyebrow mb-3 text-white/60">Shop</h2>
            <ul className="flex flex-col gap-1">
              {store.categories.map((category) => (
                <li key={category.href}>
                  <a href={category.href} className="text-white/80 hover:text-white">
                    {category.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {help.length > 0 ? (
          <nav aria-label="Help">
            <h2 className="store-eyebrow mb-3 text-white/60">Help</h2>
            <ul className="flex flex-col gap-1">
              {help.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="text-white/80 hover:text-white">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {store.social.length > 0 ? (
          <nav aria-label="Follow us">
            <h2 className="store-eyebrow mb-3 text-white/60">Follow us</h2>
            <ul className="flex flex-col gap-1">
              {store.social.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    rel="noopener noreferrer"
                    className="text-white/80 hover:text-white"
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </div>
    </footer>
  );
}
