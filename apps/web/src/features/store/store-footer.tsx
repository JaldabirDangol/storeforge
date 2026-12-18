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
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto grid max-w-310 gap-8 px-4 py-10 text-base sm:grid-cols-3 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-1">
          <p className="font-semibold text-text-primary">{store.name}</p>
          <p className="text-text-muted">Powered by StoreForge</p>
        </div>
        {help.length > 0 ? (
          <nav aria-label="Help">
            <h2 className="mb-2 font-medium text-text-primary">Help</h2>
            <ul className="flex flex-col gap-1">
              {help.map((link) => (
                <li key={link.href}>
                  <a href={link.href} className="text-text-secondary hover:text-text-primary">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {store.social.length > 0 ? (
          <nav aria-label="Follow us">
            <h2 className="mb-2 font-medium text-text-primary">Follow us</h2>
            <ul className="flex flex-col gap-1">
              {store.social.map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    rel="noopener noreferrer"
                    className="text-text-secondary hover:text-text-primary"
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
