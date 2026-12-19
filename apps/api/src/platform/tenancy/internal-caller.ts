import type { Request } from 'express';
import { BlockList, isIPv4 } from 'node:net';

/** Loopback, link-local and private ranges: where the containers of one install talk. */
const INTERNAL = new BlockList();
INTERNAL.addSubnet('127.0.0.0', 8);
INTERNAL.addSubnet('10.0.0.0', 8);
INTERNAL.addSubnet('172.16.0.0', 12);
INTERNAL.addSubnet('192.168.0.0', 16);
INTERNAL.addSubnet('169.254.0.0', 16);
INTERNAL.addAddress('::1', 'ipv6');
INTERNAL.addSubnet('fc00::', 7, 'ipv6');
INTERNAL.addSubnet('fe80::', 10, 'ipv6');

/** Headers a reverse proxy adds. Caddy sets the first three on everything it forwards. */
const PROXY_HEADERS = ['x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'forwarded'];

/**
 * True for a request made directly to the api on the internal network. A request from the
 * internet arrives through a proxy, which marks it, even though the proxy's own address is
 * private; so both are checked.
 */
export function isInternalCaller(req: Pick<Request, 'headers' | 'socket'>): boolean {
  if (PROXY_HEADERS.some((name) => req.headers[name] !== undefined)) return false;
  const address = req.socket.remoteAddress?.replace(/^::ffff:/, '');
  return address !== undefined && INTERNAL.check(address, isIPv4(address) ? 'ipv4' : 'ipv6');
}
