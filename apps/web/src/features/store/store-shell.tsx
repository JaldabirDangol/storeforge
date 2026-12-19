import { SkipLink, storeThemeCss } from '@storeforge/ui';
import type { ReactNode } from 'react';
import type { Storefront } from '../../server/storefront';
import { StoreFooter } from './store-footer';
import { headingFontCss } from './heading-fonts';
import { StoreHeader } from './store-header';

/**
 * Storefront chrome. The merchant's name, logo and brand colour lead; the
 * platform stays quiet. The accent derived from the brand colour is rendered
 * on the server as a <style> block React hoists into <head>, so the first
 * paint already has the store's colours. Body text is 16 px.
 */
export function StoreShell({ store, children }: { store: Storefront; children: ReactNode }) {
  const themeCss = [storeThemeCss(store.brandColor), headingFontCss(store.headingFont)]
    .filter(Boolean)
    .join('\n');
  return (
    <div
      data-store-theme
      className="flex min-h-dvh flex-col overflow-x-clip bg-surface text-md text-text-primary"
    >
      {themeCss ? (
        <style href="sf-store-theme" precedence="default">
          {themeCss}
        </style>
      ) : null}
      <SkipLink />
      <StoreHeader store={store} />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-310 flex-1 px-4 py-8 outline-none sm:px-6 sm:py-12 lg:px-8"
      >
        {children}
      </main>
      <StoreFooter store={store} />
    </div>
  );
}
