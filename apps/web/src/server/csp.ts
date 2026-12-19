/**
 * The per-request CSP nonce. `server.mjs` makes it, sends it in the Content-Security-Policy
 * header and passes it here as a request header, so the router can put it on the inline
 * scripts it renders. The browser needs none: its scripts come from this origin.
 */
import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';

export const getCspNonce = createIsomorphicFn()
  .server((): string | undefined => getRequestHeader('x-csp-nonce'))
  .client((): string | undefined => undefined);
