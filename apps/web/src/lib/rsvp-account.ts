import 'server-only';
import type { NextRequest } from 'next/server';
import { verifyPrivyAuthToken } from '@hypha-platform/core/server';
import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';

/** The Privy account id. A Hypha profile is not needed: a guest may not have one yet. */
export async function signedInSub(
  request: NextRequest,
): Promise<string | null> {
  const token = extractBearerToken(request);
  if (!token) return null;
  const verified = await verifyPrivyAuthToken(token);
  return verified.ok ? verified.userId : null;
}
