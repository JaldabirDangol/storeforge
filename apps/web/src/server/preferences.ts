/**
 * Display preferences kept in plain cookies so the server render already has
 * them (no theme flash, no sidebar jump). They are not secrets and carry no
 * business rules. Theme is "saved per user" in the plan; until the account
 * settings API exists it is saved per browser.
 */
import { createIsomorphicFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';

export type ThemePreference = 'light' | 'dark' | 'system';
export const THEME_COOKIE = 'sf_theme';
export const SIDEBAR_COOKIE = 'sf_sidebar';
const YEAR = 60 * 60 * 24 * 365;

export function parseTheme(value: string | undefined | null): ThemePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

export function readCookie(cookieHeader: string, name: string): string | undefined {
  for (const part of cookieHeader.split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

const readPreference = createIsomorphicFn()
  .server((name: string) => getCookie(name))
  .client((name: string) => readCookie(document.cookie, name));

export interface Preferences {
  theme: ThemePreference;
  sidebarCollapsed: boolean;
}

export function getPreferences(): Preferences {
  return {
    theme: parseTheme(readPreference(THEME_COOKIE)),
    sidebarCollapsed: readPreference(SIDEBAR_COOKIE) === 'collapsed',
  };
}

function writeCookie(name: string, value: string) {
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${YEAR}; SameSite=Lax`;
}

/** Applies the theme to <html> at once and remembers it. Browser only. */
export function saveTheme(theme: ThemePreference) {
  writeCookie(THEME_COOKIE, theme);
  if (theme === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', theme);
}

export function saveSidebarCollapsed(collapsed: boolean) {
  writeCookie(SIDEBAR_COOKIE, collapsed ? 'collapsed' : 'expanded');
}
