/**
 * The storefront home as designed in Stitch ("Himal Homepage", desktop and mobile). The two
 * designs are separate documents, so the mobile one shows below 768 px. Products, prices and copy
 * are the design's sample content, not the store's catalog; this adds the design's behaviour and
 * links its navigation to the store's real pages. home.css is compiled from the design's own
 * Tailwind config.
 */
import '@fontsource-variable/space-grotesk/wght.css';
import '@fontsource-variable/instrument-sans/wght.css';
import '@fontsource/space-mono/latin-400.css';
import '@fontsource/space-mono/latin-700.css';
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import type { Storefront } from '../../../server/storefront';
import { fetchCart, useBagCount } from '../cart-client';
import { DesktopDesign } from './desktop';
import { MobileDesign } from './mobile';

const HERO_SLIDES = [
  {
    eyebrow: 'Autumn / Winter 2026 Collection',
    title: 'Objects made to outlast the season.',
    desc: 'Curated Himalayan merino knitwear, hand-thrown Patan stoneware, and botanical essentials crafted for quiet daily rituals.',
    cta: 'Shop New Arrivals',
    href: '#trending',
  },
  {
    eyebrow: 'Editorial Capsule · 04',
    title: 'The Highland Rain Archive.',
    desc: 'Seam-sealed organic cotton gabardine and waxed canvas outerwear engineered for sudden valley downpours.',
    cta: 'Explore Outerwear',
    href: '#collections',
  },
  {
    eyebrow: 'Patan Ceramic Studio',
    title: 'Hand-thrown stoneware for morning rituals.',
    desc: 'Small-batch wheel-thrown vessels, pour-over carafes, and Belgian linen textiles fired in Lalitpur.',
    cta: 'Shop Home & Kitchen',
    href: '#categories',
  },
];

const DOT = 'hero-dot h-1 transition-colors duration-state-change cursor-pointer';
const DOT_ON = `${DOT} w-8 bg-light-on-primary`;
const DOT_OFF = `${DOT} w-4 bg-light-on-primary/35 hover:bg-light-on-primary/70`;
const TAB =
  'px-lg py-sm rounded-sm font-label text-label-lg transition-colors duration-state-change cursor-pointer';
const TAB_ON = `${TAB} bg-light-primary text-light-on-primary`;
const TAB_OFF = `${TAB} text-light-on-surface-variant hover:text-light-on-surface`;

export function StitchHome({ store }: { store: Storefront }) {
  const root = useRef<HTMLDivElement>(null);
  const slide = useRef(0);
  const [notice, setNotice] = useState('');
  const bagCount = useBagCount();

  const byId = (id: string) => root.current!.querySelector<HTMLElement>(`#${id}`)!;
  const toggle = (id: string) => {
    const el = byId(id);
    el.hidden = !el.hidden;
    return !el.hidden;
  };

  useEffect(() => {
    void fetchCart();
  }, []);

  useEffect(() => {
    byId('bag-count').textContent = `(${bagCount})`;
    byId('m-mobile-bag-count').textContent = String(bagCount);
    for (const id of ['bag-button', 'm-mobile-bag-button']) {
      byId(id).setAttribute('aria-label', `Shopping bag with ${bagCount} items`);
    }
  }, [bagCount]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2600);
    return () => clearTimeout(timer);
  }, [notice]);

  function showSlide(index: number) {
    slide.current = (index + HERO_SLIDES.length) % HERO_SLIDES.length;
    root.current!.querySelectorAll<HTMLElement>('.hero-slide').forEach((el, i) => {
      el.hidden = i !== slide.current;
    });
    root.current!.querySelectorAll('.hero-dot').forEach((el, i) => {
      el.className = i === slide.current ? DOT_ON : DOT_OFF;
    });
    const data = HERO_SLIDES[slide.current]!;
    byId('hero-eyebrow').textContent = data.eyebrow;
    byId('hero-title').textContent = data.title;
    byId('hero-desc').textContent = data.desc;
    byId('hero-cta-text').textContent = data.cta;
    byId('hero-cta').setAttribute('href', data.href);
    byId('hero-counter').textContent = `0${slide.current + 1} / 03`;
  }

  function toggleWishlist(button: Element) {
    const saved = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(saved));
    const count = root.current!.querySelectorAll('[aria-pressed="true"]').length;
    const badge = byId('wishlist-count');
    badge.textContent = String(count);
    badge.hidden = count === 0;
  }

  function act(action: string, arg: string | undefined, button: Element) {
    switch (action) {
      case 'goToHeroSlide':
        return showSlide(Number(arg));
      case 'stepHeroSlide':
        return showSlide(slide.current + Number(arg));
      case 'toggleDesktopSearch':
        if (toggle('desktop-search-bar')) byId('desktop-search-input').focus();
        return;
      case 'toggleSearchBar':
        return void toggle('m-mobile-search-drawer');
      case 'toggleMobileMenu':
        return void toggle('m-mobile-menu-drawer');
      case 'toggleWishlist':
        return toggleWishlist(button);
      case 'switchCollection': {
        const best = arg === 'bestsellers';
        byId('panel-bestsellers').hidden = !best;
        byId('panel-arrivals').hidden = best;
        byId('tab-bestsellers').className = best ? TAB_ON : TAB_OFF;
        byId('tab-arrivals').className = best ? TAB_OFF : TAB_ON;
        byId('tab-bestsellers').setAttribute('aria-selected', String(best));
        byId('tab-arrivals').setAttribute('aria-selected', String(!best));
        return;
      }
      case 'addToBag':
      case 'addMobileBag':
        return setNotice(`${arg} is a sample item and is not for sale yet.`);
    }
  }

  function onClick(event: MouseEvent) {
    const target = event.target as Element;
    const acting = target.closest('button[data-action]');
    if (acting) {
      const { action, arg } = (acting as HTMLElement).dataset;
      return act(action!, arg, acting);
    }
    const label = target.closest('button')?.getAttribute('aria-label') ?? '';
    if (label === 'Account') return window.location.assign('/account');
    if (label.startsWith('Shopping bag')) return window.location.assign('/cart');
    const link = target.closest('a[href^="#"]');
    const category = store.categories.find((c) => link?.textContent?.includes(c.label));
    if (category) {
      event.preventDefault();
      window.location.assign(category.href);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    const input = event.target as HTMLInputElement;
    if (event.key !== 'Enter' || input.tagName !== 'INPUT' || input.type === 'email') return;
    window.location.assign(`/search?q=${encodeURIComponent(input.value)}`);
  }

  return (
    // Delegated handlers for the buttons and links inside; this element is not a control itself.
    <div
      ref={root}
      className="stitch"
      onClick={onClick}
      onKeyDown={onKeyDown}
      onSubmit={(event) => {
        event.preventDefault();
        setNotice('Newsletter sign-up is not set up yet.');
      }}
    >
      <div className="hidden min-h-screen flex-col bg-light-surface font-body text-light-on-surface antialiased md:flex">
        <DesktopDesign />
      </div>
      <div className="flex min-h-screen flex-col bg-light-surface font-body text-light-on-surface antialiased md:hidden">
        <MobileDesign />
      </div>
      <p
        role="status"
        className={
          notice
            ? 'fixed bottom-lg left-1/2 z-50 -translate-x-1/2 rounded-sm bg-light-primary px-lg py-md text-body-md text-light-on-primary'
            : 'sr-only'
        }
      >
        {notice}
      </p>
    </div>
  );
}
