/**
 * Header and footer of the Stitch design, filled with the store's own name, promo, categories and
 * contacts. Styles come from the design's compiled stylesheet, scoped to .stitch.
 */
import '@fontsource-variable/space-grotesk/wght.css';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource/space-mono/latin-400.css';
import '@fontsource/space-mono/latin-700.css';
import { SkipLink } from '@storeforge/ui';
import { Link } from '@tanstack/react-router';
import { useEffect, type ReactNode } from 'react';
import type { Storefront } from '../../../server/storefront';
import { fetchCart, useBagCount } from '../cart-client';
import { useWishlist } from '../wishlist-client';
import './home.css';

const ICONS = {
  search:
    'M796-121 533-384q-30 26-70 40.5T378-329q-108 0-183-75t-75-181q0-106 75-181t182-75q106 0 180.5 75T632-585q0 43-14 83t-42 75l264 262-44 44ZM377-389q81 0 138-57.5T572-585q0-81-57-138.5T377-781q-82 0-139.5 57.5T180-585q0 81 57.5 138.5T377-389Z',
  person:
    'M372-523q-42-42-42-108t42-108q42-42 108-42t108 42q42 42 42 108t-42 108q-42 42-108 42t-108-42ZM160-160v-94q0-38 19-65t49-41q67-30 128.5-45T480-420q62 0 123 15.5T731-360q31 14 50 41t19 65v94H160Zm60-60h520v-34q0-16-9.5-30.5T707-306q-64-31-117-42.5T480-360q-57 0-111 11.5T252-306q-14 7-23 21.5t-9 30.5v34Zm324.5-346.5Q570-592 570-631t-25.5-64.5Q519-721 480-721t-64.5 25.5Q390-670 390-631t25.5 64.5Q441-541 480-541t64.5-25.5ZM480-631Zm0 411Z',
  shoppingbag:
    'M220-80q-24 0-42-18t-18-42v-520q0-24 18-42t42-18h110v-10q0-63 43.5-106.5T480-880q63 0 106.5 43.5T630-730v10h110q24 0 42 18t18 42v520q0 24-18 42t-42 18H220Zm0-60h520v-520H630v90q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63-8.5-8.62-8.5-21.37v-90H390v90q0 12.75-8.68 21.37-8.67 8.63-21.5 8.63-12.82 0-21.32-8.63-8.5-8.62-8.5-21.37v-90H220v520Zm170-580h180v-10q0-38-26-64t-64-26q-38 0-64 26t-26 64v10ZM220-140v-520 520Z',
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg viewBox="0 -960 960 960" width="22" height="22" fill="currentColor" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** The merchant's logo if there is one, otherwise the design's mountain mark, then the name. */
function Brand({ store, className }: { store: Storefront; className: string }) {
  return (
    <a href="/" className={`flex min-w-0 items-center gap-sm ${className}`}>
      {store.logoUrl ? (
        <img src={store.logoUrl} alt="" height={28} className="h-7 w-auto max-w-32 shrink-0" />
      ) : (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M3 19L10.5 6L15 13.5L17.5 9.5L21 19H3Z"
            stroke="currentColor"
            strokeWidth="1.75"
          />
        </svg>
      )}
      <span className="truncate font-headline text-title-md md:text-headline-md tracking-tight uppercase">
        {store.name}
      </span>
    </a>
  );
}

const ICON_LINK =
  'inline-flex items-center justify-center gap-xs min-w-10 h-10 rounded-sm text-light-on-surface hover:bg-light-surface-container-low';
const FOOT_HEAD =
  'font-mono text-mono-sm text-light-on-primary-container uppercase tracking-wider mb-xs';
const FOOT_LINK = 'font-body text-body-md text-light-on-primary/85 hover:text-light-on-primary';

export function StitchChrome({
  store,
  current,
  designed,
  children,
}: {
  store: Storefront;
  /** The path of the category being shown, to mark it in the header. */
  current: string;
  /** True when the page is built from the design's own classes. */
  designed: boolean;
  children: ReactNode;
}) {
  const bag = useBagCount();
  const saved = useWishlist().length;
  useEffect(() => {
    void fetchCart();
  }, []);
  const { phone, email } = store.contact;
  const contact = [
    phone ? { label: `Call ${phone}`, href: `tel:${phone.replace(/[^\d+]/g, '')}` } : null,
    email ? { label: email, href: `mailto:${email}` } : null,
  ].filter((x) => x !== null);
  return (
    <div data-store-theme className="flex min-h-dvh flex-col bg-surface text-md text-text-primary">
      <SkipLink />
      {/* `contents` keeps the header sticky against the whole page. */}
      <div className="stitch contents font-body text-light-on-surface antialiased">
        {store.promo ? (
          <p className="bg-light-primary px-md py-xs text-center font-mono text-mono-sm text-light-on-primary tracking-wide">
            {store.promo}
          </p>
        ) : null}
        <header className="sticky top-0 z-40 bg-light-surface border-b border-light-outline-variant">
          <div className="max-w-[1360px] mx-auto px-md md:px-xl h-16 flex items-center justify-between gap-md">
            <Brand store={store} className="text-light-primary" />
            <nav aria-label="Primary categories" className="hidden lg:flex items-center gap-xl">
              {store.categories.map((c) => (
                <a
                  key={c.href}
                  href={c.href}
                  aria-current={c.href === current ? 'page' : undefined}
                  className={
                    c.href === current
                      ? 'font-body text-label-lg text-light-secondary border-b-2 border-light-secondary py-xs'
                      : 'font-body text-label-lg text-light-on-surface hover:text-light-secondary py-xs'
                  }
                >
                  {c.label}
                </a>
              ))}
            </nav>
            <div className="flex shrink-0 items-center gap-xs">
              <Link to="/search" aria-label="Search" className={ICON_LINK}>
                <Icon name="search" />
              </Link>
              <a href="/account" aria-label="Account" className={ICON_LINK}>
                <Icon name="person" />
              </a>
              <Link to="/wishlist" aria-label={`Wishlist, ${saved} saved`} className={ICON_LINK}>
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 20s-8-4.6-8-10.4A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.6C20 15.4 12 20 12 20z" />
                </svg>
                {saved > 0 ? (
                  <span className="font-mono text-mono-sm tabular-nums">({saved})</span>
                ) : null}
              </Link>
              <a
                href="/cart"
                aria-label={`Bag, ${bag} ${bag === 1 ? 'item' : 'items'}`}
                className={ICON_LINK}
              >
                <Icon name="shoppingbag" />
                <span className="font-mono text-mono-sm tabular-nums">({bag})</span>
              </a>
            </div>
          </div>
          <nav
            aria-label="Categories"
            className="lg:hidden flex gap-lg overflow-x-auto px-md py-sm border-t border-light-outline-variant"
          >
            {store.categories.map((c) => (
              <a
                key={c.href}
                href={c.href}
                aria-current={c.href === current ? 'page' : undefined}
                className={`shrink-0 font-body text-label-lg ${c.href === current ? 'text-light-secondary' : 'text-light-on-surface'}`}
              >
                {c.label}
              </a>
            ))}
          </nav>
        </header>
      </div>
      {/* Pages not drawn in Stitch keep the app's components, on the same colours and fonts. */}
      <main
        id="main"
        tabIndex={-1}
        className={
          designed
            ? 'stitch flex-1 bg-light-surface font-body text-light-on-surface antialiased outline-none'
            : 'mx-auto w-full max-w-340 flex-1 px-4 py-8 outline-none sm:py-12 lg:px-8'
        }
      >
        {children}
      </main>
      <div className="stitch font-body antialiased">
        <footer className="bg-light-primary text-light-on-primary">
          <div className="max-w-[1360px] mx-auto px-md md:px-xl py-3xl grid grid-cols-1 sm:grid-cols-3 gap-xl">
            <div className="flex flex-col gap-md">
              <Brand store={store} className="text-light-on-primary" />
              <p className="font-mono text-mono-sm text-light-on-primary-container">
                Powered by StoreForge
              </p>
            </div>
            <nav aria-label="Shop" className="flex flex-col gap-sm">
              <h2 className={FOOT_HEAD}>Shop</h2>
              {store.categories.map((c) => (
                <a key={c.href} href={c.href} className={FOOT_LINK}>
                  {c.label}
                </a>
              ))}
            </nav>
            <nav aria-label="Help" className="flex flex-col gap-sm">
              <h2 className={FOOT_HEAD}>Help</h2>
              <a href="/account" className={FOOT_LINK}>
                Your orders
              </a>
              {store.returnsUrl ? (
                <a href={store.returnsUrl} className={FOOT_LINK}>
                  Returns
                </a>
              ) : null}
              {contact.map((c) => (
                <a key={c.href} href={c.href} className={FOOT_LINK}>
                  {c.label}
                </a>
              ))}
              {store.social.map((link) => (
                <a key={link.href} href={link.href} rel="noopener noreferrer" className={FOOT_LINK}>
                  {link.label}
                </a>
              ))}
            </nav>
          </div>
        </footer>
      </div>
    </div>
  );
}
