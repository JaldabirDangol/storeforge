import { ApiHeader } from '@nestjs/swagger';
import { CART_TOKEN_HEADER } from '@storeforge/contracts';
import type { Request, Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import type { AppConfig } from '../../platform/config/index.js';
import { hostAudience } from '../../platform/http/index.js';

/** Host-only, so one store can neither read nor plant another store's cart cookie. */
export const CART_COOKIE = '__Host-store_cart';

/** A cart lives this long after its last change. */
export const CART_TTL_SECONDS = 30 * 24 * 60 * 60;

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** 32 random bytes. Only its SHA-256 is stored. */
export const newCartToken = () => randomBytes(32).toString('base64url');

export const hashCartToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The well-formed cart token of a Cookie header, or null. */
export function cartTokenFrom(cookieHeader: string | undefined): string | null {
  for (const part of cookieHeader?.split(';') ?? []) {
    const eq = part.indexOf('=');
    if (eq === -1 || part.slice(0, eq).trim() !== CART_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    return TOKEN_RE.test(value) ? value : null;
  }
  return null;
}

export const CART_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
} as const;

type HostConfig = Pick<AppConfig, 'adminHost' | 'apiHost'>;
type CartRequest = Pick<Request, 'hostname' | 'headers'>;

const onApiHost = (req: CartRequest, config: HostConfig) =>
  hostAudience(req.hostname, config) === 'api';

/**
 * The well-formed cart token of a request, or null. On the api host (native apps; Caddy strips
 * cookies there) it is the `X-Cart-Token` header, everywhere else the `__Host-store_cart` cookie.
 * Either way only a value in the shape the server issues counts.
 */
export function cartTokenOf(req: CartRequest, config: HostConfig): string | null {
  if (!onApiHost(req, config)) return cartTokenFrom(req.headers.cookie);
  const value = req.headers[CART_TOKEN_HEADER.toLowerCase()];
  return typeof value === 'string' && TOKEN_RE.test(value) ? value : null;
}

/**
 * Hands the cart token back where {@link cartTokenOf} reads it: the cookie, with its life renewed,
 * or on the api host the `X-Cart-Token` response header. `null` means the cart is gone: the cookie
 * is cleared, or the header is sent empty so the app forgets its token.
 */
export function sendCartToken(
  req: CartRequest,
  res: Response,
  config: HostConfig,
  token: string | null,
): void {
  if (onApiHost(req, config)) {
    res.setHeader(CART_TOKEN_HEADER, token ?? '');
  } else if (token) {
    res.cookie(CART_COOKIE, token, { ...CART_COOKIE_OPTIONS, maxAge: CART_TTL_SECONDS * 1000 });
  } else {
    res.clearCookie(CART_COOKIE, CART_COOKIE_OPTIONS);
  }
}

/** OpenAPI: the request header of routes that read the cart. */
export const ApiCartTokenHeader = () =>
  ApiHeader({
    name: CART_TOKEN_HEADER,
    required: false,
    description:
      'Api host only (native apps): the cart token, in place of the `__Host-store_cart` cookie',
  });

/** OpenAPI: the response header of routes that create, renew or forget the cart. */
export const CART_TOKEN_RESPONSE_HEADERS = {
  [CART_TOKEN_HEADER]: {
    description:
      'Api host only (native apps): the current cart token, to send on the next cart and checkout ' +
      'calls; empty when the cart is gone',
    schema: { type: 'string' as const },
  },
};
