import { normalizeStoreHost } from '@storeforge/db';
import type { Request } from 'express';
import type { AppConfig } from '../config/index.js';

/** `shop.example.com:8443` → `shop.example.com`. Config hosts may carry a port; requests' do not. */
export function withoutPort(host: string): string {
  const i = host.lastIndexOf(':');
  return i === -1 ? host : host.slice(0, i);
}

/**
 * The store host a request names, or null when it is not a store host for this install.
 *
 * The host is Express's `req.hostname`: the `Host` header, or `X-Forwarded-Host` when the
 * socket's peer is trusted ('trust proxy' is loopback, link-local and private addresses only,
 * configure-app.ts). Caddy and the web server's SSR calls run there; a client on the internet
 * cannot set it. The port is already dropped.
 *
 * - The dashboard and api hosts are never store hosts (host and audience separation).
 * - Single mode: only `STORE_HOST` is a store host.
 * - Multi mode: any other well-formed host may be one; `tenant_domain` decides.
 */
export function storeHostOf(
  req: Pick<Request, 'hostname'>,
  config: Pick<AppConfig, 'deploymentMode' | 'adminHost' | 'storeHost' | 'apiHost'>,
): string | null {
  const host = normalizeStoreHost(req.hostname);
  if (!host) return null;
  if (host === withoutPort(config.adminHost)) return null;
  if (config.apiHost && host === withoutPort(config.apiHost)) return null;
  if (config.deploymentMode === 'single' && host !== withoutPort(config.storeHost)) return null;
  return host;
}
