import { NextResponse, type NextRequest } from 'next/server';
import {
  AUTH_PAGES_HEADERS,
  NONCE_HEADER,
  authPagesCsp,
} from './auth-pages-csp';
import { stripWhiteLabelHeaders } from './white-label';

const CLIENT_ICON_PREFIX = '/auth/client-icon/';
/** The approval page of operations (#3010): it signs with the person's wallet. */
const APPROVAL_PREFIX = '/auth/approve/';

/**
 * The authorization server's pages (sign-in, consent, connected apps). The app icon route is
 * not one: it sends its own policy, and the middleware matcher skips it.
 */
export function isAuthPagePath(pathname: string): boolean {
  return (
    pathname.startsWith('/auth/') && !pathname.startsWith(CLIENT_ICON_PREFIX)
  );
}

/** 128 random bits, base64 (the middleware runs on the edge: no Buffer). */
function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

/**
 * The auth pages' policy with a fresh nonce. Next.js reads the policy from the request header
 * and adds the nonce to its own scripts (the pages render per request); the response carries
 * the same policy for the browser. No locale handling and no white-label rules here: the pages
 * pick their language themselves. Inbound white-label headers are dropped all the same.
 */
export function authPagesResponse(request: NextRequest): NextResponse {
  const nonce = createNonce();
  const csp = authPagesCsp({
    nonce,
    signing: request.nextUrl.pathname.startsWith(APPROVAL_PREFIX),
  });
  const headers = stripWhiteLabelHeaders(request.headers);
  headers.set(NONCE_HEADER, nonce);
  headers.set('Content-Security-Policy', csp);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', csp);
  for (const [name, value] of AUTH_PAGES_HEADERS) {
    response.headers.set(name, value);
  }
  return response;
}
