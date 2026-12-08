import { NextResponse } from 'next/server';
import { resolvePersonFromAuthToken } from '@hypha-platform/core/server';

import { WL_SPACE_HEADER } from './constants';

/**
 * Server only. On a request from a mapped host (the Space header, set by
 * middleware from the host's registration; inbound copies are dropped), a
 * person-scoped route answers only the person the token belongs to. Returns
 * the response to send instead, or `null` to carry on.
 *
 * A request without the header is the main app: `null` at once, no lookup, the
 * route runs exactly as before.
 */
export async function refuseOtherPersonOnMappedHost(
  request: Pick<Request, 'headers'>,
  personSlug: string,
  authToken: string,
): Promise<NextResponse | null> {
  if (!request.headers.get(WL_SPACE_HEADER)?.trim()) return null;

  let self: Awaited<ReturnType<typeof resolvePersonFromAuthToken>>;
  try {
    self = await resolvePersonFromAuthToken(authToken);
  } catch {
    // Fail closed: a lookup that throws never lets the request through. (A
    // lookup that fails inside the resolver's own fallback returns no person:
    // that is the 401 below, also a refusal.)
    return NextResponse.json({ error: 'Failed to verify' }, { status: 500 });
  }
  if (!self) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (self.slug !== personSlug) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  return null;
}
