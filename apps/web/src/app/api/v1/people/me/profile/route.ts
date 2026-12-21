import { headers } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { checkRateLimit } from '@vercel/firewall';
import {
  connectionFor,
  createAccountProfile,
  profileCreateRateKey,
  verifyPrivyAuthToken,
  type AccountProfileErrorCode,
  type WriteRateLimiter,
} from '@hypha-platform/core/server';
import { extractBearerToken } from '@web/lib/bank-customers/authenticate-bank-customer-request';
import {
  createFirewallWriteRateLimiter,
  profileCreateWindows,
} from '@web/lib/write-rate-limit';

export const dynamic = 'force-dynamic';

const STATUS: Record<AccountProfileErrorCode, number> = {
  invalid_profile: 400,
  email_required: 422,
  email_taken: 409,
  wallet_not_ready: 409,
  wallet_mismatch: 409,
  wallet_taken: 409,
  account_lookup_failed: 503,
};

const answer = (
  body: unknown,
  status: number,
  extra?: Record<string, string>,
) =>
  NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store', ...extra },
  });

// Built on the first write, so the rule ids are read at run time.
let limiter: WriteRateLimiter | undefined;
const writeLimiter = () =>
  (limiter ??= createFirewallWriteRateLimiter(
    profileCreateWindows(process.env),
    {
      check: checkRateLimit,
      requestHeaders: headers,
      production: process.env.NODE_ENV === 'production',
    },
  ));

/**
 * Give the signed-in account a profile from `{ firstName, lastName }`, or answer with the one it has,
 * unchanged. `wallet_not_ready` and `account_lookup_failed` are worth asking again.
 */
export async function POST(request: NextRequest) {
  const token = extractBearerToken(request);
  const verified = token ? await verifyPrivyAuthToken(token) : null;
  if (!verified?.ok) return answer({ error: 'unauthorized' }, 401);
  const sub = verified.userId;

  const slot = await writeLimiter().take(profileCreateRateKey(sub));
  if (!slot.ok) {
    return answer({ error: 'rate_limited' }, 429, {
      'Retry-After': String(slot.retryAfterSeconds),
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return answer({ error: 'invalid_json' }, 400);
  }

  try {
    const result = await createAccountProfile(
      { sub, body },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'account-profile' },
        }),
      },
    );
    if (!result.ok) {
      return answer({ error: result.error }, STATUS[result.error]);
    }
    return answer(result.value, result.value.created ? 201 : 200);
  } catch (error) {
    // The driver's message when there is one: a wrapping message can carry the query's
    // parameters, which are personal data.
    const source = error instanceof Error && error.cause ? error.cause : error;
    console.error(
      'account profile request failed:',
      source instanceof Error ? source.message : 'unknown error',
    );
    return answer({ error: 'internal_error' }, 500);
  }
}
