import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { WL_AUTH_HEADER, WL_MODE_HEADER } from './constants';
import { authKindFor, readAuthConfigHeader } from './auth';

/**
 * Server only (reads request headers): deliberately not exported from `./index`,
 * which stays pure for middleware and client code.
 */

/**
 * Whether this request is on a mapped host with login settings (the same rule
 * as the auth provider the root layout chooses). Fail closed: a missing or
 * malformed header is "no login".
 */
export function isLoginHostRequest(requestHeaders: {
  get(name: string): string | null;
}): boolean {
  const mode = requestHeaders.get(WL_MODE_HEADER) === 'host' ? 'host' : 'embed';
  return (
    authKindFor(
      mode,
      readAuthConfigHeader(requestHeaders.get(WL_AUTH_HEADER)),
    ) === 'privy'
  );
}

/**
 * A page that reads the signed-in visitor's own data is served only on a host
 * with login; a read-only host and the frame get the white-label 404.
 */
export async function requireLoginHost(): Promise<void> {
  if (!isLoginHostRequest(await headers())) notFound();
}
